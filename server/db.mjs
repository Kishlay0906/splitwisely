import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { readFile } from "node:fs/promises";
import { check } from "./money.mjs";
export const pool = new pg.Pool({
  connectionString:
    process.env.DATABASE_URL ??
    "postgres://split:split@127.0.0.1:5432/splitwisely",
});
export const orm = drizzle(pool);
export async function ready() {
  await orm.execute(sql`select 1`);
}
export async function tx(fn) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const value = await fn(c);
    await c.query("COMMIT");
    return value;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
export const rows = async (c, q, p = []) => (await c.query(q, p)).rows;
export const one = async (c, q, p = []) => (await rows(c, q, p))[0];
export async function migrate() {
  await tx(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(21450392)");
    await c.query(
      "CREATE TABLE IF NOT EXISTS schema_versions(version int PRIMARY KEY)",
    );
    if (
      !(await one(c, "SELECT version FROM schema_versions WHERE version=1"))
    ) {
      await c.query(
        await readFile(
          new URL("../migrations/001.sql", import.meta.url),
          "utf8",
        ),
      );
      await c.query("INSERT INTO schema_versions VALUES(1)");
    }
  });
}
export async function member(c, g, u, write = false) {
  const row = await one(
    c,
    "SELECT g.*,m.role FROM groups g JOIN group_members m ON m.group_id=g.id WHERE g.id=$1 AND m.user_id=$2" +
      (write ? " FOR UPDATE OF g" : ""),
    [g, u],
  );
  check(row, "Group unavailable", 404);
  return row;
}
export const roster = (c, g) =>
  rows(
    c,
    "SELECT u.id,u.name,u.email,m.role,m.alias FROM users u JOIN group_members m ON m.user_id=u.id WHERE m.group_id=$1 ORDER BY u.name,u.id",
    [g],
  );
export async function event(c, g, topic, payload) {
  await c.query("UPDATE groups SET revision=revision+1 WHERE id=$1", [g]);
  await c.query("INSERT INTO outbox(group_id,topic,payload) VALUES($1,$2,$3)", [
    g,
    topic,
    payload,
  ]);
}
export const audit = (c, g, u, id, action, reason) =>
  c.query(
    "INSERT INTO audit(group_id,actor,entity,action,reason) VALUES($1,$2,$3,$4,$5)",
    [g, u, id, action, reason],
  );
