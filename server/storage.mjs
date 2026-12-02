import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  CreateBucketCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createHash } from "node:crypto";
import { check } from "./money.mjs";
import { one, event } from "./db.mjs";
const config = {
  region: process.env.S3_REGION || "us-east-1",
  forcePathStyle: true,
  ...(process.env.S3_ACCESS_KEY
    ? {
        credentials: {
          accessKeyId: process.env.S3_ACCESS_KEY,
          secretAccessKey: process.env.S3_SECRET_KEY,
        },
      }
    : {}),
};
const s3 = new S3Client({ ...config, endpoint: process.env.S3_ENDPOINT }),
  publicS3 = new S3Client({
    ...config,
    endpoint: process.env.S3_PUBLIC_ENDPOINT || process.env.S3_ENDPOINT,
  });
const Bucket = process.env.S3_BUCKET || "splitwisely-proofs";
export async function bucketReady() {
  await s3.send(new HeadBucketCommand({ Bucket }));
}
export async function ensureBucket() {
  try {
    await bucketReady();
  } catch (e) {
    if (e.$metadata?.httpStatusCode !== 404) throw e;
    await s3.send(new CreateBucketCommand({ Bucket }));
  }
}
export const digest = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");
export const readObject = async (Key) =>
  Buffer.from(
    await (
      await s3.send(new GetObjectCommand({ Bucket, Key }))
    ).Body.transformToByteArray(),
  );
export const signed = (Key) =>
  getSignedUrl(publicS3, new GetObjectCommand({ Bucket, Key }), {
    expiresIn: 180,
  });
export function media(data, mime) {
  check(typeof data === "string" && data.length < 12e6, "File exceeds 8 MB");
  const bytes = Buffer.from(data, "base64");
  check(bytes.length > 0 && bytes.length <= 8 * 1024 ** 2, "Invalid file size");
  const ok =
    mime === "image/png"
      ? bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
      : mime === "image/jpeg"
        ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
        : mime === "image/webp" &&
          bytes.toString("ascii", 0, 4) === "RIFF" &&
          bytes.toString("ascii", 8, 12) === "WEBP";
  check(ok, "Use a PNG, JPEG or WebP receipt");
  return bytes;
}
export async function intake(c, g, u, bytes, mime, channel, key, identity) {
  const old = await one(
    c,
    "SELECT draft AS id FROM ingestion_events WHERE group_id=$1 AND channel=$2 AND replay_key=$3",
    [g, channel, key],
  );
  if (old) return old;
  const object = g + "/" + digest(bytes);
  await s3.send(
    new PutObjectCommand({
      Bucket,
      Key: object,
      Body: bytes,
      ContentType: mime,
    }),
  );
  const d = await one(
    c,
    "INSERT INTO pending_expenses(group_id,submitter,source,idempotency_key,status) VALUES($1,$2,$3,$4,'PROCESSING') RETURNING id",
    [g, u, channel, key],
  );
  await c.query(
    "INSERT INTO ingestion_events(group_id,draft,channel,identity,replay_key,object_key,mime) VALUES($1,$2,$3,$4,$5,$6,$7)",
    [g, d.id, channel, identity, key, object, mime],
  );
  await event(c, g, "receipt.extract", d);
  return d;
}
