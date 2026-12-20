import { operationsAlerts } from "./alerts";
import { redis } from "../auth/session";
import { db } from "../db/pool";
import { prisma } from "../db/prisma";
import type { Prisma } from "../generated/prisma/client";
import type { stores_status, users_role, users_status } from "../generated/prisma/enums";
import { logShippingStatus } from "../observability/logger";
import { elasticHealth } from "../search/client";
import { logAdminAction, recordAudit } from "./audit";
import { canChangeUserStatus, storeActions, type StoreAction } from "./rules";

export class AdminError extends Error {
  constructor(readonly status: 400 | 404 | 409, readonly code: string, message: string) {
    super(message);
  }
}

const pageSize = 50;

function page<T>(rows: T[], pageNumber: number) {
  return { items: rows.slice(0, pageSize), page: pageNumber, pageSize, hasMore: rows.length > pageSize };
}

// ---- UC-16: stores ---------------------------------------------------------

export type StoreFilter = { status?: stores_status; q?: string; page: number };

export async function listStores(filter: StoreFilter) {
  const rows = await prisma.stores.findMany({
    where: {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.q ? { name: { contains: filter.q } } : {}),
    },
    // Oldest pending applications first is the useful order for a review queue.
    orderBy: { id: filter.status === "PENDING" ? "asc" : "desc" },
    skip: (filter.page - 1) * pageSize,
    take: pageSize + 1,
    select: {
      id: true, name: true, slug: true, description: true, status: true, currency: true, created_at: true,
      tenants: {
        select: {
          id: true, country_code: true,
          users: { where: { role: "MERCHANT" }, orderBy: { id: "asc" }, take: 1, select: { id: true, name: true, email: true, status: true } },
        },
      },
      _count: { select: { products: true, orders: true } },
    },
  });
  return page(rows.map((store) => ({
    id: store.id,
    name: store.name,
    slug: store.slug,
    description: store.description,
    status: store.status,
    currency: store.currency,
    createdAt: store.created_at,
    tenantId: store.tenants.id,
    countryCode: store.tenants.country_code,
    owner: store.tenants.users[0] ?? null,
    productCount: store._count.products,
    orderCount: store._count.orders,
  })), filter.page);
}

export async function changeStoreStatus(adminId: number, storeId: number, action: StoreAction) {
  const { from, to } = storeActions[action];
  const changed = await prisma.$transaction(async (tx) => {
    // The conditional update is the concurrency check: only one admin wins.
    // The stores UPDATE trigger queues the store for search re-indexing, which
    // removes or restores all of its products in Elasticsearch.
    const result = await tx.stores.updateMany({ where: { id: storeId, status: from }, data: { status: to } });
    if (result.count !== 1) return false;
    await recordAudit(tx, { adminId, action: "store." + action, targetType: "STORE", targetId: storeId, details: { from, to } });
    return true;
  });

  if (changed) {
    logAdminAction({ adminId, action: "store." + action, targetType: "STORE", targetId: storeId, details: { from, to } });
    return { storeId, status: to };
  }

  const store = await prisma.stores.findUnique({ where: { id: storeId }, select: { status: true } });
  if (!store) throw new AdminError(404, "STORE_NOT_FOUND", "Store not found.");
  throw new AdminError(409, "INVALID_TRANSITION", `The store must be ${from} before it can be changed to ${to}.`);
}

// ---- UC-18: users ----------------------------------------------------------

export type UserFilter = { role?: users_role; status?: users_status; q?: string; page: number };

export async function listUsers(filter: UserFilter) {
  const where: Prisma.usersWhereInput = {
    ...(filter.role ? { role: filter.role } : {}),
    ...(filter.status ? { status: filter.status } : {}),
    ...(filter.q ? { OR: [{ name: { contains: filter.q } }, { email: { contains: filter.q } }] } : {}),
  };
  const rows = await prisma.users.findMany({
    where,
    orderBy: { id: "desc" },
    skip: (filter.page - 1) * pageSize,
    take: pageSize + 1,
    select: { id: true, name: true, email: true, role: true, status: true, tenant_id: true, created_at: true },
  });
  return page(rows.map((user) => ({
    id: user.id, name: user.name, email: user.email, role: user.role, status: user.status,
    tenantId: user.tenant_id, createdAt: user.created_at,
  })), filter.page);
}

