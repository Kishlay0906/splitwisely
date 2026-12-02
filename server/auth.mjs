import { scrypt, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { pool, one, rows } from "./db.mjs";
import { digest } from "./storage.mjs";
import { check } from "./money.mjs";
const derive = promisify(scrypt);
export const mode = process.env.APP_MODE === "DEMO_MODE" ? "demo" : "live";
export const email = (value) =>
  z.email().max(254).parse(value?.trim().toLowerCase());
export async function userOf(cookie) {
  if (!cookie) return null;
  return one(
    pool,
    "SELECT u.id,u.name,u.email FROM users u JOIN sessions s ON u.id=s.user_id WHERE s.token=$1 AND s.expires>now()",
    [digest(cookie)],
  );
}
export async function authorized(req) {
  const u = await userOf(req.cookies.sid);
  check(u, "Sign in to continue", 401);
  return u.id;
}
export function authRoutes(app, redis) {
  async function rate(req) {
    const key = "auth-limit:" + req.ip;
    const n = await redis.incr(key);
    if (n === 1) await redis.expire(key, 60);
    check(n <= 80, "Try again in a minute", 429);
  }
  async function session(res, id) {
    const secret = randomBytes(32).toString("base64url");
    await pool.query(
      "INSERT INTO sessions VALUES($1,$2,now()+interval '14 days')",
      [digest(secret), id],
    );
    res.setCookie("sid", secret, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.COOKIE_SECURE === "true",
      path: "/",
      maxAge: 1209600,
    });
    return { id };
  }
  app.get("/api/session", async (req) => {
    const user = await userOf(req.cookies.sid);
    check(user, "Sign in to continue", 401);
    return {
      user,
      mode,
      groups: await rows(
        pool,
        "SELECT g.id,g.name,g.slug FROM groups g JOIN group_members m ON m.group_id=g.id WHERE m.user_id=$1 ORDER BY g.name",
        [user.id],
      ),
    };
  });
  app.post("/api/auth/demo", async (req, res) => {
    await rate(req);
    const name = req.body?.name;
    check(
      mode === "demo" && ["Rohan", "Priya", "Kabir", "Ananya"].includes(name),
      "Demo account unavailable",
      403,
    );
    const u = await one(
      pool,
      "SELECT id FROM users WHERE email=$1 AND password IS NULL",
      [name.toLowerCase() + "@demo.splitwisely.invalid"],
    );
    check(u, "Run the demo seed first", 503);
    return session(res, u.id);
  });
  app.post("/api/auth/signup", async (req, res) => {
    await rate(req);
    const b = req.body ?? {},
      address = email(b.email);
    check(
      !address.endsWith("@demo.splitwisely.invalid"),
      "Reserved demo account",
    );
    const name = z.string().trim().min(1).max(120).parse(b.name),
      pw = z.string().min(10).max(256).parse(b.password),
      salt = randomBytes(16).toString("hex"),
      hash = await derive(pw, salt, 64);
    const u = await one(
      pool,
      "INSERT INTO users(name,email,password) VALUES($1,$2,$3) RETURNING id",
      [name, address, salt + "." + hash.toString("hex")],
    );
    return session(res, u.id);
  });
  app.post("/api/auth/login", async (req, res) => {
    await rate(req);
    const b = req.body ?? {},
      u = await one(pool, "SELECT id,password FROM users WHERE email=$1", [
        email(b.email),
      ]);
    const [salt, hash] = (u?.password ?? "0.").split(".");
    const actual = await derive(
      z.string().max(256).parse(b.password),
      salt,
      64,
    );
    check(
      hash?.length === 128 && timingSafeEqual(actual, Buffer.from(hash, "hex")),
      "Email or password is incorrect",
      401,
    );
    return session(res, u.id);
  });
  app.post("/api/auth/logout", async (req, res) => {
    if (req.cookies.sid)
      await pool.query("DELETE FROM sessions WHERE token=$1", [
        digest(req.cookies.sid),
      ]);
    res.clearCookie("sid", { path: "/" });
    return { ok: true };
  });
}
