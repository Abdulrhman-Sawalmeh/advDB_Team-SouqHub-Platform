import { randomBytes } from "node:crypto";
import { redis } from "../auth/session";
import { CartError } from "../cart/model";
import { clearPurchasedCart, customerCartKey, deserializeCart } from "../cart/store";
import { prisma } from "../db/prisma";
import { retryTransaction } from "../db/retryTransaction";
import { Prisma } from "../generated/prisma/client";
import type { orders_status } from "../generated/prisma/enums";
import { merchantNextStatus, quoteCart, type PurchasableProduct } from "./rules";

type Checkout = { addressId: number; revision: string; total: string; currency: string };
type Merchant = { storeId: number; tenantId: number };
type OrderOwner = { userId: number } | Merchant;

const summaryFields = {
  id: true, order_number: true, status: true, total: true, currency: true,
  item_count: true, created_at: true, updated_at: true,
  stores: { select: { name: true } },
} as const;

const detailFields = {
  ...summaryFields,
  shipping_city: true, shipping_country: true,
  checkout_details: { select: { recipient_name: true, phone: true, address_line: true } },
  order_items: {
    orderBy: { id: "asc" },
    select: {
      product_id: true, quantity: true, unit_price: true, line_total: true,
      products: { select: { title: true } },
    },
  },
} satisfies Prisma.ordersSelect;

function summary(order: Prisma.ordersGetPayload<{ select: typeof summaryFields }>) {
  return {
    id: order.id.toString(), number: order.order_number, status: order.status, total: order.total.toFixed(2),
    currency: order.currency, itemCount: order.item_count, createdAt: order.created_at,
    updatedAt: order.updated_at, storeName: order.stores.name,
  };
}

function ownership(owner: OrderOwner): Prisma.ordersWhereInput {
  return "userId" in owner
    ? { checkout_details: { is: { user_id: owner.userId } } }
    : { store_id: owner.storeId, tenant_id: owner.tenantId };
}

const missingOrder = () => new CartError(404, "ORDER_NOT_FOUND", "Order not found.");

export async function listOrders(owner: OrderOwner, page: number) {
  const pageSize = 20;
  const rows = await prisma.orders.findMany({
    where: ownership(owner), select: summaryFields,
    orderBy: { id: "desc" }, skip: (page - 1) * pageSize, take: pageSize + 1,
  });
  return { orders: rows.slice(0, pageSize).map(summary), page, hasMore: rows.length > pageSize };
}

export async function getOrder(owner: OrderOwner, orderId: bigint) {
  const order = await prisma.orders.findFirst({ where: { id: orderId, ...ownership(owner) }, select: detailFields });
  if (!order) throw missingOrder();
  const shipping = order.checkout_details;
  return {
    ...summary(order),
    shipping: shipping ? {
      recipientName: shipping.recipient_name, phone: shipping.phone, addressLine: shipping.address_line,
      city: order.shipping_city, country: order.shipping_country,
    } : null,
    paymentMethod: shipping ? "cod" : null,
    items: order.order_items.map((item) => ({
      productId: item.product_id.toString(), title: item.products.title, quantity: item.quantity,
      unitPrice: item.unit_price.toFixed(2), lineTotal: item.line_total.toFixed(2),
    })),
  };
}

