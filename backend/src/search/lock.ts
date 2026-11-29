import type { RowDataPacket } from "mysql2";
import { db } from "../db/pool";

// The rebuild CLI and all workers share this MySQL session-scoped lock.
// Catalogue writes never acquire it: the transactional queue captures them.
export async function withSearchLock<T>(operation: () => Promise<T>): Promise<{ acquired: false } | { acquired: true; value: T }> {
  const connection = await db.getConnection();
  const name = "souqhub:search-index:v1";
  let acquired = false;
  let reusable = true;
  try {
    const [rows] = await connection.execute<RowDataPacket[]>("SELECT GET_LOCK(?, 0) AS acquired", [name]);
    if (rows[0]?.acquired !== 1) return { acquired: false };
    acquired = true;
    return { acquired: true, value: await operation() };
  } finally {
    if (acquired) {
      try {
        const [rows] = await connection.execute<RowDataPacket[]>("SELECT RELEASE_LOCK(?) AS released", [name]);
        if (rows[0]?.released !== 1) reusable = false;
      } catch { reusable = false; }
    }
    if (reusable) connection.release();
    else connection.destroy();
  }
}
