import { Queue, Worker } from "bullmq";
import Redis from "ioredis";
import { pool, one, rows, tx, roster, event } from "./db.mjs";
import { populate, dashboard, draftRow } from "./ledger.mjs";
import { readObject } from "./storage.mjs";
import { extract, coach, validateProviderConfig } from "../providers/index.mjs";
validateProviderConfig();
const connection = new Redis(process.env.REDIS_URL, {
  maxRetriesPerRequest: null,
});
const names = ["receipt-extraction", "duplicate-check", "burn-rate-analytics"];
const queues = Object.fromEntries(
  names.map((n) => [
    n,
    new Queue(n, {
      connection,
      defaultJobOptions: {
        attempts: 4,
        backoff: { type: "exponential", delay: 800, jitter: 0.4 },
        removeOnComplete: 500,
        removeOnFail: false,
      },
    }),
  ]),
);
let stopping = false;
async function pump() {
  try {
    await tx(async (c) => {
      const messages = await rows(
        c,
        "SELECT * FROM outbox WHERE NOT published ORDER BY created_at LIMIT 40 FOR UPDATE SKIP LOCKED",
      );
      for (const m of messages) {
        const name =
          m.topic === "receipt.extract"
            ? names[0]
            : m.topic === "receipt.classify"
              ? names[1]
              : names[2];
        await queues[name].add(
          m.topic,
          {
            id: m.id,
            g: m.group_id,
            ...m.payload,
            entity: m.payload.id,
            eventId: m.id,
          },
          { jobId: m.id },
        );
        await connection.publish(
          "splitwisely:changes",
          JSON.stringify({
            group: m.group_id,
            id: m.payload.id,
            topic: m.topic,
          }),
        );
        await c.query("UPDATE outbox SET published=true WHERE id=$1", [m.id]);
      }
    });
  } catch (e) {
    console.error("Outbox dispatch failed", e.code ?? e.name);
  } finally {
    if (!stopping) setTimeout(pump, 350);
  }
}
async function processJob(name, { data }) {
  await tx(async (c) => {
    const g = await one(c, "SELECT * FROM groups WHERE id=$1 FOR UPDATE", [
      data.g,
    ]);
    if (
      !g ||
      (await one(c, "SELECT 1 FROM processed_events WHERE event_key=$1", [
        data.eventId,
      ]))
    )
      return;
    if (name === names[0]) {
      const p = await one(c, "SELECT * FROM ingestion_events WHERE draft=$1", [
          data.entity,
        ]),
        d = await draftRow(c, g.id, data.entity);
      if (d.status === "PROCESSING") {
        const body = await extract(
          await readObject(p.object_key),
          p.mime,
          p.channel,
          d.submitter,
          await roster(c, g.id),
          new Date(),
        );
        await c.query("UPDATE pending_expenses SET body=$1 WHERE id=$2", [
          body,
          d.id,
        ]);
        await event(c, g.id, "receipt.classify", { id: d.id });
      }
    } else if (name === names[1]) {
      const d = await draftRow(c, g.id, data.entity);
      if (d.status === "PROCESSING") await populate(c, d, d.body);
    } else {
      const snap = await one(
        c,
        "SELECT * FROM analytics_snapshots WHERE group_id=$1",
        [g.id],
      );
      if (!snap || BigInt(snap.revision) < BigInt(g.revision)) {
        const { analytics: a } = await dashboard(c, g);
        a.nudges = [];
        for (const alert of a.alerts) {
          const old = snap?.data?.alerts?.indexOf(alert) ?? -1;
          const unchanged =
            old >= 0 &&
            snap.data.forecast === a.forecast &&
            snap.data.spend === a.spend;
          a.nudges.push(
            unchanged
              ? snap.data.nudges?.[old] || alert
              : await coach(alert, { ...a, budget: g.budget.budget }).catch(
                  () => alert,
                ),
          );
        }
        await c.query(
          "INSERT INTO analytics_snapshots(group_id,revision,data) VALUES($1,$2,$3) ON CONFLICT(group_id) DO UPDATE SET revision=excluded.revision,data=excluded.data,at=now() WHERE analytics_snapshots.revision<excluded.revision",
          [g.id, g.revision, a],
        );
        await connection.set(
          "analytics:" + g.id + ":" + g.revision,
          JSON.stringify(a),
          "EX",
          90,
        );
      }
    }
    await c.query("INSERT INTO processed_events(event_key) VALUES($1)", [
      data.eventId,
    ]);
  });
}
const workers = names.map((n) => {
  const w = new Worker(n, (j) => processJob(n, j), {
    connection,
    concurrency: 3,
  });
  w.on("failed", async (job, e) => {
    if (!job || job.attemptsMade < job.opts.attempts || n === names[2]) return;
    try {
      await tx(async (c) => {
        await one(c, "SELECT id FROM groups WHERE id=$1 FOR UPDATE", [
          job.data.g,
        ]);
        const r = await c.query(
          "UPDATE pending_expenses SET status='FAILED',failure=$1,version=version+1 WHERE id=$2 AND status='PROCESSING'",
          [String(e.message).slice(0, 250), job.data.entity],
        );
        if (r.rowCount)
          await event(c, job.data.g, "draft.failed", { id: job.data.entity });
      });
    } catch {
      console.error("Failed to mark receipt for review");
    }
  });
  return w;
});
await pump();
console.log("Receipt, duplicate and analytics workers ready");
async function stop() {
  stopping = true;
  await Promise.all(workers.map((w) => w.close()));
  await Promise.all(Object.values(queues).map((q) => q.close()));
  await connection.quit();
  await pool.end();
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
