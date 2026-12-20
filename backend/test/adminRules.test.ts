import assert from "node:assert/strict";
import { test } from "node:test";
import { canChangeUserStatus, isStoreAction, storeActions } from "../src/admin/rules";
import { categoryName, toCategory } from "../src/categories/repository";

test("store actions allow only the documented status changes", () => {
  assert.deepEqual(storeActions, {
    approve: { from: "PENDING", to: "APPROVED" },
    reject: { from: "PENDING", to: "REJECTED" },
    suspend: { from: "APPROVED", to: "SUSPENDED" },
    reinstate: { from: "SUSPENDED", to: "APPROVED" },
  });
  for (const action of ["approve", "reject", "suspend", "reinstate"]) assert.equal(isStoreAction(action), true);
  for (const action of ["delete", "toString", "__proto__", "constructor", ""]) assert.equal(isStoreAction(action), false);
});

test("admins cannot change their own status or another admin's", () => {
  assert.deepEqual(canChangeUserStatus(1, { id: 2, role: "CUSTOMER" }, "SUSPENDED"), { allowed: true });
  assert.deepEqual(canChangeUserStatus(1, { id: 3, role: "MERCHANT" }, "SUSPENDED"), { allowed: true });
  assert.equal(canChangeUserStatus(1, { id: 1, role: "ADMIN" }, "SUSPENDED").allowed, false);
  const otherAdmin = canChangeUserStatus(1, { id: 4, role: "ADMIN" }, "SUSPENDED");
  assert.equal(otherAdmin.allowed, false);
  assert.equal(!otherAdmin.allowed && otherAdmin.code, "ADMIN_TARGET");
});

test("category names are trimmed, bounded to the products column and printable", () => {
  assert.equal(categoryName.parse("  Home & Garden "), "Home & Garden");
  assert.equal(categoryName.parse("إلكترونيات"), "إلكترونيات");
  assert.equal(categoryName.parse("x".repeat(60)).length, 60);
  for (const bad of ["", "   ", "x".repeat(61), "a\nb", 5, null]) assert.equal(categoryName.safeParse(bad).success, false);
});

test("a category row from raw SQL with no products serializes to plain JSON numbers", () => {
  // The MariaDB adapter returns INT UNSIGNED and COUNT(*) as BigInt; res.json() throws on BigInt.
  const category = toCategory({ id: 16n, name: "Stationery", isActive: 1, productCount: 0n });
  assert.deepEqual(category, { id: 16, name: "Stationery", isActive: true, productCount: 0 });
  assert.equal(JSON.stringify(category), '{"id":16,"name":"Stationery","isActive":true,"productCount":0}');
  assert.deepEqual(toCategory({ id: 3, name: "Books", isActive: 0, productCount: 12n }),
    { id: 3, name: "Books", isActive: false, productCount: 12 });
});
