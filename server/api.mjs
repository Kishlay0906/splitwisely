import Fastify from "fastify";
import cookie from "@fastify/cookie";
import { Server } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import Redis from "ioredis";
import { z } from "zod";
import {
  pool,
  ready,
  tx,
  member,
  roster,
  one,
  rows,
  event,
  audit,
} from "./db.mjs";
import { check, calculate } from "./money.mjs";
import {
  details,
  confirm,
  claim,
  createDraft,
  populate,
  revision,
  draftRow,
  ids,
  active,
  dashboard,
} from "./ledger.mjs";
import {
  providerStatus,
  parseCommand,
  validateProviderConfig,
  transcribe,
} from "../providers/index.mjs";
import { authRoutes, authorized, userOf, email, mode } from "./auth.mjs";
import {
  admin,
  budgetOf,
  newGroup,
  friend,
  reverse,
  settle,
  resolve,
  move,
} from "./groups.mjs";
import { bucketReady, digest, intake, media, signed } from "./storage.mjs";
import { hooks } from "./channels.mjs";
validateProviderConfig();
const app = Fastify({
  bodyLimit: 12 * 1024 ** 2,
  logger: { level: "warn" },
  disableRequestLogging: true,
});
await app.register(cookie);
const redis = new Redis(process.env.REDIS_URL),
  pub = redis.duplicate(),
  sub = redis.duplicate(),
  notices = redis.duplicate(),
  origin = process.env.WEB_ORIGIN || "http://localhost:3000";
app.setErrorHandler((e, req, res) => {
  const status =
    e.statusCode ??
    (e instanceof z.ZodError
      ? 422
      : e.code === "23505"
        ? 409
        : ["22P02", "22003", "23503", "23514"].includes(e.code)
          ? 422
          : 500);
  if (status >= 500)
    req.log.warn(
      { requestId: req.id, error: e.name, code: e.code },
      "Request failed",
    );
  return res
    .code(status)
    .send({
      message:
        e instanceof z.ZodError
          ? e.issues[0].message
          : status === 500
            ? "Unable to complete request"
            : e.code === "23505"
              ? "This record already exists"
              : e.code?.startsWith("2")
                ? "Invalid record"
                : e.message,
      requestId: req.id,
    });
});
app.addHook("onRequest", async (req, res) => {
  if (req.headers.origin) {
    check(req.headers.origin === origin, "Origin denied", 403);
    res
      .header("Access-Control-Allow-Origin", origin)
      .header("Access-Control-Allow-Credentials", "true")
      .header("Vary", "Origin");
  }
});
app.options("/api/*", async (_, r) =>
  r
    .header("Access-Control-Allow-Headers", "content-type")
    .header("Access-Control-Allow-Methods", "GET,POST,PUT,OPTIONS")
    .code(204)
    .send(),
);
app.get("/api/health", async () => ({ mode, providers: providerStatus() }));
app.get("/api/ready", async () => {
  await Promise.all([ready(), redis.ping(), bucketReady()]);
  return { ok: true, mode };
});
authRoutes(app, redis);
hooks(app);
for (const [path, fn] of [
  ["groups", newGroup],
  ["friends", friend],
])
  app.post("/api/" + path, async (req) => {
    const u = await authorized(req);
    return tx((c) => fn(c, u, req.body));
  });
