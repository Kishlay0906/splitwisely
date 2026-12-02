import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  parseCommand,
  transcribe,
  extract,
  embed,
  coach,
  validateProviderConfig,
  providerStatus,
} from "../providers/index.mjs";
import { draftSchema } from "../providers/schemas.mjs";

const roster = ["Rohan", "Priya", "Kabir", "Ananya"].map((name) => ({
  id: name.toLowerCase(),
  name,
  aliases: name === "Rohan" ? ["Roh"] : [],
  email: "private@example.test",
}));
const now = "2026-03-12T09:00:00.000Z";
const parse = (text) => parseCommand(text, roster, "rohan", now);
const file = (name) =>
  readFile(new URL("../providers/fixtures/" + name, import.meta.url));
const extractFixture = async (name) =>
  extract(
    await file(name + ".png"),
    "image/png",
    "dropzone",
    "rohan",
    roster,
    now,
  );
const success = (data) => Response.json(data);
const structured = (data) =>
  success({
    choices: [
      { finish_reason: "stop", message: { content: JSON.stringify(data) } },
    ],
  });
const intent = {
  description: "Lunch",
  category: "Food",
  payer_id: "rohan",
  total_before_tax_paise: "120000",
  quoted_total_paise: "120000",
  tax_rate_bps: 0,
  tax_inclusive: false,
  fixed_allocations: [],
  remaining_split_mode: "equal",
  remaining_participants: ["rohan", "priya"],
  occurred_at: null,
  payment_ref_id: null,
};
function environment(t, vars) {
  for (const [key, value] of Object.entries(vars)) {
    const original = process.env[key];
    if (value === null) delete process.env[key];
    else process.env[key] = value;
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
  }
}
const demo = (t) => environment(t, { APP_MODE: "demo" });
const live = (t) =>
  environment(t, {
    APP_MODE: "live",
    OPENAI_API_KEY: "test-openai",
    GROQ_API_KEY: "test-groq",
  });