export async function checkout(userId: number, input: Checkout) {
  const order = await retryTransaction(() => prisma.$transaction(async (tx) => {
    // Serialize retries from the same account before checking the unique revision.
    const [user] = await tx.$queryRaw<{ name: string; email: string }[]>`
      SELECT name, email FROM users WHERE id = ${userId} AND role = 'CUSTOMER' AND status = 'ACTIVE' FOR UPDATE`;
    if (!user) throw new CartError(403, "CUSTOMER_REQUIRED", "A customer account is required.");
    const saved = await tx.checkout_order_details.findUnique({
      where: { user_id_cart_revision: { user_id: userId, cart_revision: input.revision } },
      select: { order_id: true },
    });
    if (saved) return { id: saved.order_id, created: false };

    const cart = deserializeCart(await redis.get(customerCartKey(userId)));
    if (!cart || cart.revision !== input.revision) {
      throw new CartError(409, "CART_CHANGED", "Review the current cart before placing an order.");
    }
    const address = await tx.customer_addresses.findFirst({ where: { id: input.addressId, user_id: userId } });
    if (!address) throw new CartError(404, "ADDRESS_NOT_FOUND", "Shipping address not found.");

    const [store] = await tx.$queryRaw<{ tenantId: bigint; currency: string }[]>`
      SELECT tenant_id AS tenantId, currency FROM stores
      WHERE id = ${cart.storeId} AND status = 'APPROVED' FOR UPDATE`;
    if (!store) throw new CartError(409, "STORE_UNAVAILABLE", "This store is no longer available.");
    const tenantId = Number(store.tenantId);
    const ids = Prisma.join(cart.items.map(({ productId }) => Prisma.sql`CAST(${productId} AS UNSIGNED)`));
    const products = await tx.$queryRaw<PurchasableProduct[]>`
      SELECT CAST(id AS CHAR) AS id, CAST(price AS CHAR) AS price, CAST(stock_qty AS DOUBLE) AS stock
      FROM products WHERE tenant_id = ${tenantId} AND store_id = ${cart.storeId}
        AND is_active = 1 AND id IN (${ids})
      ORDER BY id FOR UPDATE`;
    const quote = quoteCart(cart, products);
    if (quote.total !== input.total || store.currency !== input.currency) {
      throw new CartError(409, "PRICE_CHANGED", "The total changed. Review the cart before placing your order.");
    }

    const [firstName, ...lastName] = user.name.trim().split(/\s+/);
    const now = new Date();
    const customer = await tx.customers.upsert({
      where: { store_id_email: { store_id: cart.storeId, email: user.email } },
      create: {
        store_id: cart.storeId, tenant_id: tenantId, email: user.email,
        first_name: firstName.slice(0, 60), last_name: lastName.join(" ").slice(0, 60),
        phone: address.phone, city: address.city, country_code: address.country_code, created_at: now,
      },
      update: {},
      select: { id: true, tenant_id: true },
    });
    if (customer.tenant_id !== tenantId) {
      throw new CartError(409, "STORE_UNAVAILABLE", "This store's customer record is unavailable.");
    }
    const { id } = await tx.orders.create({
      data: {
        store_id: cart.storeId, tenant_id: tenantId, customer_id: customer.id,
        order_number: "SH-" + randomBytes(10).toString("hex").toUpperCase(),
        status: "pending", channel: "web", currency: store.currency,
        subtotal: quote.total, total: quote.total, item_count: quote.itemCount,
        shipping_city: address.city, shipping_country: address.country_code, created_at: now, updated_at: now,
        checkout_details: { create: {
          user_id: userId, cart_revision: input.revision, recipient_name: address.recipient_name,
          phone: address.phone, address_line: address.address_line,
        } },
        order_items: { createMany: { data: quote.lines.map((line) => ({
          tenant_id: tenantId, product_id: BigInt(line.productId), quantity: line.quantity,
          unit_price: line.price, line_total: line.lineTotal,
        })) } },
      },
      select: { id: true },
    });
    const linesById = new Map(quote.lines.map((line) => [line.productId, line]));
    for (const { id: productId } of products) {
      const line = linesById.get(productId)!;
      const result = await tx.products.updateMany({
        where: { id: BigInt(productId), tenant_id: tenantId, store_id: cart.storeId,
          stock_qty: { gte: line.quantity }, is_active: true },
        data: { stock_qty: { decrement: line.quantity } },
      });
      if (!result.count) throw new CartError(409, "QUANTITY_UNAVAILABLE", "A product is no longer available.");
    }
    // The marketplace event commits atomically with the order and stock. An idempotent
    // checkout retry returns above, so it cannot add a duplicate placement event.
    await tx.events.create({ data: {
      tenant_id: tenantId, store_id: cart.storeId, customer_id: customer.id,
      session_id: input.revision.replaceAll("-", ""), event_type: "order_placed",
      order_id: id, device: "app", country_code: address.country_code, occurred_at: now,
    } });
    return { id, created: true };
  }));

  try {
    await clearPurchasedCart(userId, input.revision);
  } catch {
    console.error("Checkout committed; clearing the purchased cart can be retried.");
  }
  return { orderId: order.id.toString(), created: order.created };
}

