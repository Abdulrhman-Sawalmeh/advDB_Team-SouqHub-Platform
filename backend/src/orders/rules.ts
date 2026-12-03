import { CartError, cents, decimal, type Cart } from "../cart/model";

export const merchantNextStatus = {
  pending: "fulfilled",
  fulfilled: "shipped",
  shipped: "delivered",
} as const;

type PurchasableProduct = { id: string; price: string; stock: number };
export type { PurchasableProduct };

export function quoteCart(cart: Cart, products: PurchasableProduct[]) {
  const available = new Map(products.map((product) => [product.id, product]));
  let subtotal = 0n;
  let itemCount = 0;
  const lines = cart.items.map(({ productId, quantity }) => {
    const product = available.get(productId);
    if (!product || product.stock < quantity || cents(product.price) < 0n) {
      throw new CartError(409, "QUANTITY_UNAVAILABLE", "A product or quantity is no longer available.");
    }
    const lineTotal = cents(product.price) * BigInt(quantity);
    subtotal += lineTotal;
    itemCount += quantity;
    return { productId, quantity, price: product.price, lineTotal: decimal(lineTotal) };
  });
  if (subtotal > 999_999_999_999n) {
    throw new CartError(409, "TOTAL_TOO_LARGE", "The cart exceeds the maximum order amount.");
  }
  return { lines, itemCount, total: decimal(subtotal) };
}