test("golden command produces the fixed mocktail and leaves exactly three members for GST allocation", async (t) => {
  demo(t);
  const { draft } = await parse(
    "Rohan pays ₹3,200 before tax. Ananya has only a ₹400 mocktail. Rohan, Priya and Kabir divide ₹2,800 equally. Add 5% GST proportionally.",
  );
  assert.equal(draft.rule.subtotal, "320000");
  assert.equal(draft.rule.taxBps, 500);
  assert.equal(draft.rule.fixed[0].user, "ananya");
  assert.equal(draft.rule.fixed[0].amount, "40000");
  assert.deepEqual(draft.rule.rest, ["rohan", "priya", "kabir"]);
  assert.equal(draft.occurred, now);
});
test("tax-inclusive amount, session identity, Hinglish and aliases", async (t) => {
  demo(t);
  const { draft } = await parse(
    "I paid ₹840 including 5% GST for dinner. Split equally.",
  );
  assert.equal(draft.rule.inclusive, true);
  assert.equal(draft.rule.subtotal, "84000");
  const parsed = await parse(
    "Roh ne ₹700 taxi ke liye diye. Sab mein equally split karo.",
  );
  assert.equal(parsed.draft.payer, "rohan");
  assert.equal(parsed.draft.category, "Transport");
});
test("specific participant lists and exclusions stay within the roster", async (t) => {
  demo(t);
  assert.deepEqual(
    (await parse("I paid ₹800 for lunch, split between Rohan and Priya.")).draft
      .rule.rest,
    ["rohan", "priya"],
  );
  assert.deepEqual(
    (await parse("I paid ₹800 for lunch, split equally excluding Kabir.")).draft
      .rule.rest,
    ["rohan", "priya", "ananya"],
  );
  assert.ok(
    (
      await parse(
        "I paid ₹800 for lunch, split between Rohan and Outside Member.",
      )
    ).clarification,
  );
  const two = [...roster, { id: "other", name: "Rohan Singh" }];
  assert.ok(
    (
      await parseCommand(
        "Rohan paid ₹800 for lunch, split equally.",
        two,
        "rohan",
        now,
      )
    ).clarification,
  );
});
test("missing participant, amount, payer and tax ambiguity each prompt clarification", async (t) => {
  demo(t);
  for (const command of [
    "I paid for lunch. Split equally.",
    "Someone paid ₹500. Split equally.",
    "I paid ₹500 for lunch.",
    "I paid ₹500 for lunch, 5% GST. Split equally.",
    "I paid ₹2.005 for tea, split equally.",
    "I paid ₹50 or ₹60 for tea, split equally.",
  ])
    assert.ok((await parse(command)).clarification, command);
});
test("sample image fingerprints produce distinct fixtures and consistent similarity", async (t) => {
  demo(t);
  const simple = await extractFixture("simple"),
    itemized = await extractFixture("itemized"),
    hard = await extractFixture("hard"),
    soft = await extractFixture("soft");
  assert.equal(simple.rule.items.length, 0);
  assert.equal(itemized.rule.items[0].unit, "45000");
  assert.equal(itemized.rule.items[1].quantity, 2);
  assert.equal(hard.reference, "UPI-GOA-0001");
  assert.equal(itemized.declared, soft.declared);
  assert.equal(soft.reference, null);
  const a = await embed(itemized),
    b = await embed(soft),
    c = await embed(simple);
  const dot = (x, y) => x.reduce((v, n, i) => v + n * y[i], 0);
  assert.equal(a.length, 1536);
  assert.ok(dot(a, b) > 0.8);
  assert.ok(dot(a, c) < 0.8);
  assert.equal(providerStatus().synthetic, true);
});
test("sample recording returns an editable fixture transcript", async (t) => {
  demo(t);
  const transcript = await transcribe(await file("lunch.wav"), "audio/wav");
  assert.equal((await parse(transcript)).draft.rule.subtotal, "80000");
  await assert.rejects(
    transcribe(Buffer.from("bad"), "image/png"),
    /Unsupported recording/,
  );
});
test("live text sends strict JSON and strips private roster properties", async (t) => {
  live(t);
  t.mock.method(globalThis, "fetch", async (url, req) => {
    assert.equal(url, "https://api.openai.com/v1/chat/completions");
    const body = JSON.parse(req.body);
    assert.equal(body.response_format.json_schema.strict, true);
    assert.equal(
      body.response_format.json_schema.schema.additionalProperties,
      false,
    );
    assert.deepEqual(body.response_format.json_schema.schema.required, [
      "clarification",
      "intent",
    ]);
    const payload = JSON.parse(body.messages[1].content);
    assert.equal(payload.roster[0].email, undefined);
    assert.deepEqual(payload.roster[0].aliases, ["Roh"]);
    return structured({ clarification: null, intent });
  });
  const parsed = await parse("I paid for lunch.");
  assert.equal(parsed.draft.rule.subtotal, "120000");
});
test("live parser rejects foreign payers, invalid money and untrusted extra properties", async (t) => {
  live(t);
  const mock = t.mock.method(globalThis, "fetch", async () =>
    structured({
      clarification: null,
      intent: { ...intent, payer_id: "stranger" },
    }),
  );
  assert.ok((await parse("A bill")).clarification);
  mock.mock.mockImplementation(async () =>
    structured({
      clarification: null,
      intent: {
        ...intent,
        total_before_tax_paise: "x",
        quoted_total_paise: "x",
      },
    }),
  );
  assert.ok((await parse("A bill")).clarification);
  assert.equal(draftSchema.safeParse({}).success, false);
  mock.mock.mockImplementation(async () =>
    structured({
      clarification: "Please identify the payer.",
      intent: null,
      post_to_ledger: true,
    }),
  );
  await assert.rejects(parse("A bill"), /failed validation/);
});
test("live vision sends supported MIME and preserves inconsistent item totals for review", async (t) => {
  live(t);
  t.mock.method(globalThis, "fetch", async (url, req) => {
    const content = JSON.parse(req.body).messages[1].content;
    assert.match(content[1].image_url.url, /^data:image\/png;base64,/);
    return structured({
      merchant_name: "Shop",
      category: "Food",
      total_paise: "200",
      subtotal_paise: "200",
      occurred_at: null,
      payment_ref_id: null,
      line_items: [{ name: "Item", quantity: 2, unit_price_paise: "70" }],
      adjustments: [{ label: "Discount", amount_paise: "-10" }],
    });
  });
  const d = await extractFixture("itemized");
  assert.equal(d.declared, "200");
  assert.equal(d.rule.items[0].unit, "70");
  assert.equal(d.rule.adjustments[0].amount, "-10");
});
test("live audio multipart and embedding contracts", async (t) => {
  live(t);
  const mock = t.mock.method(globalThis, "fetch", async (url, req) => {
    assert.equal(url, "https://api.groq.com/openai/v1/audio/transcriptions");
    assert.equal(req.body.get("file").type, "audio/webm");
    assert.equal(req.body.get("model"), "whisper-large-v3-turbo");
    return success({ text: "A transcript." });
  });
  assert.equal(
    await transcribe(Buffer.from("sample"), "audio/webm;codecs=opus"),
    "A transcript.",
  );
  mock.mock.mockImplementation(async (url, req) => {
    const body = JSON.parse(req.body);
    assert.equal(body.dimensions, 1536);
    assert.equal(body.model, "text-embedding-3-small");
    return success({ data: [{ embedding: [1, ...Array(1535).fill(0)] }] });
  });
  assert.equal(
    (await embed({ merchant: "Shack", category: "Food" })).length,
    1536,
  );
  mock.mock.mockImplementation(async () =>
    success({ data: [{ embedding: [1] }] }),
  );
  await assert.rejects(embed({ merchant: "Shack" }), /1,536/);
});
test("live mode fails explicitly on missing credentials, model access and timeout", async (t) => {
  live(t);
  environment(t, { OPENAI_API_KEY: null });
  assert.throws(() => validateProviderConfig(), /OPENAI_API_KEY/);
  await assert.rejects(parse("I paid ₹200"), /OPENAI_API_KEY/);
  process.env.OPENAI_API_KEY = "test";
  const mock = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("provider detail", { status: 404 }),
  );
  await assert.rejects(
    parse("I paid ₹200"),
    (e) => e.code === "MODEL_UNAVAILABLE",
  );
  mock.mock.mockImplementation(async () => {
    throw new DOMException("timed out", "TimeoutError");
  });
  await assert.rejects(
    parse("I paid ₹200"),
    (e) => e.code === "PROVIDER_TIMEOUT",
  );
});
test("coach calls only on a supplied trigger and never prints unverified model numbers", async (t) => {
  live(t);
  const mock = t.mock.method(globalThis, "fetch", async () =>
    structured({ wording: "planning", fakeAmount: "999" }),
  );
  assert.equal(await coach(null, { forecast: "20000" }), "");
  assert.equal(mock.mock.callCount(), 0);
  const text = await coach("forecast", { forecast: "100000", budget: "60000" });
  assert.match(text, /₹1,000\.00/);
  assert.match(text, /₹600\.00/);
  assert.doesNotMatch(text, /999/);
  assert.equal(mock.mock.callCount(), 1);
});
