import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

test("checkout, stock races, order isolation and merchant sales", async () => {
  assert.equal(process.env.DB_HOST, "127.0.0.1");
  assert.match(process.env.DB_NAME ?? "", /^souqhub_stage3_test(?:_\w+)?$/);
  assert.match(process.env.REDIS_URL ?? "", /^redis:\/\/127\.0\.0\.1:\d+\/\d+$/);
  const base = process.env.TEST_API_URL ?? "http://127.0.0.1:4000";
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
  const { prisma } = await import("../src/db/prisma");
  const { hashPassword } = await import("../src/auth/password");
  const suffix = randomUUID();
  const now = new Date();
  const password = randomUUID();
  const passwordHash = await hashPassword(password);

  async function request(method: string, path: string, cookie?: string, body?: object) {
    const response = await fetch(base + path, {
      method,
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    const text = await response.text();
    return {
      status: response.status, data: text ? JSON.parse(text) : null,
      cookie: response.headers.get("set-cookie")?.split(";")[0],
    };
  }

  async function account(role: "CUSTOMER" | "MERCHANT", label: string, tenantId: number | null = null, guestCookie?: string) {
    const email = label + "-" + suffix + "@example.test";
    await prisma.users.create({
      data: { name: label, email, role, password_hash: passwordHash, tenant_id: tenantId },
    });
    const login = await request("POST", "/api/auth/login", guestCookie, { email, password });
    assert.equal(login.status, 200, JSON.stringify(login.data));
    assert.ok(login.cookie);
    return login.cookie;
  }

  async function address(cookie: string) {
    const result = await request("POST", "/api/auth/addresses", cookie, {
      recipientName: "Test Buyer", phone: "0000000000", countryCode: "PS", city: "Nablus", addressLine: "Test Street",
    });
    assert.equal(result.status, 201, JSON.stringify(result.data));
    return result.data.address.id as number;
  }

  async function seedStore(label: string, stock: number) {
    const tenant = await prisma.tenants.create({ data: { name: label, country_code: "PS", created_at: now } });
    const store = await prisma.stores.create({
      data: { tenant_id: tenant.id, name: label, slug: label + "-" + suffix, status: "APPROVED", created_at: now },
    });
    const product = await prisma.products.create({
      data: { title: "Integration widget", tenant_id: tenant.id, store_id: store.id, sku: "S3-" + label,
        category: "Test", price: "12.50", stock_qty: stock, created_at: now },
    });
    return { tenant, store, product, input: { storeId: store.id, productId: product.id.toString(), quantity: 1 } };
  }

  const cart = async (cookie: string) => (await request("GET", "/api/cart", cookie)).data;
  function checkoutInput(value: { revision: string; subtotal: string; store: { currency: string } }, addressId: number) {
    return { addressId, revision: value.revision, total: value.subtotal, currency: value.store.currency };
  }

  try {
    const first = await seedStore("primary", 1);
    const other = await seedStore("other", 2);
    const guest = await request("POST", "/api/cart/items", undefined, first.input);
    assert.equal(guest.status, 204, JSON.stringify(guest.data));
    assert.ok(guest.cookie);
    const buyerA = await account("CUSTOMER", "buyer-a", null, guest.cookie);
    const merged = await cart(buyerA + "; " + guest.cookie);
    assert.equal(merged.cart.items[0].quantity, 1);
    assert.equal(merged.guest, null);
    assert.equal((await cart(guest.cookie)).cart, null);

    const crossStoreGuest = await request("POST", "/api/cart/items", undefined, other.input);
    assert.ok(crossStoreGuest.cookie);
    const mergeBuyer = await account("CUSTOMER", "merge-buyer");
    assert.equal((await request("POST", "/api/cart/items", mergeBuyer, first.input)).status, 204);
    const bothCookies = mergeBuyer + "; " + crossStoreGuest.cookie;
    const pendingMerge = (await cart(bothCookies)).guest;
    assert.equal(pendingMerge.differentStore, true);
    assert.equal((await request("POST", "/api/cart/merge", bothCookies)).status, 409);
    const confirmedMerge = await request("POST", "/api/cart/merge", bothCookies, {
      accountRevision: pendingMerge.accountRevision, guestRevision: pendingMerge.guestRevision,
    });
    assert.equal(confirmedMerge.status, 204, JSON.stringify(confirmedMerge.data));
    assert.equal((await cart(bothCookies)).cart.storeId, other.store.id);
    assert.equal((await cart(crossStoreGuest.cookie)).cart, null);

    const buyerB = await account("CUSTOMER", "buyer-b");
    assert.equal((await request("POST", "/api/cart/items", buyerB, first.input)).status, 204);
    assert.equal((await request("POST", "/api/cart/items", buyerB, other.input)).data.code, "DIFFERENT_STORE");
    const addressA = await address(buyerA);
    const addressB = await address(buyerB);
    const inputA = checkoutInput(merged.cart, addressA);
    const inputB = checkoutInput((await cart(buyerB)).cart, addressB);
    assert.equal((await request("POST", "/api/orders/checkout", buyerA, { ...inputA, addressId: addressB })).status, 404);
    assert.equal((await request("POST", "/api/orders/checkout", buyerA, { ...inputA, total: "0.00" })).data.code, "PRICE_CHANGED");

    const results = await Promise.all([
      request("POST", "/api/orders/checkout", buyerA, inputA),
      request("POST", "/api/orders/checkout", buyerB, inputB),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409], JSON.stringify(results));
    const aWon = results[0].status === 201;
    const [winner, loser] = aWon ? [buyerA, buyerB] : [buyerB, buyerA];
    const winnerInput = aWon ? inputA : inputB;
    const orderId = results[aWon ? 0 : 1].data.orderId;
    const orderPath = "/api/orders/" + orderId;
    const stock = async () => (await prisma.products.findUniqueOrThrow({ where: { id: first.product.id } })).stock_qty;
    assert.equal(await stock(), 0);
    assert.equal((await cart(winner)).cart, null);
    const duplicate = await request("POST", "/api/orders/checkout", winner, winnerInput);
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.data.orderId, orderId);
    assert.equal((await request("GET", orderPath, loser)).status, 404);
    assert.equal((await request("POST", orderPath + "/cancel", loser)).status, 404);

    const merchant = await account("MERCHANT", "merchant", first.tenant.id);
    const outside = await account("MERCHANT", "outside", other.tenant.id);
    const merchantRoot = "/api/merchant/stores/" + first.store.id;
    assert.equal((await request("GET", merchantRoot + "/orders/" + orderId, outside)).status, 404);
    assert.equal((await request("PATCH", merchantRoot + "/orders/" + orderId, merchant, { status: "shipped" })).status, 409);

    const cancellations = await Promise.all([
      request("POST", orderPath + "/cancel", winner),
      request("POST", orderPath + "/cancel", winner),
    ]);
    assert.ok(cancellations.every((r) => r.status === 204 || r.status === 409));
    assert.equal((await request("POST", orderPath + "/cancel", winner)).status, 204);
    assert.equal(await stock(), 1, "stock is restored exactly once");

    assert.equal((await request("POST", "/api/cart/items", winner, first.input)).status, 204);
    const nextInput = checkoutInput((await cart(winner)).cart, winnerInput.addressId);
    const attempts = await Promise.all([
      request("POST", "/api/orders/checkout", winner, nextInput),
      request("POST", "/api/orders/checkout", winner, nextInput),
    ]);
    assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 201], JSON.stringify(attempts));
    assert.equal(attempts[0].data.orderId, attempts[1].data.orderId);
    const next = attempts[0];
    const activePath = merchantRoot + "/orders/" + next.data.orderId;
    for (const status of ["fulfilled", "shipped", "delivered"]) {
      const response = await request("PATCH", activePath, merchant, { status });
      assert.equal(response.status, 204, JSON.stringify(response.data));
    }
    const detail = await request("GET", "/api/orders/" + next.data.orderId, winner);
    assert.equal(detail.data.order.status, "delivered");
    assert.equal(detail.data.order.paymentMethod, "cod");
    assert.equal(detail.data.order.shipping.addressLine, "Test Street");
    assert.equal(detail.data.order.items[0].lineTotal, "12.50");
    const list = await request("GET", "/api/orders", winner);
    assert.ok(list.data.orders.some((order: { id: string }) => order.id === next.data.orderId));
    const day = detail.data.order.createdAt.slice(0, 10);
    const reportPath = merchantRoot + "/sales?start=" + day + "&end=" + day;
    const report = await request("GET", reportPath, merchant);
    assert.equal(report.status, 200, JSON.stringify(report.data));
    assert.deepEqual(report.data.days, [{ date: day, currency: "USD", orders: 2, sales: "12.50" }]);
    assert.equal((await request("GET", reportPath, outside)).status, 404);
  } finally {
    await prisma.$disconnect();
  }
});
