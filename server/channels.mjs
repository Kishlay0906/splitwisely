import { timingSafeEqual } from "node:crypto";
import { check } from "./money.mjs";
import { one, member, tx } from "./db.mjs";
import { digest, media, intake } from "./storage.mjs";
const env = process.env;
function secret(value, expected) {
  check(
    expected &&
      typeof value === "string" &&
      timingSafeEqual(
        Buffer.from(digest(value)),
        Buffer.from(digest(expected)),
      ),
    "Webhook authentication failed",
    401,
  );
}
async function route(g, channel, identity, key, receive) {
  return tx(async (c) => {
    const link = await one(
      c,
      "SELECT l.* FROM channel_links l JOIN groups g ON g.id=l.group_id WHERE g.slug=$1 AND l.channel=$2 AND l.identity=$3",
      [g, channel, identity],
    );
    check(link, "Sender is not linked to this group", 403);
    await member(c, link.group_id, link.user_id, true);
    const old = await one(
      c,
      "SELECT draft id FROM ingestion_events WHERE group_id=$1 AND channel=$2 AND replay_key=$3",
      [link.group_id, channel, key],
    );
    if (old) return old;
    const { bytes, mime } = await receive();
    return intake(
      c,
      link.group_id,
      link.user_id,
      bytes,
      mime,
      channel,
      key,
      identity,
    );
  });
}
export function hooks(app) {
  app.post("/api/hooks/postmark", async (req, res) => {
    check(
      env.POSTMARK_WEBHOOK_USER &&
        env.POSTMARK_WEBHOOK_PASSWORD &&
        env.INGEST_DOMAIN,
      "Configure Postmark inbound credentials and domain",
      503,
    );
    secret(
      req.headers.authorization,
      "Basic " +
        Buffer.from(
          env.POSTMARK_WEBHOOK_USER + ":" + env.POSTMARK_WEBHOOK_PASSWORD,
        ).toString("base64"),
    );
    const b = req.body,
      to = (b.ToFull?.[0]?.Email ?? b.To ?? "").toLowerCase(),
      [local, domain] = to.split("@");
    check(
      domain === env.INGEST_DOMAIN.toLowerCase() && local.startsWith("group-"),
      "Unknown recipient",
    );
    const sender = b.FromFull?.Email?.toLowerCase(),
      messageID =
        b.Headers?.find((h) => h.Name?.toLowerCase() === "message-id")?.Value ??
        b.MessageID;
    check(messageID && sender, "Missing sender or message identifier");
    const verified = b.Headers?.some(
      (h) =>
        h.Name?.toLowerCase() === "x-pm-spam-status" && /^yes/i.test(h.Value),
    );
    check(!verified, "Message failed spam checks", 403);
    // Require the provider's inbound DMARC verification in addition to an allowlisted address.
    const auth = b.Headers?.find(
      (h) =>
        h.Name?.toLowerCase() === "authentication-results" &&
        /^(?:[\w.-]+\.)?postmarkapp\.com[;\s]/i.test(h.Value),
    );
    const authDomain = auth?.Value.match(
      /\bheader\.from\s*=\s*([\w.-]+)/i,
    )?.[1]?.toLowerCase();
    check(
      auth &&
        /\bdmarc\s*=\s*pass\b/i.test(auth.Value) &&
        authDomain === sender.split("@")[1],
      "Verified sender domain required",
      403,
    );
    const r = await route(
      local.slice(6),
      "email",
      sender,
      digest(String(messageID).trim()),
      async () => {
        const a = b.Attachments?.[0];
        const bytes = a
          ? media(a.Content, a.ContentType)
          : Buffer.from((b.TextBody || "").slice(0, 100000));
        check(bytes.length, "Empty email");
        return {
          bytes,
          mime: a?.ContentType || "text/plain",
          key: digest(String(messageID).trim()),
        };
      },
    );
    return res.code(202).send(r);
  });
  app.post("/api/hooks/telegram/:slug", async (req, res) => {
    secret(
      req.headers["x-telegram-bot-api-secret-token"],
      env.TELEGRAM_WEBHOOK_SECRET,
    );
    const b = req.body,
      m = b.message,
      id = m?.photo?.at(-1)?.file_id ?? m?.document?.file_id;
    check(
      m?.from?.id && m?.chat?.id && id && Number.isSafeInteger(b.update_id),
      "Expected a Telegram receipt",
    );
    const r = await route(
      req.params.slug,
      "telegram",
      m.from.id + ":" + m.chat.id,
      String(b.update_id),
      async () => {
        check(env.TELEGRAM_BOT_TOKEN, "Configure TELEGRAM_BOT_TOKEN", 503);
        const origin = "https://api.telegram.org",
          base = origin + "/bot" + env.TELEGRAM_BOT_TOKEN;
        const response = await fetch(
            base + "/getFile?file_id=" + encodeURIComponent(id),
            { signal: AbortSignal.timeout(10000) },
          ),
          data = await response.json(),
          file = data.result;
        check(
          data.ok &&
            file?.file_size > 0 &&
            file.file_size <= 8 * 1024 ** 2 &&
            /^[\w/-]+\.[\w]+$/.test(file.file_path),
          "Invalid Telegram attachment",
        );
        const download = await fetch(
          origin + "/file/bot" + env.TELEGRAM_BOT_TOKEN + "/" + file.file_path,
          { signal: AbortSignal.timeout(15000) },
        );
        check(download.ok, "Telegram download failed", 502);
        const mime = m.document?.mime_type || "image/jpeg",
          bytes = media(
            Buffer.from(await download.arrayBuffer()).toString("base64"),
            mime,
          );
        return { bytes, mime, key: String(b.update_id) };
      },
    );
    return res.code(202).send(r);
  });
}
