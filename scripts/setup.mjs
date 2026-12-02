import { migrate, pool } from "../server/db.mjs";
import { ensureBucket } from "../server/storage.mjs";
import { seed } from "../server/seed.mjs";
import { validateProviderConfig } from "../providers/index.mjs";
try {
  validateProviderConfig();
  await migrate();
  await ensureBucket();
  await seed();
  console.log("Migrations, storage and seed ready.");
} finally {
  await pool.end();
}
