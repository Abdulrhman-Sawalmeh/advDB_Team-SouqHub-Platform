import assert from "node:assert/strict";
import { test } from "node:test";
import { createPool, type PoolConnection } from "mysql2/promise";
import { retryTransaction } from "../src/db/retryTransaction";

test("real InnoDB deadlock and consistent lock order", async () => {
  assert.equal(process.env.DB_HOST,"127.0.0.1");
  assert.equal(process.env.DB_NAME,"souqhub_advanced_test");
  assert.equal(process.env.DB_PORT,"13410");
  const pool=createPool({host:process.env.DB_HOST,port:13410,user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:process.env.DB_NAME,connectionLimit:2});
  const a=await pool.getConnection(), b=await pool.getConnection();
  const lock=(c:PoolConnection,id:number)=>c.execute("SELECT id FROM products WHERE id=? FOR UPDATE",[id]);
  try {
    await a.beginTransaction(); await b.beginTransaction();
    await lock(a,1); await lock(b,2);
    // Two workers intentionally acquire opposite locks. InnoDB selects a victim.
    const actual = await Promise.allSettled([
      lock(a,2).finally(()=>a.rollback()),
      lock(b,1).finally(()=>b.rollback()),
    ]);
    const failures = actual.filter(r=>r.status==="rejected") as PromiseRejectedResult[];
    assert.equal(failures.length,1);
    assert.equal(failures[0].reason.code,"ER_LOCK_DEADLOCK");
    console.log("PASS reproduced real deadlock, victim error",failures[0].reason.code,failures[0].reason.errno);
    // Retry the rolled-back work; both workers use the same ascending lock order.
    const ordered = async (c:PoolConnection) => retryTransaction(async()=>{
      await c.beginTransaction();
      try {
        await lock(c,1); await lock(c,2);
        await c.execute("UPDATE products SET stock_qty=stock_qty WHERE id IN (1,2)");
        await c.commit();
        return "committed";
      } catch(error){await c.rollback();throw error;}
    });
    assert.deepEqual(await Promise.all([ordered(a),ordered(b)]),["committed","committed"]);
    console.log("PASS two concurrent workers committed with ascending lock order and bounded deadlock retry");
  } finally {
    await a.rollback(); await b.rollback();
    a.release(); b.release(); await pool.end();
  }
});
