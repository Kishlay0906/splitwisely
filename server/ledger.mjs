import { one, rows, roster, event, audit } from "./db.mjs";
import { calculate, check, draftSchema, normalizeRef } from "./money.mjs";
import { analytics } from "./analytics.mjs";
import { embed } from "../providers/index.mjs";
export const active = ["READY", "CLAIMING", "DUPLICATE_WARNING"];
export const ids = async (c, g) => (await roster(c, g)).map((m) => m.id);
export async function draftRow(c, g, id) {
  const d = await one(
    c,
    "SELECT * FROM pending_expenses WHERE group_id=$1 AND id=$2",
    [g, id],
  );
  check(d, "Draft unavailable", 404);
  return d;
}
export async function details(c, g, id, viewer) {
  const d = await draftRow(c, g, id);
  const claims = {};
  for (const r of await rows(
    c,
    "SELECT item_id,user_id FROM item_claims WHERE draft=$1 ORDER BY user_id",
    [id],
  ))
    (claims[r.item_id] ??= []).push(r.user_id);
  const proofs = (x) =>
    rows(
      c,
      "SELECT id,channel FROM ingestion_events WHERE draft=$1 ORDER BY created_at",
      [x],
    );
  const candidate = d.matched
    ? await one(
        c,
        "SELECT id,body FROM pending_expenses WHERE id=$1 AND group_id=$2",
        [d.matched, g],
      )
    : null;
  let preview = null;
  if (
    d.body &&
    d.status === "CLAIMING" &&
    d.body.rule.items.every((i) => claims[i.id]?.length)
  ) {
    try {
      preview = calculate(d.body, await ids(c, g), claims);
    } catch {}
  }
  let suggestion = null;
  if (viewer && d.body && !["COMMITTED", "MERGED"].includes(d.status)) {
    suggestion = await one(
      c,
      `SELECT gr.id,gr.name FROM groups gr JOIN group_members gm ON gm.group_id=gr.id
    WHERE gm.user_id=$1 AND EXISTS(SELECT 1 FROM group_members viewer WHERE viewer.group_id=gr.id AND viewer.user_id=$4)
    ORDER BY ((($2::timestamptz AT TIME ZONE (gr.budget->>'timezone'))::date BETWEEN (gr.budget->>'start')::date AND (gr.budget->>'end')::date)) DESC,
    (SELECT count(*) FROM expenses e WHERE e.group_id=gr.id AND NOT e.reversed AND lower(e.merchant)=lower($3)) DESC,(gr.id=$5) DESC,gr.id LIMIT 1`,
      [d.submitter, d.body.occurred, d.body.merchant, viewer ?? d.submitter, g],
    );
  }
  return {
    suggestion: suggestion?.id === g ? null : suggestion,
    preview,
    error: d.failure,
    id,
    status: d.status,
    version: d.version,
    source: d.source,
    body: d.body,
    claims,
    proofs: await proofs(id),
    match_kind: d.match_kind,
    match: candidate
      ? { ...candidate, proofs: await proofs(candidate.id) }
      : null,
    failure: d.failure,
  };
}
export async function classify(c, g, id, body, total, vector) {
  const exact = normalizeRef(body.reference),
    eligible =
      " AND status IN ('READY','CLAIMING','COMMITTED','DUPLICATE_WARNING') AND body IS NOT NULL";
  if (exact) {
    const hit = await one(
      c,
      "SELECT id FROM pending_expenses WHERE group_id=$1 AND id<>$2 AND regexp_replace(upper(body->>'reference'),'[^A-Z0-9]','','g')=$3" +
        eligible +
        " ORDER BY (status='COMMITTED') DESC,created_at,id LIMIT 1",
      [g, id, exact],
    );
    if (hit) return { matched: hit.id, kind: "exact" };
  }
  const hit = await one(
    c,
    `WITH candidates AS (SELECT id,embedding,abs(total_paise-$3::bigint) distance,abs(extract(epoch from ((body->>'occurred')::timestamptz-$4::timestamptz))) elapsed FROM pending_expenses WHERE group_id=$1 AND id<>$2 ${eligible} AND abs(total_paise::numeric-$3::numeric)*100 <= $3::numeric*2 AND (body->>'occurred')::timestamptz BETWEEN $4::timestamptz-interval '24 hours' AND $4::timestamptz+interval '24 hours' ORDER BY distance,elapsed,id LIMIT 3) SELECT id FROM candidates WHERE 1-(embedding <=> $5::vector)>0.80 ORDER BY embedding <=> $5::vector,distance,elapsed,id LIMIT 1`,
    [g, id, total, body.occurred, JSON.stringify(vector)],
  );
  return hit
    ? { matched: hit.id, kind: "soft" }
    : { matched: null, kind: null };
}
export async function populate(c, row, input) {
  const d = draftSchema.parse(input),
    members = await ids(c, row.group_id);
  let quoted;
  try {
    quoted = calculate(d, members, {}, false).total;
  } catch (e) {
    if (
      row.status !== "PROCESSING" ||
      row.source === "nl_voice" ||
      e.message !== "Line items differ from subtotal" ||
      !d.declared
    )
      throw e;
    quoted = d.declared;
  }
  const vector = await embed(d);
  const { matched, kind } = await classify(
    c,
    row.group_id,
    row.id,
    d,
    d.declared ?? quoted,
    vector,
  );
  const status = matched
    ? "DUPLICATE_WARNING"
    : d.rule.items.length
      ? "CLAIMING"
      : "READY";
  await c.query(
    "UPDATE pending_expenses SET body=$1,total_paise=$2,embedding=$3,status=$4,matched=$5,match_kind=$6,version=version+1,failure=NULL WHERE id=$7",
    [
      d,
      d.declared ?? quoted,
      JSON.stringify(vector),
      status,
      matched,
      kind,
      row.id,
    ],
  );
  const keep = d.rule.items.map((i) => i.id);
  await c.query(
    "DELETE FROM pending_expense_items WHERE draft=$1 AND NOT (item_id = ANY($2::text[]))",
    [row.id, keep],
  );
  for (const i of d.rule.items) {
    await c.query(
      "DELETE FROM pending_expense_items WHERE draft=$1 AND item_id=$2 AND (name,quantity,unit_price) IS DISTINCT FROM ($3::text,$4::int,$5::bigint)",
      [row.id, i.id, i.name, i.quantity, i.unit],
    );
    await c.query(
      "INSERT INTO pending_expense_items VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
      [row.id, i.id, i.name, i.quantity, i.unit],
    );
  }
  await event(c, row.group_id, "draft.changed", { id: row.id });
  return details(c, row.group_id, row.id);
}
export async function createDraft(c, g, u, input, key, source = "nl_voice") {
  check(
    typeof key === "string" && key.length > 0 && key.length <= 200,
    "Submission key required",
  );
  const prior = await one(
    c,
    "SELECT id FROM pending_expenses WHERE group_id=$1 AND source=$2 AND idempotency_key=$3",
    [g, source, key],
  );
  if (prior) return details(c, g, prior.id);
  const row = await one(
    c,
    "INSERT INTO pending_expenses(group_id,submitter,source,idempotency_key,status) VALUES($1,$2,$3,$4,'PROCESSING') RETURNING *",
    [g, u, source, key],
  );
  return populate(c, row, input);
}
export function revision(row, v) {
  check(row.version === v, "Draft changed. Refresh and try again.", 409);
}
export const balance = (c, g, u, n) =>
  c.query(
    "INSERT INTO group_balances(group_id,user_id,net) VALUES($1,$2,$3) ON CONFLICT(group_id,user_id) DO UPDATE SET net=group_balances.net+EXCLUDED.net",
    [g, u, String(n)],
  );
