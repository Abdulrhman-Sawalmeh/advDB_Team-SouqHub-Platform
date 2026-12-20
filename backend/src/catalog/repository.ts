import type { RowDataPacket } from "mysql2";
import { db } from "../db/pool";

export type Page = { page: number; pageSize: number };
export type ProductQuery = Page & { storeId?: number; category?: string };

interface StoreRow extends RowDataPacket {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  currency: string;
}

interface ProductRow extends RowDataPacket {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  category: string;
  price: string;
  stockQty: number;
  storeId: number;
  storeName: string;
  storeSlug: string;
  currency: string;
}

interface CategoryRow extends RowDataPacket {
  category: string;
}

const storeColumns = "s.id, s.name, s.slug, s.description, s.logo_url AS logoUrl, s.contact_email AS contactEmail, s.contact_phone AS contactPhone, s.currency";
const productColumns = `
  CAST(p.id AS CHAR) AS id, p.title, p.category, p.description, p.image_url AS imageUrl,
  CAST(p.price AS CHAR) AS price, p.stock_qty AS stockQty,
  s.id AS storeId, s.name AS storeName, s.slug AS storeSlug, s.currency
`;
// Match both store and tenant IDs: the course schema's FK alone does not
// guarantee the product's tenant_id is consistent with its store.
const publicProducts = `
  FROM products p
  INNER JOIN stores s ON s.id = p.store_id AND s.tenant_id = p.tenant_id
  WHERE s.status = 'APPROVED' AND p.is_active = 1
`;

function pageResult<T>(rows: T[], { page, pageSize }: Page) {
  return { items: rows.slice(0, pageSize), page, pageSize, hasMore: rows.length > pageSize };
}

function pageParams({ page, pageSize }: Page) {
  return [pageSize + 1, (page - 1) * pageSize];
}

function toStore(row: StoreRow) {
  return { id: row.id, name: row.name, slug: row.slug, description: row.description, logoUrl: row.logoUrl, contactEmail: row.contactEmail, contactPhone: row.contactPhone, currency: row.currency };
}

function toProduct(row: ProductRow) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    imageUrl: row.imageUrl,
    category: row.category,
    price: row.price,
    stockQty: row.stockQty,
    storeId: row.storeId,
    store: { id: row.storeId, name: row.storeName, slug: row.storeSlug, currency: row.currency },
  };
}

export type PublicProduct = ReturnType<typeof toProduct>;

// Keyset batches avoid OFFSET scans and preserve unsigned BIGINT identifiers.
export async function scanPublicProducts(after: string, limit: number): Promise<PublicProduct[]> {
  const [rows] = await db.execute<ProductRow[]>(
    `SELECT ${productColumns} ${publicProducts}
     AND p.id > CAST(? AS UNSIGNED) ORDER BY p.id ASC LIMIT ?`,
    [after, limit],
  );
  return rows.map(toProduct);
}

export async function getPublicProductsByIds(ids: string[]): Promise<PublicProduct[]> {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => "CAST(? AS UNSIGNED)").join(", ");
  const [rows] = await db.execute<ProductRow[]>(
    `SELECT ${productColumns} ${publicProducts} AND p.id IN (${placeholders})`,
    ids,
  );
  return rows.map(toProduct);
}

export const catalogRepository = {
  async listStores(page: Page) {
    const [rows] = await db.execute<StoreRow[]>(
      `SELECT ${storeColumns} FROM stores s WHERE s.status = 'APPROVED'
       ORDER BY s.id ASC LIMIT ? OFFSET ?`,
      pageParams(page),
    );
    return pageResult(rows.map(toStore), page);
  },

  async getStore(storeId: number) {
    const [rows] = await db.execute<StoreRow[]>(
      `SELECT ${storeColumns} FROM stores s WHERE s.status = 'APPROVED' AND s.id = ?`,
      [storeId],
    );
    return rows[0] ? toStore(rows[0]) : null;
  },

  async listProducts(query: ProductQuery) {
    const conditions: string[] = [];
    const values: (number | string)[] = [];
    if (query.storeId !== undefined) {
      conditions.push("AND s.id = ?");
      values.push(query.storeId);
    }
    if (query.category !== undefined) {
      conditions.push("AND p.category = ?");
      values.push(query.category);
    }
    const [rows] = await db.execute<ProductRow[]>(
      `SELECT ${productColumns} ${publicProducts} ${conditions.join(" ")}
       ORDER BY p.id ASC LIMIT ? OFFSET ?`,
      [...values, ...pageParams(query)],
    );
    return pageResult(rows.map(toProduct), query);
  },

  async getProduct(productId: string) {
    const [rows] = await db.execute<ProductRow[]>(
      `SELECT ${productColumns} ${publicProducts} AND p.id = CAST(? AS UNSIGNED)`,
      [productId],
    );
    return rows[0] ? toProduct(rows[0]) : null;
  },

  async listCategories(page: Page) {
    const [rows] = await db.execute<CategoryRow[]>(
      `SELECT DISTINCT p.category ${publicProducts} ORDER BY p.category ASC LIMIT ? OFFSET ?`,
      pageParams(page),
    );
    return pageResult(rows.map((row) => row.category), page);
  },
};

export type CatalogRepository = typeof catalogRepository;
