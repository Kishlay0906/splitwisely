import { serial, sum, check } from "./money.mjs";
export const dateAt = (date, timezone) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(date));
const day = (d) => Date.parse(d + "T00:00:00Z") / 86400000;
export function analytics(budget, balances, expenses, now) {
  const { start, end, timezone } = budget,
    asOf = dateAt(now, timezone),
    days = day(end) - day(start) + 1;
  check(days > 0, "Invalid trip dates");
  const elapsed = Math.min(days, Math.max(0, day(asOf) - day(start) + 1));
  const history = expenses
    .filter((e) => !e.reversed)
    .map((e) => ({
      date: dateAt(e.occurred_at, timezone),
      category: e.category,
      total: e.total_paise,
    }))
    .filter((e) => e.date >= start && e.date <= end && e.date <= asOf)
    .sort((a, b) => a.date.localeCompare(b.date));
  const byCategory = {};
  for (const e of history)
    byCategory[e.category] = (byCategory[e.category] ?? 0n) + BigInt(e.total);
  const spend = sum(Object.values(byCategory)),
    limit = BigInt(budget.budget),
    alerts = [];
  const project = spend * BigInt(days),
    duration = BigInt(elapsed || 1);
  if (limit > 0n && project * 100n > 115n * limit * duration)
    alerts.push("Forecast exceeds 115% of the trip budget.");
  if (limit > 0n && 2 * elapsed < days && (byCategory.Food ?? 0n) * 2n > limit)
    alerts.push("Food spending passed half the trip budget before midpoint.");
  for (const [category, cap] of Object.entries(budget.caps ?? {}))
    if ((byCategory[category] ?? 0n) > BigInt(cap))
      alerts.push(category + " spending exceeds its category cap.");
  const nets = Object.entries(balances)
    .map(([id, v]) => ({ id, net: BigInt(v) }))
    .sort((a, b) =>
      a.net === b.net ? a.id.localeCompare(b.id) : a.net < b.net ? -1 : 1,
    );
  const debts = nets
      .filter((n) => n.net < 0n)
      .map((n) => ({ ...n, left: -n.net })),
    credits = nets
      .filter((n) => n.net > 0n)
      .reverse()
      .map((n) => ({ ...n, left: n.net })),
    transfers = [];
  let i = 0,
    j = 0;
  while (i < debts.length && j < credits.length) {
    const a = debts[i],
      b = credits[j],
      amount = a.left < b.left ? a.left : b.left;
    transfers.push({ from: a.id, to: b.id, amount });
    a.left -= amount;
    b.left -= amount;
    if (!a.left) i++;
    if (!b.left) j++;
  }
  return serial({
    spend,
    remaining: limit - spend,
    forecast: project / duration,
    burn: spend / duration,
    planned: (limit * BigInt(elapsed)) / BigInt(days),
    asOf,
    days,
    elapsed,
    next: debts.length ? nets[0] : null,
    transfers,
    alerts,
    byCategory,
    history,
  });
}