function route(method, suffix, fn) {
  app.route({
    method,
    url: "/api/g/:g" + suffix,
    handler: async (req, res) => {
      const u = await authorized(req),
        g = z.uuid().parse(req.params.g);
      return tx(async (c) => {
        const group = await member(c, g, u, method !== "GET");
        return fn({
          c,
          g,
          group,
          u,
          b: req.body ?? {},
          id: req.params.id,
          res,
        });
      });
    },
  });
}
route("GET", "", async ({ c, group }) => {
  const d = await dashboard(c, group);
  const cache = await redis.get("analytics:" + group.id + ":" + group.revision);
  if (cache) {
    const a = JSON.parse(cache);
    if (a.asOf === d.analytics.asOf) d.analytics = a;
  }
  return d;
});
route("GET", "/draft/:id", ({ c, g, id, u }) => details(c, g, id, u));
route("POST", "/command", async ({ c, g, u, b }) =>
  parseCommand(
    z.string().min(1).max(4000).parse(b.text),
    await roster(c, g),
    u,
    new Date(),
  ),
);
route("POST", "/preview", async ({ c, g, b }) =>
  calculate(b.draft, await ids(c, g), {}, false),
);
route("POST", "/drafts", ({ c, g, u, b }) =>
  createDraft(c, g, u, b.draft, b.key),
);
route("PUT", "/draft/:id", async ({ c, g, u, b, id, group }) => {
  const d = await draftRow(c, g, id);
  revision(d, b.version);
  check(active.includes(d.status), "Draft is closed", 409);
  check(
    u === d.submitter || u === d.body.payer || group.role !== "member",
    "Payer, submitter or admin required",
    403,
  );
  if (d.body.rule.items.length)
    check(
      u === d.body.payer,
      "Only the payer can edit an itemized receipt",
      403,
    );
  return populate(c, d, b.draft);
});
route("POST", "/draft/:id/confirm", ({ c, g, u, id, b }) =>
  confirm(c, g, u, id, b.version),
);
route("POST", "/draft/:id/resolve", ({ c, g, u, id, b }) =>
  resolve(c, g, u, id, b),
);
route("POST", "/draft/:id/move", ({ c, g, u, id, b }) => move(c, g, u, id, b));
route("POST", "/claim", ({ c, g, u, b }) => claim(c, g, u, b));
route("POST", "/settle", ({ c, group, u, b }) => settle(c, group, u, b));
route("POST", "/expense/:id/reverse", ({ c, group, u, id, b }) =>
  reverse(c, group, u, id, b),
);
route("PUT", "/budget", async ({ c, g, group, b }) => {
  admin(group);
  const budget = budgetOf(b);
  await c.query("UPDATE groups SET budget=$1 WHERE id=$2", [budget, g]);
  await event(c, g, "budget.changed", {});
  return budget;
});
route("POST", "/members", async ({ c, g, group, b }) => {
  admin(group);
  const role = z.enum(["admin", "member"]).parse(b.role || "member"),
    u = await one(c, "SELECT id FROM users WHERE email=$1", [email(b.email)]);
  check(u, "That person must create an account first", 404);
  await c.query("INSERT INTO group_members VALUES($1,$2,$3,$4)", [
    g,
    u.id,
    role,
    z
      .string()
      .max(100)
      .parse(b.alias || ""),
  ]);
  await event(c, g, "members.changed", u);
  return u;
});
route("POST", "/channels", async ({ c, g, group, b }) => {
  admin(group);
  await member(c, g, b.user);
  const channel = z.enum(["email", "telegram"]).parse(b.channel),
    identity =
      channel === "email"
        ? email(b.identity)
        : z
            .string()
            .regex(/^[0-9]+:-?[0-9]+$/)
            .parse(b.identity);
  await c.query(
    "INSERT INTO channel_links VALUES($1,$2,$3,$4) ON CONFLICT(channel,identity,group_id) DO UPDATE SET user_id=excluded.user_id",
    [channel, identity, g, b.user],
  );
  return { channel, identity };
});
route("POST", "/upload", async ({ c, g, u, b, res }) => {
  const bytes = media(b.data, b.mime);
  res.code(202);
  return intake(c, g, u, bytes, b.mime, "dropzone", digest(bytes), u);
});
route("POST", "/transcribe", async ({ b }) => ({
  text: await transcribe(
    Buffer.from(z.string().max(12e6).parse(b.data), "base64"),
    b.mime,
  ),
  sample: mode === "demo",
}));
route("GET", "/proof/:id/url", async ({ c, g, id }) => {
  const p = await one(
    c,
    "SELECT object_key FROM ingestion_events WHERE id=$1 AND group_id=$2",
    [id, g],
  );
  check(p?.object_key, "Proof unavailable", 404);
  return { url: await signed(p.object_key) };
});
route("POST", "/draft/:id/retry", async ({ c, g, id }) => {
  const d = await draftRow(c, g, id);
  check(d.status === "FAILED", "Only failed receipts can retry", 409);
  await c.query(
    "UPDATE pending_expenses SET status='PROCESSING',version=version+1,failure=NULL WHERE id=$1",
    [id],
  );
  await event(c, g, "receipt.extract", { id });
  return { id };
});
const io = new Server(app.server, {
  path: "/api/realtime",
  cors: { origin, credentials: true },
  allowRequest: (r, cb) =>
    cb(null, !r.headers.origin || r.headers.origin === origin),
});
io.adapter(createAdapter(pub, sub));
await notices.subscribe("splitwisely:changes");
notices.on("message", (_, v) => {
  const e = JSON.parse(v);
  io.local.to("group:" + e.group).emit("group:changed", e);
  if (e.id) io.local.to("claim:" + e.id).emit("claim:changed", e);
});
io.use(async (s, next) => {
  try {
    const cookie = app.parseCookie(s.handshake.headers.cookie || "").sid;
    check(await userOf(cookie), "Sign in", 401);
    s.data.sid = cookie;
    next();
  } catch {
    next(new Error("Sign in required"));
  }
});
io.on("connection", (s) => {
  for (const name of ["group:join", "claim:join", "claim:toggle"])
    s.on(name, async (b, ack) => {
      try {
        const user = await userOf(s.data.sid);
        check(user, "Session expired", 401);
        const g = z.uuid().parse(typeof b === "string" ? b : b.group);
        const result = await tx(async (c) => {
          await member(c, g, user.id, name === "claim:toggle");
          if (name === "group:join") {
            await s.join("group:" + g);
            return { group: g };
          }
          if (name === "claim:join") {
            const draft = await details(c, g, b.draft);
            await s.join("claim:" + b.draft);
            return draft;
          }
          return claim(c, g, user.id, b);
        });
        if (typeof ack === "function") ack({ ok: true, ...result });
      } catch (e) {
        if (typeof ack === "function")
          ack({
            ok: false,
            error: e.statusCode ? e.message : "Invalid request",
          });
      }
    });
});
await app.listen({ port: Number(process.env.PORT || 4000), host: "0.0.0.0" });
console.log("Splitwisely API ready");
