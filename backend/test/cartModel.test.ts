import assert from "node:assert/strict";
import { test } from "node:test";
import { CartError, cents, changeCart, decimal, type Cart } from "../src/cart/model";

const largeId = "18446744073709551615";
const initial: Cart = { revision: "original", storeId: 1, items: [{ productId: largeId, quantity: 2 }] };

test("adding an existing item preserves its BIGINT ID and respects stock", () => {
  const add = { kind: "add", storeId: 1, productId: largeId, quantity: 1, stock: 3 } as const;
  const next = changeCart(initial, add);
  assert.deepEqual(next?.items, [{ productId: largeId, quantity: 3 }]);
  assert.throws(() => changeCart(next, add), { code: "QUANTITY_UNAVAILABLE" });
  assert.equal(initial.items[0].quantity, 2);
});

test("cross-store replacement requires confirmation for the current revision", () => {
  const add = { kind: "add", storeId: 2, productId: "10", quantity: 1, stock: 1 } as const;
  assert.throws(() => changeCart(initial, add), (error) =>
    error instanceof CartError && error.code === "DIFFERENT_STORE" && error.revision === "original");
  assert.throws(() => changeCart(initial, { ...add, replaceRevision: "older" }), { code: "CART_CHANGED" });
  const next = changeCart(initial, { ...add, replaceRevision: initial.revision });
  assert.equal(next?.storeId, 2);
  assert.deepEqual(next?.items, [{ productId: "10", quantity: 1 }]);
});

test("quantity edits reject products from another store and removing the last line clears the cart", () => {
  const set = { kind: "set", productId: largeId, quantity: 1, stock: 2 } as const;
  assert.throws(() => changeCart(initial, { ...set, storeId: 2 }), { code: "QUANTITY_UNAVAILABLE" });
  const next = changeCart(initial, { ...set, storeId: 1 });
  assert.equal(next?.items[0].quantity, 1);
  assert.equal(changeCart(next, { kind: "remove", productId: largeId }), null);
});

test("cart totals use exact decimal arithmetic", () => {
  assert.equal(decimal(cents("0.10") * 3n + cents("99999999.99")), "100000000.29");
});
