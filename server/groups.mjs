import { randomUUID } from "node:crypto";
import { z } from "zod";
import { member, rows, one, event, audit } from "./db.mjs";
import {
  active,
  draftRow,
  details,
  populate,
  balance,
  revision,
  ids,
} from "./ledger.mjs";
import { check } from "./money.mjs";
import { email } from "./auth.mjs";
const paise = z.string().regex(/^(0|[1-9]\d{0,16})$/);
const budgets = z.object({
  budget: paise,
  start: z.iso.date(),
  end: z.iso.date(),
  timezone: z.string().max(100),
  caps: z.partialRecord(
    z.enum(["Food", "Transport", "Activities", "Shopping", "Stay", "Other"]),
    paise,
  ),
});
export function budgetOf(input) {
  const b = budgets.parse(input);
  check(b.end >= b.start, "End date must follow start date");
  try {
    new Intl.DateTimeFormat("en", { timeZone: b.timezone });
  } catch {
    check(false, "Unknown timezone");
  }
  return b;
}
export const admin = (group) =>
  check(
    ["owner", "admin"].includes(group.role),
    "Administrator access required",
    403,
  );
export async function newGroup(c, u, b) {
  const name = z.string().trim().min(1).max(100).parse(b.name),
    budget = budgetOf({
      start: b.start,
      end: b.end,
      budget: "0",
      timezone: "Asia/Kolkata",
      caps: {},
    });
  const group = await one(
    c,
    "INSERT INTO groups(name,slug,budget) VALUES($1,$2,$3) RETURNING id",
    [
      name,
      (name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .slice(0, 40) || "trip") +
        "-" +
        randomUUID().slice(0, 8),
      budget,
    ],
  );
  await c.query("INSERT INTO group_members VALUES($1,$2,'owner',NULL)", [
    group.id,
    u,
  ]);
  return group;
}
export async function friend(c, u, b) {
  const v = await one(c, "SELECT id,name FROM users WHERE email=$1", [
    email(b.email),
  ]);
  check(v && v.id !== u, "Choose another registered account");
  const [a, d] = [u, v.id].sort();
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
    a + d,
  ]);
  const old = await one(
    c,
    "SELECT group_id id FROM friends WHERE user_id=$1 AND friend_id=$2",
    [a, d],
  );
  if (old) return old;
  const date = new Date().toISOString().slice(0, 10),
    me = await one(c, "SELECT name FROM users WHERE id=$1", [u]);
  const g = await newGroup(c, u, {
    name: [me.name, v.name].join(" & "),
    start: date,
    end: date,
  });
  await c.query("INSERT INTO group_members VALUES($1,$2,'member',NULL)", [
    g.id,
    v.id,
  ]);
  await c.query("INSERT INTO friends VALUES($1,$2,$3)", [a, d, g.id]);
  return g;
}
export async function resolve(c, g, u, id, b) {
  const d = await draftRow(c, g, id);
  revision(d, b.version);
  check(
    d.status === "DUPLICATE_WARNING" && d.matched,
    "No active duplicate",
    409,
  );
  const original = await draftRow(c, g, d.matched);
  check(
    original.status !== "MERGED",
    "Original changed. Recheck the draft.",
    409,
  );
  if (b.action === "merge") {
    await c.query("UPDATE ingestion_events SET draft=$1 WHERE draft=$2", [
      d.matched,
      id,
    ]);
    await c.query(
      "UPDATE pending_expenses SET status='MERGED',version=version+1 WHERE id=$1",
      [id],
    );
  } else {
    check(
      b.action === "keep" && d.match_kind === "soft" && b.reason?.trim(),
      "Keep both requires a soft match and reason",
    );
    await c.query(
      "UPDATE pending_expenses SET status=$1,matched=NULL,match_kind=NULL,version=version+1 WHERE id=$2",
      [d.body.rule.items.length ? "CLAIMING" : "READY", id],
    );
  }
  await audit(c, g, u, id, b.action, b.reason || "Matched proof");
  await event(c, g, "draft.changed", { id });
  return details(c, g, id);
}
export async function move(c, g, u, id, b) {
  const d = await draftRow(c, g, id);
  revision(d, b.version);
  check(active.includes(d.status) && g !== b.group, "Draft cannot move");
  check(d.submitter === u, "Only the submitter can move this draft", 403);
  await member(c, b.group, u, true);
  check(
    !(await one(
      c,
      "SELECT id FROM pending_expenses WHERE matched=$1 AND status=$2",
      [id, "DUPLICATE_WARNING"],
    )),
    "Resolve linked duplicates before moving",
    409,
  );
  await c.query("DELETE FROM item_claims WHERE draft=$1", [id]);
  const people = await ids(c, b.group);
  const body = {
    ...d.body,
    payer: people.includes(d.body.payer) ? d.body.payer : u,
    rule: { ...d.body.rule, rest: people, fixed: [] },
  };
  await c.query("UPDATE pending_expenses SET group_id=$1 WHERE id=$2", [
    b.group,
    id,
  ]);
  await c.query("UPDATE ingestion_events SET group_id=$1 WHERE draft=$2", [
    b.group,
    id,
  ]);
  await event(c, g, "draft.changed", { id });
  await audit(c, b.group, u, id, "move", "Moved from " + g);
  return populate(c, { ...d, group_id: b.group }, body);
}
export async function settle(c, group, u, b) {
  const g = group.id,
    key = z.string().min(1).max(150).parse(b.key),
    old = await one(
      c,
      "SELECT id FROM settlements WHERE group_id=$1 AND key=$2",
      [g, key],
    );
  if (old) return old;
  const amount = BigInt(paise.parse(b.amount));
  check(
    amount > 0n && b.from !== b.to,
    "Choose a positive amount and different members",
  );
  check(
    b.from === u || b.to === u || group.role !== "member",
    "Only a participant or admin can record this payment",
    403,
  );
  const nets = await rows(
    c,
    "SELECT user_id,net FROM group_balances WHERE group_id=$1 AND user_id IN ($2,$3)",
    [g, b.from, b.to],
  );
  const get = (id) => BigInt(nets.find((n) => n.user_id === id)?.net ?? 0);
  check(
    amount <= -get(b.from) && amount <= get(b.to),
    "Amount exceeds outstanding balance",
  );
  const row = await one(
    c,
    'INSERT INTO settlements(group_id,"from","to",amount,key) VALUES($1,$2,$3,$4,$5) RETURNING id',
    [g, b.from, b.to, String(amount), key],
  );
  await balance(c, g, b.from, amount);
  await balance(c, g, b.to, -amount);
  await event(c, g, "settlement.recorded", row);
  return row;
}
export async function reverse(c, group, u, id, b) {
  const g = group.id,
    e = await one(c, "SELECT * FROM expenses WHERE group_id=$1 AND id=$2", [
      g,
      id,
    ]);
  check(e, "Expense unavailable", 404);
  check(
    u === e.payer || group.role !== "member",
    "Payer or admin required",
    403,
  );
  const reason = z.string().trim().min(1).max(500).parse(b.reason);
  if (!e.reversed) {
    for (const s of await rows(
      c,
      "SELECT user_id,owed FROM expense_splits WHERE expense_id=$1",
      [id],
    ))
      await balance(c, g, s.user_id, s.owed);
    await balance(c, g, e.payer, -BigInt(e.total_paise));
    await c.query("UPDATE expenses SET reversed=true WHERE id=$1", [id]);
    await audit(c, g, u, id, "reverse", reason);
    await event(c, g, "expense.reversed", { id });
  }
  return { id };
}
