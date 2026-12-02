import { Queue } from "bullmq";
import Redis from "ioredis";
const connection = new Redis(process.env.REDIS_URL, {
  maxRetriesPerRequest: null,
});
for (const name of [
  "receipt-extraction",
  "duplicate-check",
  "burn-rate-analytics",
]) {
  const queue = new Queue(name, { connection });
  for (const job of await queue.getFailed(0, 99))
    console.log(name, job.id, job.data.entity, job.attemptsMade);
  await queue.close();
}
await connection.quit();
