import { randomUUID } from "node:crypto";

export type Cart = {
  revision: string;
  storeId: number;
  items: { productId: string; quantity: number }[];
};

export type CartChange =
  | { kind: "add"; storeId: number; productId: string; quantity: number; stock: number; replaceRevision?: string }
  | { kind: "set"; productId: string; quantity: number; stock: number; storeId?: number }
  | { kind: "remove"; productId: string };

export class CartError extends Error {
  constructor(public status: number, public code: string, message: string, public revision?: string) {
    super(message);
  }
}

export const maxQuantity = 99;
const maxLines = 50;

export function changeCart(current: Cart | null, change: CartChange): Cart | null {
  if (change.kind === "add") {
    if (change.replaceRevision && current?.revision !== change.replaceRevision) {
      throw new CartError(409, "CART_CHANGED", "The cart changed. Retry the add to review the current cart.");
    }
    if (current && current.storeId !== change.storeId) {
      if (!change.replaceRevision) {
        throw new CartError(409, "DIFFERENT_STORE", "The cart contains items from a different store.", current.revision);
      }
      current = null;
    }
  }

  const items = current?.items ?? [];
  const existing = items.find((item) => item.productId === change.productId);
  if (change.kind !== "add" && (!current || !existing)) {
    throw new CartError(404, "ITEM_NOT_FOUND", "Cart item not found.");
  }
  if (change.kind === "remove") {
    const remaining = items.filter((item) => item.productId !== change.productId);
    return remaining.length && current
      ? { ...current, revision: randomUUID(), items: remaining }
      : null;
  }

  const quantity = change.quantity + (change.kind === "add" ? (existing?.quantity ?? 0) : 0);
  const stock = change.kind === "set" && current?.storeId !== change.storeId ? 0 : change.stock;
  if (quantity > Math.min(maxQuantity, stock)) {
    throw new CartError(409, "QUANTITY_UNAVAILABLE", "The requested quantity is unavailable.");
  }
  if (!existing && items.length >= maxLines) {
    throw new CartError(409, "CART_FULL", "The cart can contain up to 50 different products.");
  }
  const newLine = { productId: change.productId, quantity };
  return {
    revision: randomUUID(),
    storeId: change.kind === "add" ? change.storeId : current!.storeId,
    items: existing ? items.map((item) => item === existing ? newLine : item) : [...items, newLine],
  };
}

export function cents(price: string): bigint {
  const negative = price.startsWith("-");
  const [whole, fraction = ""] = (negative ? price.slice(1) : price).split(".");
  const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return negative ? -amount : amount;
}

export function decimal(amount: bigint): string {
  const absolute = amount < 0n ? -amount : amount;
  return (amount < 0n ? "-" : "") + (absolute / 100n).toString() + "." + (absolute % 100n).toString().padStart(2, "0");
}
