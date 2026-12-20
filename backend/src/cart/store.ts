import { prisma } from "../db/prisma";
import { redis } from "../auth/session";
import { CartError, type Cart } from "./model";

export const guestCookie = "souqhub_guest_cart";
export const cartTtlSeconds = 30 * 24 * 60 * 60;
export const customerCartKey = (userId: number) => "souqhub:cart:user:" + userId;
export const guestCartKey = (guestId: string) => "souqhub:cart:guest:" + guestId;

export function deserializeCart(raw: string | null): Cart | null {
  return raw === null ? null : JSON.parse(raw) as Cart;
}

export async function clearPurchasedCart(userId: number, revision: string) {
  await redis.eval(
    "local raw = redis.call('GET', KEYS[1]); " +
      "if raw and cjson.decode(raw).revision == ARGV[1] then return redis.call('DEL', KEYS[1]) end; return 0",
    { keys: [customerCartKey(userId)], arguments: [revision] },
  );
}

// All authenticated cart reads and writes share checkout's per-user lock.
export async function withCustomerCart<T>(userId: number, operation: () => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    const [user] = await tx.$queryRaw<{ id: number }[]>`
      SELECT id FROM users WHERE id = ${userId} AND role = 'CUSTOMER' AND status = 'ACTIVE' FOR UPDATE`;
    if (!user) throw new CartError(403, "CUSTOMER_REQUIRED", "An active customer account is required.");
    const cart = deserializeCart(await redis.get(customerCartKey(userId)));
    if (cart) {
      const purchased = await tx.checkout_order_details.findUnique({
        where: { user_id_cart_revision: { user_id: userId, cart_revision: cart.revision } },
        select: { order_id: true },
      });
      if (purchased) await clearPurchasedCart(userId, cart.revision);
    }
    return operation();
  });
}

export async function mergeGuestCart(
  userId: number, guestId: string, combine: (account: Cart | null, guest: Cart) => Promise<Cart>,
) {
  return withCustomerCart(userId, async () => {
    const keys = [customerCartKey(userId), guestCartKey(guestId)];
    for (let attempt = 0; attempt < 8; attempt++) {
      const [accountRaw, guestRaw] = await redis.mGet(keys);
      if (!guestRaw) return;
      const merged = await combine(deserializeCart(accountRaw), JSON.parse(guestRaw) as Cart);
      const applied = await redis.eval(
        "if (redis.call('GET', KEYS[1]) or '') ~= ARGV[1] or redis.call('GET', KEYS[2]) ~= ARGV[2] then return 0 end; " +
          "redis.call('SET', KEYS[1], ARGV[3], 'EX', ARGV[4]); redis.call('DEL', KEYS[2]); return 1",
        { keys, arguments: [accountRaw ?? "", guestRaw, JSON.stringify(merged), String(cartTtlSeconds)] },
      );
      if (applied === 1) return;
    }
    throw new CartError(409, "CART_CHANGED", "The cart changed. Please retry.");
  });
}