export async function transitionOrder(owner: OrderOwner, id: bigint, target: orders_status) {
  return retryTransaction(() => prisma.$transaction(async (tx) => {
    const order = await tx.orders.findFirst({
      where: { id, ...ownership(owner) }, select: { status: true, store_id: true, tenant_id: true, checkout_details: { select: { order_id: true } } },
    });
    if (!order) throw missingOrder();

    if (!order.checkout_details) throw new CartError(409, "INVALID_TRANSITION", "This order is read-only.");
    const cancelling = target === "cancelled";
    if (cancelling && order.status === "cancelled") return;
    const next = merchantNextStatus[order.status as keyof typeof merchantNextStatus];
    if (cancelling ? order.status !== "pending" : target !== next) {
      throw new CartError(409, "INVALID_TRANSITION", "This status change is unavailable.");
    }
    const changed = await tx.orders.updateMany({
      where: { id, status: order.status, ...ownership(owner) }, data: { status: target, updated_at: new Date() },
    });
    if (!changed.count) {
      throw new CartError(409, "ORDER_CHANGED", "The order status changed. Refresh and try again.");
    }
    if (!cancelling) return;
    const lines = await tx.order_items.findMany({ where: { order_id: id, tenant_id: order.tenant_id },
      orderBy: { product_id: "asc" }, select: { product_id: true, quantity: true } });
    for (const line of lines) {
      const restored = await tx.products.updateMany({
        where: { id: line.product_id, tenant_id: order.tenant_id, store_id: order.store_id },
        data: { stock_qty: { increment: line.quantity } },
      });
      if (!restored.count) throw new CartError(409, "RESTOCK_FAILED", "The order could not be cancelled.");
    }
  }));
}

export async function salesReport(owner: Merchant, start: string, end: string) {
  const days = await prisma.$queryRaw<{ date: string; currency: string; orders: number; sales: string }[]>`
    SELECT CAST(DATE(created_at) AS CHAR) AS date, currency,
      CAST(COUNT(*) AS DOUBLE) AS orders,
      CAST(SUM(CASE WHEN status IN ('paid','delivered') THEN total ELSE 0 END) AS CHAR) AS sales
    FROM orders
    WHERE tenant_id = ${owner.tenantId} AND store_id = ${owner.storeId}
      AND created_at >= ${start} AND created_at < DATE_ADD(${end}, INTERVAL 1 DAY)
    GROUP BY date, currency
    ORDER BY date, currency`;
  const totals = new Map<string, { currency: string; orders: number; cents: bigint }>();
  for (const day of days) {
    const total = totals.get(day.currency) ?? { currency: day.currency, orders: 0, cents: 0n };
    const [whole, fraction = ""] = day.sales.split(".");
    total.cents += BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
    total.orders += day.orders;
    totals.set(day.currency, total);
  }
  // Filter the scoped order/date window before joining items/products. On skewed
  // stores MySQL otherwise chose product-first and read all historical items.
  const topProducts = await prisma.$queryRaw<{ productId: string; title: string; quantity: string }[]>`
    SELECT CAST(p.id AS CHAR) AS productId, p.title, CAST(SUM(i.quantity) AS CHAR) AS quantity
    FROM orders o
      STRAIGHT_JOIN order_items i ON i.order_id = o.id AND i.tenant_id = o.tenant_id
      STRAIGHT_JOIN products p ON p.id = i.product_id AND p.tenant_id = o.tenant_id AND p.store_id = o.store_id
    WHERE o.tenant_id = ${owner.tenantId} AND o.store_id = ${owner.storeId}
      AND o.created_at >= ${start} AND o.created_at < DATE_ADD(${end}, INTERVAL 1 DAY)
      AND o.status IN ('paid', 'delivered')
    GROUP BY p.id, p.title
    ORDER BY SUM(i.quantity) DESC, p.id ASC LIMIT 10`;
  return {
    days, topProducts,
    totals: [...totals.values()].map(({ currency, orders, cents }) => ({
      currency, orders, sales: (cents / 100n).toString() + "." + (cents % 100n).toString().padStart(2, "0"),
    })),
  };
}
