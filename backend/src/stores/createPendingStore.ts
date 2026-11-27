import { randomUUID } from "node:crypto";
import type { PoolConnection, ResultSetHeader } from "mysql2/promise";

type CreatePendingStoreInput = {
  storeName: string;
  countryCode: string;
  storeDescription?: string;
};

export async function createPendingStore(
  connection: PoolConnection,
  input: CreatePendingStoreInput,
) {
  const [tenant] = await connection.execute<ResultSetHeader>(
    `INSERT INTO tenants (name, plan, country_code, created_at)
     VALUES (?, 'basic', ?, CURRENT_TIMESTAMP)`,
    [input.storeName, input.countryCode],
  );

  const tenantId = tenant.insertId;
  const slug = `store-${randomUUID()}`;

  const [store] = await connection.execute<ResultSetHeader>(
    `INSERT INTO stores (tenant_id, name, slug, description, status, created_at)
     VALUES (?, ?, ?, ?, 'PENDING', CURRENT_TIMESTAMP)`,
    [tenantId, input.storeName, slug, input.storeDescription || null],
  );

  return {
    tenantId,
    storeId: store.insertId,
    status: "PENDING" as const,
  };
}