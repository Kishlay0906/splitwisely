import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
const api = process.env.TEST_API_URL || "http://127.0.0.1:4000/api";
function client() {
  let cookie = "";
  return async (path, method = "GET", body) => {
    const r = await fetch(api + path, {
      method,
      headers: {
        cookie,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.headers.has("set-cookie"))
      cookie = r.headers.get("set-cookie").split(";")[0];
    return { status: r.status, data: await r.json() };
  };
}
const ok = (r) => {
  assert.ok(r.status < 300, JSON.stringify(r));
  return r.data;
};
test("members, exact allocations, competing claims, idempotent posting, intake, deduplication and reversal", async () => {
  const a = client(),
    b = client(),
    x = client(),
    key = randomUUID(),
    name = "Test " + key;
  async function signup(call, n) {
    const email = n + key + "@example.test";
    const result = ok(
      await call("/auth/signup", "POST", {
        name: n,
        email,
        password: "integration-test-123",
      }),
    );
    return { ...result, email };
  }
  const u = await signup(a, "Alex"),
    v = await signup(b, "Sam");
  await signup(x, "Other");
  const today = new Date().toISOString().slice(0, 10),
    group = ok(await a("/groups", "POST", { name, start: today, end: today })),
    p = "/g/" + group.id;
  assert.equal((await x(p)).status, 404);
  ok(
    await a(p + "/members", "POST", {
      email: v.email,
      role: "member",
      alias: "Sam",
    }),
  );
  const d = {
    merchant: "Paneer for two",
    category: "Food",
    payer: u.id,
    occurred: new Date().toISOString(),
    reference: "int-" + key,
    declared: "94500",
    rule: {
      subtotal: "90000",
      taxBps: 500,
      inclusive: false,
      fixed: [],
      rest: [u.id, v.id],
      items: [{ id: "paneer", name: "Paneer", quantity: 2, unit: "45000" }],
      adjustments: [],
    },
  };
  let draft = ok(await a(p + "/drafts", "POST", { key, draft: d }));
  const path = p + "/draft/" + draft.id;
  assert.equal(
    (await a(path + "/confirm", "POST", { version: draft.version })).status,
    422,
  );
  const toggle = (me, rev, mutation, desired = true) =>
    me(p + "/claim", "POST", {
      draft: draft.id,
      item: "paneer",
      version: rev,
      mutation,
      desired,
    });
  const firstKey = randomUUID(),
    secondKey = randomUUID();
  const taps = await Promise.all([
    toggle(a, draft.version, firstKey),
    toggle(b, draft.version, secondKey),
  ]);
  assert.deepEqual(taps.map((t) => t.status).sort(), [200, 409]);
  draft = ok(await a(path));
  const retry = taps[0].status === 409 ? a : b;
  draft = ok(await toggle(retry, draft.version, randomUUID()));
  assert.equal(draft.claims.paneer.length, 2);
  const rev = draft.version,
    k = randomUUID();
  draft = ok(await toggle(b, rev, k, false));
  assert.equal(ok(await toggle(b, rev, k, false)).version, draft.version);
  draft = ok(await toggle(b, draft.version, randomUUID()));
  assert.equal(
    (await b(path + "/confirm", "POST", { version: draft.version })).status,
    403,
  );
  const results = await Promise.all([
    a(path + "/confirm", "POST", { version: draft.version }),
    a(path + "/confirm", "POST", { version: draft.version }),
  ]);
  assert.equal(ok(results[0]).id, ok(results[1]).id);
  let state = ok(await a(p));
  assert.equal(state.expenses.length, 1);
  assert.equal(state.balances[v.id], "-47250");
  assert.equal(state.analytics.spend, "94500");
  const duplicate = ok(
    await a(p + "/drafts", "POST", { key: randomUUID(), draft: d }),
  );
  assert.equal(duplicate.match_kind, "exact");
  assert.equal(
    (
      await a(p + "/draft/" + duplicate.id + "/resolve", "POST", {
        version: duplicate.version,
        action: "keep",
        reason: "test",
      })
    ).status,
    422,
  );
  ok(
    await a(p + "/draft/" + duplicate.id + "/resolve", "POST", {
      version: duplicate.version,
      action: "merge",
    }),
  );
  const pay = { from: v.id, to: u.id, amount: "1000", key: randomUUID() };
  assert.equal(
    ok(await b(p + "/settle", "POST", pay)).id,
    ok(await b(p + "/settle", "POST", pay)).id,
  );
  state = ok(await a(p));
  assert.equal(state.analytics.spend, "94500");
  assert.equal(state.balances[v.id], "-46250");
  ok(
    await a(p + "/expense/" + state.expenses[0].id + "/reverse", "POST", {
      reason: "returned purchase",
    }),
  );
  state = ok(await a(p));
  assert.equal(state.analytics.spend, "0");
  const bytes = await readFile(
    new URL("../providers/fixtures/simple.png", import.meta.url),
  );
  const upload = {
    mime: "image/png",
    data: bytes.toString("base64"),
    name: "receipt.png",
  };
  const receipt = ok(await a(p + "/upload", "POST", upload));
  assert.equal(ok(await a(p + "/upload", "POST", upload)).id, receipt.id);
  for (let n = 0; n < 80; n++) {
    draft = ok(await a(p + "/draft/" + receipt.id));
    if (draft.status !== "PROCESSING") break;
    await new Promise((r) => setTimeout(r, 250));
  }
  assert.equal(draft.status, "READY");
  assert.equal(draft.body.declared, "84000");
  assert.equal(draft.proofs.length, 1);
  const { url } = ok(await a(p + "/proof/" + draft.proofs[0].id + "/url"));
  assert.equal((await fetch(url)).status, 200);
  assert.equal(
    (await x(p + "/proof/" + draft.proofs[0].id + "/url")).status,
    404,
  );
});
