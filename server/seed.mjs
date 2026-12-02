import { one, tx, pool } from "./db.mjs";
import { createDraft, confirm } from "./ledger.mjs";
import { ensureBucket } from "./storage.mjs";
import { dateAt } from "./analytics.mjs";
import { randomUUID } from "node:crypto";
export const demoSlug = "goa-getaway-demo";
export async function seed() {
  if (process.env.APP_MODE !== "DEMO_MODE") return;
  await tx(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(21450393)");
    if (await one(c, "SELECT id FROM groups WHERE slug=$1", [demoSlug])) return;
    const now = Date.now(),
      iso = (n) => new Date(now + n * 86400000).toISOString(),
      timezone = "Asia/Kolkata";
    const budget = {
      start: dateAt(iso(-2), timezone),
      end: dateAt(iso(3), timezone),
      budget: "4800000",
      timezone,
      caps: { Food: "1000000" },
    };
    const g = (
        await one(
          c,
          "INSERT INTO groups(name,slug,budget) VALUES($1,$2,$3) RETURNING id",
          ["Goa getaway", demoSlug, budget],
        )
      ).id,
      people = [];
    for (const name of ["Rohan", "Priya", "Kabir", "Ananya"]) {
      const u = await one(
        c,
        "INSERT INTO users(name,email) VALUES($1,$2) ON CONFLICT(email) DO UPDATE SET name=excluded.name RETURNING id",
        [name, name.toLowerCase() + "@demo.splitwisely.invalid"],
      );
      await c.query("INSERT INTO group_members VALUES($1,$2,$3,$4)", [
        g,
        u.id,
        people.length ? "member" : "owner",
        name,
      ]);
      people.push(u.id);
    }
    function bill(merchant, category, payer, subtotal, days, reference = null) {
      return {
        merchant,
        category,
        payer: people[payer],
        occurred: iso(days),
        reference,
        declared: null,
        rule: {
          subtotal: String(subtotal),
          taxBps: 0,
          inclusive: false,
          fixed: [],
          rest: people,
          items: [],
          adjustments: [],
        },
      };
    }
    const records = [
      ["Casa Anjuna", "Stay", 0, 1200000, -2],
      ["Airport transfer", "Transport", 1, 220000, -2],
      ["Goa Beach Shack", "Food", 2, 150000, -1, "UPI-GOA-0001"],
      ["Kayak rentals", "Activities", 1, 210000, -1],
      ["Mapusa market", "Shopping", 3, 92000, 0],
      ["Breakfast at Artjuna", "Food", 0, 122000, 0],
    ];
    for (const args of records) {
      const b = bill(...args),
        d = await createDraft(c, g, b.payer, b, randomUUID(), "fixture");
      await confirm(c, g, b.payer, d.id, d.version);
    }
    const dinner = bill("Anjuna dinner", "Food", 0, 90000, 0);
    dinner.rule.taxBps = 500;
    dinner.declared = "94500";
    dinner.rule.items = [
      { id: "paneer", name: "Paneer tikka", quantity: 1, unit: "45000" },
      { id: "lime", name: "Fresh lime soda", quantity: 3, unit: "15000" },
    ];
    for (const b of [
      bill("Uber ride", "Transport", 1, 84000, 0),
      dinner,
      bill("Baga Bay Foods Pvt Ltd", "Food", 2, 150000, -1),
      bill("Goa Beach Shack UPI", "Food", 2, 150000, -1, "upi goa 0001"),
    ])
      await createDraft(c, g, b.payer, b, randomUUID(), "fixture");
  });
}
