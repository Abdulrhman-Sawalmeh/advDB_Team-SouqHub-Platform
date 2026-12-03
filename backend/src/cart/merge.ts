import { z } from "zod";
import { getPublicProductsByIds } from "../catalog/repository";
import { CartError, changeCart, type Cart } from "./model";
import { mergeGuestCart } from "./store";

export const mergeInput = z.strictObject({
  accountRevision: z.uuid(),
  guestRevision: z.uuid(),
});

export async function mergeBrowserCart(
  userId: number, guestCookie: unknown, confirmation?: z.infer<typeof mergeInput>,
) {
  const guestId = z.uuid().safeParse(guestCookie);
  if (!guestId.success) return;
  await mergeGuestCart(userId, guestId.data, async (account, guest) => {
    if (confirmation && (account?.revision !== confirmation.accountRevision || guest.revision !== confirmation.guestRevision)) {
      throw new CartError(409, "CART_CHANGED", "One of the carts changed. Review the current carts.");
    }
    if (account && account.storeId !== guest.storeId && !confirmation) {
      throw new CartError(409, "DIFFERENT_STORE", "The guest and account carts are from different stores.");
    }
    let merged: Cart | null = account?.storeId === guest.storeId ? account : null;
    const products = await getPublicProductsByIds(guest.items.map((item) => item.productId));
    const stock = new Map(products.filter((product) => product.storeId === guest.storeId)
      .map((product) => [product.id, product.stockQty]));
    for (const item of guest.items) {
      merged = changeCart(merged, { ...item, kind: "add", stock: stock.get(item.productId) ?? 0, storeId: guest.storeId });
    }
    if (!merged) throw new CartError(409, "CART_CHANGED", "The guest cart is empty.");
    return merged;
  });
}