export async function confirm(c, g, u, id, v) {
  const row = await draftRow(c, g, id);
  if (row.status === "COMMITTED")
    return one(c, "SELECT id,total_paise FROM expenses WHERE source_draft=$1", [
      id,
    ]);
  revision(row, v);
  check(
    ["READY", "CLAIMING"].includes(row.status),
    "Resolve the draft before confirming",
    409,
  );
  if (row.body.rule.items.length)
    check(
      u === row.body.payer,
      "Only the payer can finalize this receipt",
      403,
    );
  const { claims } = await details(c, g, id),
    d = row.body,
    calc = calculate(d, await ids(c, g), claims),
    snap = { ...d.rule, claims, tie: "ascending member ID" };
  const expense = await one(
    c,
    "INSERT INTO expenses(group_id,payer,merchant,category,occurred_at,total_paise,tax_and_tip_paise,payment_ref_id,embedding,source_draft,rule_snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,total_paise",
    [
      g,
      d.payer,
      d.merchant,
      d.category,
      d.occurred,
      calc.total,
      BigInt(calc.tax) + BigInt(calc.adjustments),
      normalizeRef(d.reference),
      row.embedding,
      id,
      snap,
    ],
  );
  for (const s of calc.shares) {
    await c.query("INSERT INTO expense_splits VALUES($1,$2,$3,$4,$5,$6)", [
      expense.id,
      s.user,
      s.base,
      s.tax,
      s.owed,
      snap,
    ]);
    await balance(c, g, s.user, -BigInt(s.owed));
  }
  await balance(c, g, d.payer, calc.total);
  await c.query(
    "UPDATE pending_expenses SET status='COMMITTED',version=version+1 WHERE id=$1",
    [id],
  );
  await event(c, g, "expense.committed", { id: expense.id });
  return expense;
}
export async function claim(c, g, u, b) {
  const row = await draftRow(c, g, b.draft),
    key = ["claim", g, b.draft, u, b.mutation].join("/");
  check(
    typeof b.mutation === "string" &&
      b.mutation.length > 0 &&
      typeof b.desired === "boolean",
    "Invalid claim packet",
  );
  if (await one(c, "SELECT 1 FROM processed_events WHERE event_key=$1", [key]))
    return details(c, g, b.draft);
  revision(row, b.version);
  check(
    row.status === "CLAIMING" &&
      row.body.rule.items.some((i) => i.id === b.item),
    "Item unavailable",
    409,
  );
  if (b.desired)
    await c.query(
      "INSERT INTO item_claims VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
      [b.draft, b.item, u],
    );
  else
    await c.query(
      "DELETE FROM item_claims WHERE draft=$1 AND item_id=$2 AND user_id=$3",
      [b.draft, b.item, u],
    );
  await c.query("INSERT INTO processed_events VALUES($1,now())", [key]);
  await c.query("UPDATE pending_expenses SET version=version+1 WHERE id=$1", [
    b.draft,
  ]);
  await event(c, g, "claim.changed", { id: b.draft });
  return details(c, g, b.draft);
}
export async function dashboard(c, group) {
  const g = group.id,
    members = await roster(c, g);
  const expenses = await rows(
    c,
    `SELECT e.id,e.source_draft,e.merchant,e.category,e.payer,e.occurred_at,e.total_paise,e.reversed,COALESCE((SELECT jsonb_agg(jsonb_build_object('user',s.user_id,'base',s.base::text,'tax',s.tax::text,'owed',s.owed::text)) FROM expense_splits s WHERE s.expense_id=e.id),'[]'::jsonb) shares FROM expenses e WHERE group_id=$1 ORDER BY occurred_at DESC,id`,
    [g],
  );
  const balances = Object.fromEntries(members.map((m) => [m.id, "0"]));
  for (const r of await rows(
    c,
    "SELECT user_id,net FROM group_balances WHERE group_id=$1",
    [g],
  ))
    balances[r.user_id] = r.net;
  const inbox = await rows(
    c,
    "SELECT id,body->>'merchant' merchant,status,source,total_paise,version,match_kind FROM pending_expenses WHERE group_id=$1 AND status NOT IN ('COMMITTED','MERGED') ORDER BY created_at DESC,id",
    [g],
  );
  const a = analytics(group.budget, balances, expenses, new Date());
  return {
    group: { id: g, name: group.name, slug: group.slug, ...group.budget },
    members,
    expenses: expenses.map((e) => ({
      ...e,
      occurred: e.occurred_at,
      splits: e.shares,
    })),
    balances,
    budget: group.budget,
    analytics: a,
    transfers: a.transfers,
    inbox,
    settlements: await rows(
      c,
      "SELECT * FROM settlements WHERE group_id=$1 ORDER BY created_at DESC",
      [g],
    ),
  };
}