export async function changeUserStatus(adminId: number, userId: number, status: users_status) {
  const action = status === "SUSPENDED" ? "user.suspend" : "user.reactivate";
  const result = await prisma.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ id: bigint | number; role: users_role; status: users_status }[]>`
      SELECT id, role, status FROM users WHERE id = ${userId} FOR UPDATE`;
    if (!row) throw new AdminError(404, "USER_NOT_FOUND", "User not found.");
    // The adapter returns INT UNSIGNED as BigInt; compare IDs as numbers.
    const target = { ...row, id: Number(row.id) };
    const decision = canChangeUserStatus(adminId, target, status);
    if (!decision.allowed) throw new AdminError(409, decision.code, decision.message);
    if (target.status === status) return { changed: false, role: target.role };
    await tx.users.update({ where: { id: userId }, data: { status, session_version: { increment: 1 } } });
    await recordAudit(tx, { adminId, action, targetType: "USER", targetId: userId, details: { from: target.status, to: status } });
    return { changed: true, role: target.role };
  });
  // Changing status invalidates every previously issued session, including unused ones.
  if (result.changed) {
    logAdminAction({ adminId, action, targetType: "USER", targetId: userId, details: { to: status, role: result.role } });
  }
  return { userId, status, changed: result.changed };
}

// ---- UC-19: platform overview ----------------------------------------------

async function check<T>(probe: () => Promise<T>, timeoutMs = 3000) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const value = await Promise.race([
      probe(),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), timeoutMs); }),
    ]);
    return { status: "ok" as const, ...(value && typeof value === "object" ? value : {}) };
  } catch {
    return { status: "unavailable" as const };
  } finally {
    clearTimeout(timer);
  }
}

type DailyRow = { date: string; currency: string; orders: number; sales: string };

export async function overview(days = 30) {
  const [usersByRole, storesByStatus, ordersByStatus, daily, products, queue, recentActions, database, cache, search] =
    await Promise.all([
      prisma.users.groupBy({ by: ["role", "status"], _count: { _all: true }, orderBy: [{ role: "asc" }, { status: "asc" }] }),
      prisma.stores.groupBy({ by: ["status"], _count: { _all: true }, orderBy: { status: "asc" } }),
      // Exact transactional summary: one row per store/status rather than a full order scan.
      prisma.$queryRaw<{ status: string; count: bigint | number }[]>`
        SELECT status, CAST(SUM(order_count) AS UNSIGNED) AS count
        FROM order_status_counts GROUP BY status HAVING SUM(order_count)>0 ORDER BY status`,
      prisma.$queryRaw<DailyRow[]>`
        SELECT CAST(DATE(created_at) AS CHAR) AS date, currency,
          CAST(COUNT(*) AS DOUBLE) AS orders,
          CAST(SUM(CASE WHEN status IN ('paid','delivered') THEN total ELSE 0 END) AS CHAR) AS sales
        FROM orders
        WHERE created_at >= DATE_SUB(CURRENT_DATE, INTERVAL ${days - 1} DAY)
        GROUP BY date, currency
        ORDER BY date, currency`,
      prisma.$queryRaw<{ total: bigint | number; visible: bigint | number }[]>`
        SELECT COUNT(*) AS total,
          CAST(COALESCE(SUM(p.is_active = 1 AND s.status = 'APPROVED' AND s.tenant_id = p.tenant_id), 0) AS SIGNED) AS visible
        FROM products p INNER JOIN stores s ON s.id = p.store_id`,
      prisma.$queryRaw<{ pending: bigint | number; oldest: Date | null }[]>`
        SELECT COUNT(*) AS pending, MIN(changed_at) AS oldest FROM search_sync_queue`,
      prisma.admin_audit_log.findMany({
        orderBy: { id: "desc" }, take: 20,
        select: { id: true, action: true, target_type: true, target_id: true, details: true, created_at: true,
          admin: { select: { id: true, name: true } } },
      }),
      check(() => db.query("SELECT 1").then(() => ({}))),
      check(() => redis.ping().then(() => ({}))),
      check(() => elasticHealth()),
    ]);

  const health = {
    database, redis: cache, elasticsearch: search,
    searchSync: { pending: Number(queue[0]?.pending ?? 0), oldestChange: queue[0]?.oldest ?? null },
    logShipping: logShippingStatus(),
  };
  return {
    generatedAt: new Date().toISOString(),
    alerts: operationsAlerts(health),
    users: usersByRole.map((row) => ({ role: row.role, status: row.status, count: row._count._all })),
    stores: storesByStatus.map((row) => ({ status: row.status, count: row._count._all })),
    orders: {
      byStatus: ordersByStatus.map((row) => ({ status: row.status, count: Number(row.count) })),
      days: daily,
    },
    products: { total: Number(products[0]?.total ?? 0), visible: Number(products[0]?.visible ?? 0) },
    health,
    recentActions: recentActions.map((entry) => ({
      id: entry.id.toString(),
      action: entry.action,
      targetType: entry.target_type,
      targetId: entry.target_id.toString(),
      details: entry.details,
      createdAt: entry.created_at,
      admin: entry.admin,
    })),
  };
}
