// Stage 4 end-to-end test: the whole purchase journey plus admin UC-16..UC-19
// and log shipping, against real MySQL, Redis and Elasticsearch.
// Run from backend with: npm run test:journey   (see docs/stage-4-admin.md)
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { test } from "node:test";

type Response = { status: number; data: any; requestId: string | null };

// A minimal per-actor cookie jar, like a browser.
class Actor {
  cookies = new Map<string, string>();
  constructor(readonly base: string) {}

  async request(method: string, path: string, body?: object): Promise<Response> {
    const response = await fetch(this.base + path, {
      method,
      headers: {
        ...(this.cookies.size ? { Cookie: [...this.cookies].map(([k, v]) => k + "=" + v).join("; ") } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    for (const header of response.headers.getSetCookie()) {
      const [pair, ...attributes] = header.split(";");
      const [name, value] = [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)];
      const expired = attributes.some((a) => /^\s*expires=Thu, 01 Jan 1970/i.test(a)) || value === "";
      if (expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    const text = await response.text();
    return { status: response.status, data: text ? JSON.parse(text) : null, requestId: response.headers.get("x-request-id") };
  }
  get = (path: string) => this.request("GET", path);
  post = (path: string, body?: object) => this.request("POST", path, body);
  patch = (path: string, body?: object) => this.request("PATCH", path, body);
  delete = (path: string) => this.request("DELETE", path);
}

async function eventually<T>(label: string, probe: () => Promise<T | undefined | false>, timeoutMs = 30_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > deadline) assert.fail("Timed out waiting for: " + label);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

function expect(response: Response, status: number, label: string) {
  assert.equal(response.status, status, label + ": " + JSON.stringify(response.data));
  return response.data;
}

test("Stage 4 journey: registration, admin approval, catalogue, search, purchase, admin control and logs", async () => {
  // Refuse to run against anything but disposable test resources.
  assert.match(process.env.DB_HOST ?? "", /^(127\.0\.0\.1|localhost)$/);
  assert.match(process.env.DB_NAME ?? "", /^souqhub_(?:stage\d+_)?test(?:_\w+)?$/);
  assert.match(process.env.REDIS_URL ?? "", /^redis:\/\/(127\.0\.0\.1|localhost):\d+\/\d+$/);
  assert.match(process.env.ELASTICSEARCH_PRODUCT_ALIAS ?? "", /test/);
  assert.match(process.env.ELASTICSEARCH_LOG_STREAM ?? "", /test/);

  // The test alias is rebuilt from the test database, never the development one.
  const rebuild = spawnSync(process.execPath, ["--import", "tsx", "src/search/reindex.ts"], { encoding: "utf8", env: process.env });
  assert.equal(rebuild.status, 0, rebuild.stderr + rebuild.stdout);

  const { createApp } = await import("../src/app");
  const { redis } = await import("../src/auth/session");
  const { prisma } = await import("../src/db/prisma");
  const { db } = await import("../src/db/pool");
  const { hashPassword } = await import("../src/auth/password");
  const { elastic, ElasticError, productAlias } = await import("../src/search/client");
  const { logQueue, logStream } = await import("../src/observability/logger");
  const { startSearchSync } = await import("../src/search/syncWorker");

  await redis.connect();
  startSearchSync();
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const actor = () => new Actor(base);

  const suffix = randomUUID().slice(0, 8);
  const password = "Pw-" + randomUUID();

  async function seedAdmin(label: string) {
    const email = `${label}-${suffix}@example.test`;
    const user = await prisma.users.create({
      data: { name: label, email, role: "ADMIN", password_hash: await hashPassword(password) },
    });
    const admin = actor();
    expect(await admin.post("/api/auth/login", { email, password }), 200, label + " login");
    return { admin, id: user.id };
  }

  async function indexed(productId: string) {
    try {
      await elastic("/" + productAlias + "/_doc/" + productId);
      return true;
    } catch (error) {
      if (error instanceof ElasticError && error.status === 404) return false;
      throw error;
    }
  }

  try {
    const { admin, id: adminId } = await seedAdmin("admin");
    const { id: otherAdminId } = await seedAdmin("other-admin");
    const anonymous = actor();

    // ---- UC-17: the admin prepares a category ----------------------------
    const categoryName = "Lamps " + suffix;
    const category = expect(await admin.post("/api/admin/categories", { name: categoryName }), 201, "create category").category;
    expect(await admin.post("/api/admin/categories", { name: categoryName.toUpperCase() }), 409, "duplicate name, other case");
    expect(await admin.post("/api/admin/categories", { name: "x".repeat(61) }), 400, "category name too long");
    const publicCategories = expect(await anonymous.get("/api/categories"), 200, "active categories").categories;
    assert.ok(publicCategories.includes(categoryName));
    // A new category has no products: the admin list must still serialize (BigInt regression).
    const adminList = expect(await admin.get("/api/admin/categories"), 200, "admin category list").categories;
    assert.deepEqual(adminList.find((c: { id: number }) => c.id === category.id),
      { id: category.id, name: categoryName, isActive: true, productCount: 0 });

    // ---- Merchant registers; the store waits for approval -----------------
    const merchant = actor();
    const merchantEmail = `merchant-${suffix}@example.test`;
    const registration = expect(await anonymous.post("/api/stores/register", {
      ownerName: "Journey Merchant", email: merchantEmail, password,
      storeName: "Journey Store " + suffix, countryCode: "PS",
    }), 201, "store registration");
    const storeId: number = registration.storeId;
    assert.equal(registration.status, "PENDING");
    expect(await merchant.post("/api/auth/login", { email: merchantEmail, password }), 200, "merchant login");
    const productInput = { sku: "J-" + suffix, title: "Journey lamp " + suffix, category: categoryName, price: "40.00", stockQty: 3 };
    const merchantRoot = "/api/merchant/stores/" + storeId;
    expect(await merchant.post(merchantRoot + "/products", productInput), 409, "pending store cannot sell");
    expect(await anonymous.get("/api/catalog/stores/" + storeId), 404, "pending store is not public");

    // ---- Access control on every admin area ---------------------------------
    for (const path of ["/api/admin/overview", "/api/admin/stores", "/api/admin/users", "/api/admin/categories"]) {
      expect(await anonymous.get(path), 401, "anonymous " + path);
      expect(await merchant.get(path), 403, "merchant " + path);
    }
    expect(await merchant.patch("/api/admin/stores/" + storeId + "/approve"), 403, "merchant self-approval");

    // ---- UC-16: approval ------------------------------------------------------
    const pending = expect(await admin.get("/api/admin/stores?status=PENDING&q=" + suffix), 200, "pending stores").items;
    assert.deepEqual(pending.map((s: { id: number }) => s.id), [storeId]);
    assert.equal(pending[0].owner.email, merchantEmail);
    expect(await admin.patch("/api/admin/stores/" + storeId + "/suspend"), 409, "cannot suspend a pending store");
    expect(await admin.patch("/api/admin/stores/" + storeId + "/promote"), 404, "unknown action");
    const approve = await admin.patch("/api/admin/stores/" + storeId + "/approve");
    assert.deepEqual(expect(approve, 200, "approve"), { storeId, status: "APPROVED" });
    expect(await admin.patch("/api/admin/stores/" + storeId + "/approve"), 409, "approve twice");

    // ---- Products must use an active category --------------------------------
    expect(await merchant.post(merchantRoot + "/products", { ...productInput, category: "Not a category " + suffix }), 400, "unknown category");
    const created = expect(await merchant.post(merchantRoot + "/products",
      { ...productInput, category: categoryName.toLowerCase() }), 201, "create product").product;
    assert.equal(created.category, categoryName, "stored with the canonical category name");
    const productId: string = created.id;

    // ---- Public catalogue and Elasticsearch search ------------------------------
    const detail = expect(await anonymous.get("/api/catalog/products/" + productId), 200, "product detail").product;
    assert.equal(detail.store.id, storeId);
    const searchPath = "/api/catalog/search?q=" + suffix + "&storeId=" + storeId;
    await eventually("product appears in search", async () =>
      (await anonymous.get(searchPath)).data?.items?.some((p: { id: string }) => p.id === productId));

    // ---- UC-17: in-use categories are protected; renames cascade -----------------
    const inUse = expect(await admin.patch("/api/admin/categories/" + category.id, { isActive: false }), 409, "deactivate in-use category");
    assert.equal(inUse.code, "CATEGORY_IN_USE");
    expect(await admin.delete("/api/admin/categories/" + category.id), 409, "delete in-use category");
    const renamedTo = "Lighting " + suffix;
    const renamed = expect(await admin.patch("/api/admin/categories/" + category.id, { name: renamedTo }), 200, "rename").category;
    assert.deepEqual(renamed, { id: category.id, name: renamedTo, isActive: true, productCount: 1 });
    const listed = expect(await admin.get("/api/admin/categories"), 200, "admin list after rename").categories;
    assert.deepEqual(listed.find((c: { id: number }) => c.id === category.id), renamed);
    assert.equal(expect(await anonymous.get("/api/catalog/products/" + productId), 200, "renamed detail").product.category, renamedTo);
    await eventually("renamed category is searchable", async () =>
      (await anonymous.get("/api/catalog/search?category=" + encodeURIComponent(renamedTo))).data?.items?.length === 1);
    const spare = expect(await admin.post("/api/admin/categories", { name: "Spare " + suffix }), 201, "spare category").category;
    expect(await admin.patch("/api/admin/categories/" + spare.id, { isActive: false }), 200, "deactivate unused");
    expect(await merchant.patch(merchantRoot + "/products/" + productId, { category: spare.name }), 400, "inactive category");
    expect(await admin.delete("/api/admin/categories/" + spare.id), 204, "delete unused");

    // ---- Purchase journey: guest cart, sign-up, merge, checkout -------------------
    const customer = actor();
    expect(await customer.post("/api/cart/items", { storeId, productId, quantity: 2 }), 204, "guest add to cart");
    const customerEmail = `customer-${suffix}@example.test`;
    const registrationCustomer = expect(await customer.post("/api/auth/register", { name: "Journey Customer", email: customerEmail, password }), 201, "customer sign-up");
    assert.equal(registrationCustomer.signedIn, true);
    expect(await customer.get("/api/auth/me"), 200, "automatic login");
    const cart = expect(await customer.get("/api/cart"), 200, "cart").cart;
    assert.equal(cart.items[0].quantity, 2, "guest cart merged into the account");
    assert.equal(cart.subtotal, "80.00");
    const address = expect(await customer.post("/api/auth/addresses", {
      recipientName: "Journey Customer", phone: "0590000000", countryCode: "PS", city: "Nablus", addressLine: "Rafidia St",
    }), 201, "address").address;
    const order = expect(await customer.post("/api/orders/checkout", {
      addressId: address.id, revision: cart.revision, total: cart.subtotal, currency: cart.store.currency,
    }), 201, "checkout");
    // Simulate a completed checkout whose Redis cleanup failed.
    await redis.set("souqhub:cart:user:" + registrationCustomer.user.id,
      JSON.stringify({ revision: cart.revision, storeId, items: [{ productId, quantity: 2 }] }));
    assert.equal(expect(await customer.get("/api/cart"), 200, "reconcile purchased revision").cart, null);
    const stock = async () => (await prisma.products.findUniqueOrThrow({ where: { id: BigInt(productId) } })).stock_qty;
    assert.equal(await stock(), 1);
    for (const status of ["fulfilled", "shipped", "delivered"]) {
      expect(await merchant.patch(merchantRoot + "/orders/" + order.orderId, { status }), 204, "merchant " + status);
    }
    const placed = expect(await customer.get("/api/orders/" + order.orderId), 200, "customer order").order;
    assert.equal(placed.status, "delivered");
    assert.equal(placed.total, "80.00");
    const day = placed.createdAt.slice(0, 10);
    const report = expect(await merchant.get(merchantRoot + "/sales?start=" + day + "&end=" + day), 200, "sales");
    assert.deepEqual(report.totals, [{ currency: "USD", orders: 1, sales: "80.00" }]);
    assert.equal(report.topProducts[0].productId, productId);
    assert.equal(report.topProducts[0].quantity, "2");
    assert.deepEqual(report.days, [{ date: day, currency: "USD", orders: 1, sales: "80.00" }]);
    // The API re-reads stock from MySQL, so check the index document itself.
    await eventually("index reflects the new stock", async () =>
      (await elastic<{ _source: { stockQty: number } }>("/" + productAlias + "/_doc/" + productId))._source.stockQty === 1);

    // ---- UC-16: suspension hides the store everywhere, reinstatement restores it --
    expect(await admin.patch("/api/admin/stores/" + storeId + "/suspend"), 200, "suspend store");
    expect(await anonymous.get("/api/catalog/stores/" + storeId), 404, "suspended store hidden");
    expect(await anonymous.get("/api/catalog/products/" + productId), 404, "suspended product hidden");
    expect(await customer.post("/api/cart/items", { storeId, productId, quantity: 1 }), 404, "cannot buy from suspended store");
    expect(await merchant.patch(merchantRoot + "/products/" + productId, { stockQty: 5 }), 409, "merchant of a suspended store cannot edit");
    await eventually("product removed from the search index", async () => !(await indexed(productId)));
    expect(await admin.patch("/api/admin/stores/" + storeId + "/reinstate"), 200, "reinstate store");
    await eventually("product restored to the search index", () => indexed(productId));
    expect(await anonymous.get("/api/catalog/products/" + productId), 200, "reinstated product visible");

    // ---- UC-18: users ------------------------------------------------------------------
    const found = expect(await admin.get("/api/admin/users?q=" + suffix + "&role=CUSTOMER"), 200, "find users").items;
    assert.deepEqual(found.map((u: { email: string }) => u.email), [customerEmail]);
    const customerId: number = found[0].id;
    const self = expect(await admin.patch("/api/admin/users/" + adminId + "/status", { status: "SUSPENDED" }), 409, "self-suspension");
    assert.equal(self.code, "SELF_CHANGE", "the self rule applies, not only the admin rule");
    expect(await admin.patch("/api/admin/users/" + otherAdminId + "/status", { status: "SUSPENDED" }), 409, "suspend another admin");
    expect(await admin.patch("/api/admin/users/" + customerId + "/status", { status: "BANNED" }), 400, "invalid status");
    const idleSession = actor();
    expect(await idleSession.post("/api/auth/login", { email: customerEmail, password }), 200, "second session");
    const suspension = expect(await admin.patch("/api/admin/users/" + customerId + "/status", { status: "SUSPENDED" }), 200, "suspend customer");
    assert.deepEqual(suspension, { userId: customerId, status: "SUSPENDED", changed: true });
    assert.equal(expect(await customer.get("/api/orders"), 403, "suspended session").code, "ACCOUNT_SUSPENDED");
    expect(await customer.get("/api/orders"), 401, "suspended session was revoked");
    assert.equal(expect(await customer.post("/api/auth/login", { email: customerEmail, password }), 403, "suspended login").code, "ACCOUNT_SUSPENDED");
    expect(await customer.post("/api/auth/login", { email: customerEmail, password: "wrong-password" }), 401, "status not revealed without the password");
    expect(await admin.patch("/api/admin/users/" + customerId + "/status", { status: "ACTIVE" }), 200, "reactivate customer");
    expect(await idleSession.get("/api/auth/me"), 401, "unused old session cannot revive");
    expect(await customer.post("/api/auth/login", { email: customerEmail, password }), 200, "login after reactivation");
    expect(await customer.get("/api/orders"), 200, "orders after reactivation");
    expect(await idleSession.post("/api/auth/login", { email: customerEmail, password }), 200, "second login before password change");
    const newPassword = password + "-new";
    expect(await customer.patch("/api/auth/password", { currentPassword: "wrong", newPassword }), 400, "reject wrong password");
    expect(await customer.patch("/api/auth/password", { currentPassword: password, newPassword }), 204, "change password");
    expect(await idleSession.get("/api/auth/me"), 401, "password change revokes other session");
    expect(await customer.post("/api/auth/login", { email: customerEmail, password }), 401, "old password rejected");
    expect(await customer.post("/api/auth/login", { email: customerEmail, password: newPassword }), 200, "new password works");

    // ---- UC-19: platform overview ------------------------------------------------------
    const overview = expect(await admin.get("/api/admin/overview"), 200, "overview");
    assert.equal(overview.health.database.status, "ok");
    assert.equal(overview.health.redis.status, "ok");
    assert.equal(overview.health.elasticsearch.status, "ok");
    assert.equal(overview.health.logShipping.stream, logStream);
    assert.ok(overview.stores.some((s: { status: string; count: number }) => s.status === "APPROVED" && s.count >= 1));
    assert.ok(overview.orders.byStatus.some((s: { status: string }) => s.status === "delivered"));
    assert.ok(overview.orders.days.some((d: { date: string }) => d.date === day));
    const actions = overview.recentActions.filter((a: { admin: { id: number } }) => a.admin.id === adminId).map((a: { action: string }) => a.action);
    for (const action of ["store.approve", "store.suspend", "store.reinstate", "user.suspend", "user.reactivate",
      "category.create", "category.update", "category.delete"]) {
      assert.ok(actions.includes(action), "audit log contains " + action);
    }

    // ---- Monitoring: logs reach Elasticsearch for Kibana --------------------------------
    await logQueue.flush();
    await elastic("/" + logStream + "/_refresh", "POST");
    const logs = await eventually("admin and request logs are searchable", async () => {
      await logQueue.flush();
      await elastic("/" + logStream + "/_refresh", "POST").catch(() => undefined);
      const result = await elastic<{ hits: { hits: { _source: any }[] } }>("/" + logStream + "/_search", "POST", {
        size: 50,
        query: { bool: { should: [
          { bool: { filter: [{ term: { event: "admin.action" } }, { term: { "admin.targetId": String(storeId) } }] } },
          { term: { requestId: approve.requestId } },
        ] } },
      }).catch(() => undefined);
      const hits = result?.hits.hits.map((hit) => hit._source) ?? [];
      return hits.length >= 4 ? hits : undefined;
    });
    const request = logs.find((l: any) => l.requestId === approve.requestId && l.event === "http.request");
    assert.ok(request, "request log for the approval");
    assert.equal(request.http.route, "/api/admin/stores/:storeId/:action");
    assert.equal(request.http.status, 200);
    assert.equal(request.user.role, "ADMIN");
    assert.ok(logs.some((l: any) => l.event === "admin.action" && l.admin.action === "store.approve" && l.requestId === approve.requestId));
    assert.ok(logs.some((l: any) => l.admin?.action === "store.suspend"));
  } finally {
    const closed = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections();
    await closed;
    await logQueue.flush().catch(() => undefined);
    logQueue.stop();
    await prisma.$disconnect();
    await db.end();
    redis.destroy();
  }
});
