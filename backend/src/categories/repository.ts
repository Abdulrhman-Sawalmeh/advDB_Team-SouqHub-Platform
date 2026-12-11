import { z } from "zod";
import { prisma } from "../db/prisma";
import { Prisma } from "../generated/prisma/client";

// products.category is VARCHAR(60); names are compared with the database's
// case-insensitive collation, exactly like the existing catalogue filters.
export const categoryName = z.string().trim().min(1).max(60).refine((name) => !/[\u0000-\u001f]/.test(name));

export class CategoryError extends Error {
  constructor(readonly status: 400 | 404 | 409, readonly code: string, message: string) {
    super(message);
  }
}

// Raw queries through the MariaDB adapter return INT UNSIGNED and COUNT(*) as
// BigInt, which res.json() cannot serialize. Always convert to plain numbers.
export type CategoryRow = { id: bigint | number; name: string; isActive: number | boolean; productCount: bigint | number };

export type AdminCategory = { id: number; name: string; isActive: boolean; productCount: number };

export function toCategory(row: CategoryRow): AdminCategory {
  return { id: Number(row.id), name: row.name, isActive: Boolean(row.isActive), productCount: Number(row.productCount) };
}

// Product writes call this inside their transaction. FOR SHARE blocks a
// concurrent rename/deactivate until the product write commits.
export async function lockActiveCategory(tx: Prisma.TransactionClient, name: string): Promise<string | null> {
  const [row] = await tx.$queryRaw<{ name: string }[]>`
    SELECT name FROM categories WHERE name = ${name} AND is_active = 1 FOR SHARE`;
  return row?.name ?? null;
}

export async function listActiveCategories(): Promise<string[]> {
  const rows = await prisma.categories.findMany({
    where: { is_active: true }, orderBy: { name: "asc" }, select: { name: true },
  });
  return rows.map((row) => row.name);
}

export async function listCategories(): Promise<AdminCategory[]> {
  const rows = await prisma.$queryRaw<CategoryRow[]>`
    SELECT c.id, c.name, c.is_active AS isActive,
      (SELECT COUNT(*) FROM products p WHERE p.category = c.name) AS productCount
    FROM categories c
    ORDER BY c.name, c.id`;
  return rows.map(toCategory);
}

function duplicateName(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

const nameTaken = () => new CategoryError(409, "CATEGORY_EXISTS", "A category with this name already exists.");
const missing = () => new CategoryError(404, "CATEGORY_NOT_FOUND", "Category not found.");
const inUse = (count: number) => new CategoryError(409, "CATEGORY_IN_USE",
  `${count} product(s) use this category. Move them to another category first.`);

export async function createCategory(name: string, audit: (tx: Prisma.TransactionClient, id: number) => Promise<void>) {
  try {
    return await prisma.$transaction(async (tx) => {
      const category = await tx.categories.create({ data: { name }, select: { id: true, name: true, is_active: true } });
      await audit(tx, category.id);
      return { id: category.id, name: category.name, isActive: category.is_active, productCount: 0 };
    });
  } catch (error) {
    if (duplicateName(error)) throw nameTaken();
    throw error;
  }
}

type CategoryChange = { name?: string; isActive?: boolean };

// The category row lock is taken first, so product writes holding FOR SHARE on
// it finish before products are counted or renamed.
async function lockCategory(tx: Prisma.TransactionClient, id: number) {
  const [row] = await tx.$queryRaw<{ id: number; name: string; isActive: number }[]>`
    SELECT id, name, is_active AS isActive FROM categories WHERE id = ${id} FOR UPDATE`;
  if (!row) throw missing();
  return row;
}

async function countProducts(tx: Prisma.TransactionClient, name: string) {
  const [row] = await tx.$queryRaw<{ total: bigint | number }[]>`
    SELECT COUNT(*) AS total FROM products WHERE category = ${name}`;
  return Number(row?.total ?? 0);
}

export async function updateCategory(
  id: number,
  change: CategoryChange,
  audit: (tx: Prisma.TransactionClient, before: { name: string; isActive: boolean }, renamedProducts: number) => Promise<void>,
): Promise<AdminCategory> {
  try {
    return await prisma.$transaction(async (tx) => {
      const before = await lockCategory(tx, id);
      if (change.isActive === false && before.isActive) {
        const used = await countProducts(tx, before.name);
        if (used > 0) throw inUse(used);
      }
      let renamedProducts = 0;
      if (change.name !== undefined && change.name !== before.name) {
        await tx.categories.update({ where: { id }, data: { name: change.name } });
        // Same transaction: products never point at a name that no longer exists.
        // The product UPDATE triggers queue each product for search re-indexing.
        renamedProducts = await tx.$executeRaw`
          UPDATE products SET category = ${change.name} WHERE category = ${before.name}`;
      }
      if (change.isActive !== undefined) {
        await tx.categories.update({ where: { id }, data: { is_active: change.isActive } });
      }
      await audit(tx, { name: before.name, isActive: Boolean(before.isActive) }, renamedProducts);
      const name = change.name ?? before.name;
      return {
        id, name,
        isActive: change.isActive ?? Boolean(before.isActive),
        productCount: await countProducts(tx, name),
      };
    });
  } catch (error) {
    if (duplicateName(error)) throw nameTaken();
    throw error;
  }
}

export async function deleteCategory(id: number, audit: (tx: Prisma.TransactionClient, name: string) => Promise<void>) {
  await prisma.$transaction(async (tx) => {
    const category = await lockCategory(tx, id);
    const used = await countProducts(tx, category.name);
    if (used > 0) throw inUse(used);
    await tx.categories.delete({ where: { id } });
    await audit(tx, category.name);
  });
}
