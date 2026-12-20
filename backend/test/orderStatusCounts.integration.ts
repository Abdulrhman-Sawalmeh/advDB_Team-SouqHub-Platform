// Only against a disposable schema; exercises the actual MySQL triggers and transaction rollback.
import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";

test("order status summary stays exact on insert, update, rollback and delete", async () => {
  assert.match(process.env.DB_HOST ?? "", /^(127\.0\.0\.1|localhost)$/);
  assert.match(process.env.DB_NAME ?? "", /^souqhub_(?:stage\d+_)?test(?:_\w+)?$/);
  const { db } = await import("../src/db/pool");
  const connection = await db.getConnection();
  try {
    const reconcile = async () => {
      const [rows] = await connection.query(`
        WITH actual AS (SELECT store_id,status,COUNT(*) n FROM orders GROUP BY store_id,status)
        SELECT a.store_id,a.status FROM actual a LEFT JOIN order_status_counts s USING(store_id,status)
          WHERE a.n<>COALESCE(s.order_count,0)
        UNION ALL SELECT s.store_id,s.status FROM order_status_counts s LEFT JOIN actual a USING(store_id,status)
          WHERE a.store_id IS NULL AND s.order_count<>0`);
      assert.deepEqual(rows, []);
    };
    await reconcile();
    const [parents] = await connection.query<any[]>("SELECT id,tenant_id,store_id FROM customers ORDER BY id LIMIT 1");
    assert.ok(parents.length, "Run the journey fixture first");
    const parent=parents[0];
    const [insert] = await connection.execute<any>(`INSERT INTO orders(tenant_id,store_id,customer_id,order_number,status,channel,currency,subtotal,total,item_count,shipping_country,created_at,updated_at)
      VALUES(?,?,?,?,'pending','web','USD',10,10,1,'PS',NOW(),NOW())`, [parent.tenant_id,parent.store_id,parent.id,"SUM-"+randomUUID().slice(0,12)]);
    const id=insert.insertId;
    try {
      await reconcile();
      await connection.beginTransaction();
      await connection.execute("UPDATE orders SET status='paid' WHERE id=?", [id]);
      await reconcile();
      await connection.rollback();
      await reconcile();
      const [restored] = await connection.query<any[]>("SELECT status FROM orders WHERE id=?", [id]);
      assert.equal(restored[0].status,"pending");
      await connection.execute("UPDATE orders SET status='paid' WHERE id=?", [id]);
      await reconcile();
      await connection.execute("UPDATE orders SET updated_at=DATE_ADD(updated_at,INTERVAL 1 SECOND) WHERE id=?", [id]);
      await reconcile();
    } finally {
      await connection.rollback();
      await connection.execute("DELETE FROM orders WHERE id=?", [id]);
    }
    await reconcile();
    console.log("PASS exact order counts after insert, update, rollback, no-op and delete");
  } finally {
    connection.release();
    await db.end();
  }
});
