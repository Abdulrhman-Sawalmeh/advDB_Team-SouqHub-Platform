// Real MySQL + Redis regression checks, independent of Elasticsearch availability.
// Run only against disposable resources with the API not running: see final-review.md.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { test } from "node:test";

test("final review: account lifecycle, merchant metadata, serialized cart edits and Redis cache", async () => {
  assert.match(process.env.DB_HOST ?? "", /^(127\.0\.0\.1|localhost)$/);
  assert.match(process.env.DB_NAME ?? "", /^souqhub_(?:stage\d+_)?test(?:_\w+)?$/);
  assert.match(process.env.REDIS_URL ?? "", /^redis:\/\/(127\.0\.0\.1|localhost):\d+\/\d+$/);
  assert.match(process.env.ELASTICSEARCH_PRODUCT_ALIAS ?? "", /test/);
  assert.match(process.env.ELASTICSEARCH_LOG_STREAM ?? "", /test/);
  // This test does not ship logs or start the search worker. The separate journey tests both.
  process.env.ELASTICSEARCH_LOGS = "false";
  const { createApp } = await import("../src/app");
  const { redis } = await import("../src/auth/session");
  const { db } = await import("../src/db/pool");
  const { prisma } = await import("../src/db/prisma");
  const { hashPassword } = await import("../src/auth/password");
  const { candidateIds, invalidateCandidateCache } = await import("../src/search/cache");
  const { logQueue } = await import("../src/observability/logger");
  await redis.connect();
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const suffix = randomUUID().slice(0, 12);
  const password = "Pw-" + randomUUID();

  class Actor {
    cookies = new Map<string, string>();
    async req(method: string, path: string, expected: number | number[], body?: object) {
      const response = await fetch(base + path, {
        method,
        headers: {
          ...(this.cookies.size ? { Cookie: [...this.cookies].map(([name,value]) => name + "=" + value).join("; ") } : {}),
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
      for (const header of response.headers.getSetCookie()) {
        const pair = header.split(";")[0];
        const separator = pair.indexOf("=");
        const name = pair.slice(0, separator);
        const value = pair.slice(separator + 1);
        if (value) this.cookies.set(name, value);
        else this.cookies.delete(name);
      }
      const text = await response.text();
      assert.ok((Array.isArray(expected) ? expected : [expected]).includes(response.status),
        method + " " + path + ": " + response.status + " " + text);
      return { status: response.status, data: text ? JSON.parse(text) : null };
    }
  }

  try {
    const admin = new Actor(), merchant = new Actor(), outsider = new Actor(), customer = new Actor(), idle = new Actor(), guest = new Actor();
    const adminEmail = "review-admin-" + suffix + "@example.test";
    await prisma.users.create({ data: { name: "Review admin", email: adminEmail, role: "ADMIN", password_hash: await hashPassword(password) } });
    await admin.req("POST", "/api/auth/login", 200, { email: adminEmail, password });
    const category = (await admin.req("POST", "/api/admin/categories", 201, { name: "Review " + suffix })).data.category;
    const merchantEmail = "review-merchant-" + suffix + "@example.test";
    const otherEmail = "review-outsider-" + suffix + "@example.test";
    const registerStore = (email: string) => guest.req("POST", "/api/stores/register", 201, {
      ownerName: "Review merchant", email, password, storeName: "Test " + email, countryCode: "PS"
    });
    const storeId = (await registerStore(merchantEmail)).data.storeId as number;
    const otherStore = (await registerStore(otherEmail)).data.storeId as number;
    await merchant.req("POST", "/api/auth/login", 200, { email: merchantEmail, password });
    await outsider.req("POST", "/api/auth/login", 200, { email: otherEmail, password });
    const root = "/api/merchant/stores/" + storeId;
    await guest.req("GET", "/api/catalog/stores/" + storeId, 404);
    await merchant.req("PATCH", "/api/admin/stores/" + storeId + "/approve", 403);
    await admin.req("PATCH", "/api/admin/stores/" + storeId + "/approve", 200);
    await admin.req("PATCH", "/api/admin/stores/" + otherStore + "/approve", 200);
    const metadata = { description: "Review store", logoUrl: "https://example.test/logo.png", contactEmail: "contact@example.test", contactPhone: "+970 599000000" };
    await outsider.req("PATCH", root, 404, metadata);
    await merchant.req("PATCH", root, 400, { logoUrl: "javascript:alert(1)" });
    await merchant.req("PATCH", root, 200, metadata);
    const publishedStore = (await guest.req("GET", "/api/catalog/stores/" + storeId, 200)).data.store;
    for (const [key, value] of Object.entries(metadata)) assert.equal(publishedStore[key], value);
    const input = { sku: "R1-" + suffix, title: "Review product", category: category.name, description: "Description", imageUrl: "https://example.test/item.png", price: "12.50", stockQty: 10 };
    await outsider.req("POST", root + "/products", 404, input);
    await merchant.req("POST", root + "/products", 400, { ...input, imageUrl: "http://example.test/insecure.png" });
    const first = (await merchant.req("POST", root + "/products", 201, input)).data.product;
    const second = (await merchant.req("POST", root + "/products", 201, { ...input, sku: "R2-" + suffix, title: "Second product" })).data.product;
    const product = (await guest.req("GET", "/api/catalog/products/" + first.id, 200)).data.product;
    assert.equal(product.description, input.description);
    assert.equal(product.imageUrl, input.imageUrl);
    await merchant.req("PATCH", root + "/products/" + first.id, 200, { imageUrl: null, description: "Updated description" });
    const edited = (await guest.req("GET", "/api/catalog/products/" + first.id, 200)).data.product;
    assert.equal(edited.imageUrl, null);
    assert.equal(edited.description, "Updated description");
    console.log("PASS store/product metadata, invalid media and tenant isolation");

    const customerEmail = "review-buyer-" + suffix + "@example.test";
    await customer.req("POST", "/api/cart/items", 204, { storeId, productId: first.id, quantity: 1 });
    const account = (await customer.req("POST", "/api/auth/register", 201, { name: "Review buyer", email: customerEmail, password })).data;
    assert.equal(account.signedIn, true);
    await customer.req("GET", "/api/auth/me", 200);
    const getCart = async () => (await customer.req("GET", "/api/cart", 200)).data.cart;
    const before = await getCart();
    assert.equal(before.items[0].quantity, 1);
    const address = (await customer.req("POST", "/api/auth/addresses", 201, {
      recipientName: "Review buyer", phone: "0590000000", countryCode: "PS", city: "Nablus", addressLine: "Test Street"
    })).data.address;
    const checkout = { addressId: address.id, revision: before.revision, total: before.subtotal, currency: before.store.currency };
    const [placed, edit] = await Promise.all([
      customer.req("POST", "/api/orders/checkout", [201, 409], checkout),
      customer.req("POST", "/api/cart/items", 204, { storeId, productId: second.id, quantity: 1 }),
    ]);
    assert.equal(edit.status, 204);
    const after = await getCart();
    if (placed.status === 201) {
      assert.deepEqual(after.items.map((i: { productId: string }) => i.productId), [second.id], "purchased item cannot survive successful checkout");
      await merchant.req("PATCH", root + "/orders/" + placed.data.orderId, 204, { status: "fulfilled" });
      await merchant.req("PATCH", root + "/orders/" + placed.data.orderId, 204, { status: "shipped" });
      await merchant.req("PATCH", root + "/orders/" + placed.data.orderId, 204, { status: "delivered" });
    } else {
      assert.equal(placed.data.code, "CART_CHANGED");
      assert.equal(after.items.length, 2, "a cart edit that wins invalidates old checkout revision");
    }
    // Complete a known revision and simulate a lost Redis cleanup.
    const pending = await getCart();
    const paid = (await customer.req("POST", "/api/orders/checkout", 201, {
      addressId: address.id, revision: pending.revision, total: pending.subtotal, currency: pending.store.currency
    })).data;
    await redis.set("souqhub:cart:user:" + account.user.id,
      JSON.stringify({ storeId, revision: pending.revision, items: pending.items.map((item: { productId: string; quantity: number }) => ({ productId: item.productId, quantity: item.quantity })) }));
    assert.equal(await getCart(), null, "reconcile stale purchased revision");
    for (const status of ["fulfilled","shipped","delivered"]) await merchant.req("PATCH", root + "/orders/" + paid.orderId, 204, { status });
    const order = (await customer.req("GET", "/api/orders/" + paid.orderId, 200)).data.order;
    const day = order.createdAt.slice(0, 10);
    const report = (await merchant.req("GET", root + "/sales?start=" + day + "&end=" + day, 200)).data;
    assert.equal(report.totals[0].sales, "25.00");
    assert.equal(report.topProducts.length, 2);
    assert.ok(report.topProducts.every((item: { quantity: string }) => item.quantity === "1"));
    assert.equal(await prisma.events.count({ where: { order_id: BigInt(paid.orderId), event_type: "order_placed" } }), 1);
    console.log("PASS auto-login, cart/checkout race, purchased revision recovery and sales totals");

    await idle.req("POST", "/api/auth/login", 200, { email: customerEmail, password });
    await admin.req("PATCH", "/api/admin/users/" + account.user.id + "/status", 200, { status: "SUSPENDED" });
    await customer.req("GET", "/api/auth/me", 403);
    await admin.req("PATCH", "/api/admin/users/" + account.user.id + "/status", 200, { status: "ACTIVE" });
    await idle.req("GET", "/api/auth/me", 401);
    await customer.req("POST", "/api/auth/login", 200, { email: customerEmail, password });
    await idle.req("POST", "/api/auth/login", 200, { email: customerEmail, password });
    await customer.req("PATCH", "/api/auth/password", 400, { currentPassword: "wrong", newPassword: password + "-new" });
    await customer.req("PATCH", "/api/auth/password", 204, { currentPassword: password, newPassword: password + "-new" });
    await idle.req("GET", "/api/auth/me", 401);
    await customer.req("POST", "/api/auth/login", 401, { email: customerEmail, password });
    await customer.req("POST", "/api/auth/login", 200, { email: customerEmail, password: password + "-new" });
    console.log("PASS suspension/reactivation and password change revoke all old sessions");

    const query = { audit: suffix };
    let calls = 0;
    const fetchIds = async () => { calls++; return [first.id]; };
    assert.deepEqual(await candidateIds(query, fetchIds), [first.id]);
    assert.deepEqual(await candidateIds(query, fetchIds), [first.id]);
    assert.equal(calls, 1, "second query is served from real Redis");
    await invalidateCandidateCache();
    assert.deepEqual(await candidateIds(query, fetchIds), [first.id]);
    assert.equal(calls, 2, "invalidation re-fetches candidates");
    console.log("PASS real Redis candidate cache hit and invalidation");
  } finally {
    const closed = new Promise<void>(resolve => server.close(() => resolve()));
    server.closeAllConnections();
    await closed;
    logQueue.stop();
    await prisma.$disconnect();
    await db.end();
    redis.destroy();
  }
});
