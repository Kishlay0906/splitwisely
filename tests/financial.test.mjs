import test from "node:test";
import assert from "node:assert/strict";
import { calculate, distribute } from "../server/money.mjs";
import { analytics } from "../server/analytics.mjs";
const users = ["a", "b", "c", "d"];
function sample() {
  return {
    merchant: "Dinner",
    payer: "a",
    reference: null,
    declared: null,
    category: "Food",
    occurred: "2025-06-01T10:00:00Z",
    rule: {
      subtotal: "320000",
      taxBps: 500,
      inclusive: false,
      rest: ["a", "b", "c"],
      fixed: [{ user: "d", amount: "40000", note: "Mocktail" }],
      items: [],
      adjustments: [],
    },
  };
}
test("golden bill and inclusive tax", () => {
  const d = sample(),
    s = calculate(d, users);
  assert.deepEqual(
    s.shares.map((x) => x.base),
    ["93334", "93333", "93333", "40000"],
  );
  assert.equal(s.shares[3].owed, "42000");
  assert.equal(s.tax, "16000");
  assert.equal(s.total, "336000");
  d.rule.inclusive = true;
  d.rule.subtotal = s.total;
  assert.deepEqual(calculate(d, users), s);
});
test("signed adjustments, shared quantities and unclaimed lines", () => {
  const d = sample();
  Object.assign(d.rule, {
    subtotal: "90000",
    fixed: [],
    rest: [],
    items: [{ id: "dish", name: "Paneer", unit: "45000", quantity: 2 }],
    adjustments: [{ label: "Discount", amount: "-2000" }],
  });
  assert.throws(() => calculate(d, users));
  const s = calculate(d, users, { dish: ["d", "b", "c"] });
  assert.deepEqual(
    s.shares.map((x) => x.base),
    ["0", "30000", "30000", "30000"],
  );
  assert.equal(s.total, "92500");
});
test("deterministic allocation conserves odd, signed and huge inputs", () => {
  for (let i = 1n; i <= 120n; i++) {
    const weight = { c: i, b: 7n, a: i + 1n };
    for (const n of [i, -i, 2n ** 61n + i]) {
      const result = distribute(n, weight);
      assert.equal(
        Object.values(result).reduce((s, v) => s + v, 0n),
        n,
      );
      assert.deepEqual(result, distribute(n, { a: i + 1n, c: i, b: 7n }));
    }
  }
});
test("rejects foreign users, duplicate users, excessive fixed shares and inconsistent declared values", () => {
  for (const edit of [
    (d) => d.rule.rest.push("a"),
    (d) => d.rule.rest.push("outsider"),
    (d) => (d.rule.fixed[0].amount = "330000"),
    (d) => (d.declared = "1"),
  ]) {
    const d = sample();
    edit(d);
    assert.throws(() => calculate(d, users));
  }
});
test("strict budget threshold, trip boundaries, and zero-sum transfers", () => {
  const budget = {
      budget: "10000",
      start: "2025-06-01",
      end: "2025-06-10",
      timezone: "Asia/Kolkata",
      caps: {},
    },
    e = {
      occurred_at: "2025-06-01T00:00:00Z",
      category: "Transport",
      total_paise: "1150",
    },
    run = (at) =>
      analytics(
        budget,
        { a: "-80", b: "100", c: "-20" },
        [e],
        at + "T12:00:00Z",
      );
  assert.equal(run("2025-05-31").elapsed, 0);
  assert.equal(run("2025-06-15").elapsed, 10);
  assert.equal(run("2025-06-01").alerts.length, 0);
  e.total_paise = "1151";
  const a = run("2025-06-01");
  assert.equal(a.alerts.length, 1);
  assert.equal(a.next.id, "a");
  assert.equal(a.transfers.length, 2);
});
