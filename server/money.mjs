import { draftSchema } from "../providers/schemas.mjs";
export { draftSchema };
export function check(condition, message, status = 422) {
  if (!condition)
    throw Object.assign(new Error(message), { statusCode: status });
}
export const sum = (values) => values.reduce((a, b) => a + b, 0n);
const unique = (values) => new Set(values).size === values.length;
export const serial = (value) =>
  JSON.parse(
    JSON.stringify(value, (_, v) => (typeof v === "bigint" ? String(v) : v)),
  );
export function distribute(amount, weights) {
  const sign = amount < 0n ? -1n : 1n,
    abs = amount * sign;
  const entries = Object.entries(weights),
    denominator = sum(entries.map(([, w]) => w));
  check(denominator > 0n || abs === 0n, "No eligible participants");
  const parts = entries.map(([user, w]) => ({
    user,
    base: denominator ? (abs * w) / denominator : 0n,
    rem: denominator ? (abs * w) % denominator : 0n,
  }));
  parts.sort((a, b) =>
    a.rem === b.rem ? (a.user < b.user ? -1 : 1) : a.rem > b.rem ? -1 : 1,
  );
  const residual = Number(abs - sum(parts.map((p) => p.base)));
  return Object.fromEntries(
    parts.map((p, i) => [p.user, sign * (p.base + BigInt(i < residual))]),
  );
}
export function calculate(input, members, claims = {}, strict = true) {
  const d = draftSchema.parse(input),
    r = d.rule,
    ordered = [...members].sort(),
    base = Object.fromEntries(ordered.map((u) => [u, 0n]));
  const participants = [...r.fixed.map((f) => f.user), ...r.rest];
  check(
    ordered.includes(d.payer) && participants.every((u) => ordered.includes(u)),
    "Unknown group member",
  );
  check(
    unique(participants) && unique(r.items.map((i) => i.id)),
    "Duplicate participant or item",
  );
  const amount = BigInt(r.subtotal),
    bps = BigInt(r.taxBps);
  check(amount > 0n, "Enter a positive bill");
  const subtotal = r.inclusive
    ? (amount * 10000n + (10000n + bps) / 2n) / (10000n + bps)
    : amount;
  const tax = r.inclusive
    ? amount - subtotal
    : (subtotal * bps + 5000n) / 10000n;
  const equal = (ids) => Object.fromEntries(ids.map((u) => [u, 1n]));
  const add = (parts) => {
    for (const [u, p] of Object.entries(parts)) base[u] += p;
  };
  if (r.items.length) {
    check(!r.fixed.length, "Item claims cannot have fixed allocations");
    let itemsTotal = 0n;
    for (const item of r.items) {
      const cost = BigInt(item.quantity) * BigInt(item.unit);
      itemsTotal += cost;
      const ids = claims[item.id] ?? [];
      check(
        unique(ids) && ids.every((u) => ordered.includes(u)),
        "Invalid claim",
      );
      if (strict) check(ids.length, "Claim every item before confirming");
      add(distribute(cost, equal(ids.length ? ids : ordered)));
    }

    check(itemsTotal === subtotal, "Line items differ from subtotal");
  } else {
    const fixed = sum(r.fixed.map((f) => BigInt(f.amount)));
    check(fixed <= subtotal, "Fixed allocations exceed the subtotal");
    for (const f of r.fixed) base[f.user] = BigInt(f.amount);
    add(distribute(subtotal - fixed, equal(r.rest)));
  }
  const extras = sum(r.adjustments.map((a) => BigInt(a.amount)));
  const taxes = distribute(tax, base),
    adjustments = distribute(extras, base);
  const total = subtotal + tax + extras;
  check(
    total > 0n && total <= 9223372036854775807n,
    "Bill is outside the supported range",
  );
  if (strict && d.declared != null)
    check(
      BigInt(d.declared) === total,
      "Declared total differs from the calculated total",
    );
  const shares = ordered.map((user) => ({
    user,
    base: base[user],
    tax: taxes[user],
    adjustment: adjustments[user],
    owed: base[user] + taxes[user] + adjustments[user],
  }));
  check(
    shares.every((s) => s.owed >= 0n) &&
      sum(shares.map((s) => s.owed)) === total,
    "Invalid final allocation",
  );
  return serial({ total, subtotal, tax, adjustments: extras, shares });
}
export const normalizeRef = (ref) =>
  (ref ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "") || null;
