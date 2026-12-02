# Splitwisely

Split expenses with friends, review a receipt together and track a trip budget. The downloadable project contains a Next.js interface, authenticated API, independent worker, migrations, demo data and tests. It implements familiar Splitwise workflows with an original codebase. All amounts use integer paise. An expense changes balances only after someone confirms it.

## Run your copy

Install **Docker Desktop** on Windows or macOS, or Docker Engine with Compose v2 on Linux. Start Docker. Extract the ZIP, open a terminal in the **Splitwisely** folder that contains **compose.yaml**, then copy the example settings.

On Windows, you can double-click **Start-Splitwisely.cmd** in the extracted folder. It creates the local settings, starts the services and opens the app. For PowerShell, use these commands.

```powershell
Copy-Item .env.example .env
docker compose up --build
```

On macOS or Linux, use the following commands.

```sh
cp .env.example .env
docker compose up --build
```

The first build downloads the images and JavaScript packages. Open **http://localhost:3000** when the web server says it is ready. The local demo opens the Goa getaway as Rohan. The account menu lets you sign out and choose another demo member. Paid keys are optional in demo mode. This setup listens on loopback.

To stop, press Ctrl+C or run `docker compose stop`. Resume with `docker compose up -d`. Named volumes preserve users, bills, claims and receipts. Inspect startup with `docker compose ps -a` and `docker compose logs --tail 80 migrate api worker web`. API readiness is at http://localhost:4000/api/ready. A separate test installation can use a different Compose project and host ports. Removing volumes with `docker compose down -v` permanently erases that installation.

## Three-minute walkthrough

1. Open **Goa getaway**. Check total spend, who should pay next and the trip's projected spend. Open **Balances** to see the underlying debts.
2. Choose **Add expense → Smart entry**. Type “Rohan paid ₹1,200 for lunch, split equally with everyone.” Choose **Create draft**, edit the result, then **Preview split**. Each member owes ₹300. **Confirm expense** writes the bill once.
3. Open **Receipt inbox → Anjuna dinner**. Tap each line you shared. A second browser profile can sign in as Priya and claim the same paneer. The payer finalizes once every line is claimed. Compare the incoming Goa Beach Shack and Baga Bay Foods records. A hard reference match allows merging. A soft match also allows keeping both with a reason.
4. Paste or upload **providers/fixtures/itemized.png** and **soft.png**. Watch the inbox update as the worker extracts each synthetic receipt. Open a proof to get a short-lived private link. The Budget coach tracks confirmed expenses, dates, category caps and settlements separately.

## Architecture

```text
Next.js ── HTTP / Socket.IO ── Fastify ── PostgreSQL 16 + pgvector
                                  │            │
Postmark / Telegram / upload ── private S3   outbox
                                               ↓
                                      Redis / BullMQ workers
                                     extract → dedupe → analytics
```

| Workflow | Implementation |
| --- | --- |
| Groups and friends | Cookie sessions, scrypt passwords, member/admin roles, individual and group balances |
| Expense entry | Editable text/voice drafts, exact split previews, GST, adjustments and largest-remainder allocation |
| Capture and claims | Private MinIO/S3 proofs, Postmark and Telegram receivers, content hashes, pgvector candidates, authenticated Socket.IO claims |
| Ledger | Transactional approval, row locks, version checks, unique payment references, immutable snapshots, audit reversals and settlements |
| Trip coach | Timezone-aware spend, forecast, category caps, deterministic alerts, payer recommendation and greedy settlement suggestions |

Account routes are under `/api/auth`. `GET /api/session` returns authorized groups. `GET /api/g/{id}` returns members, balances, expenses, inbox and analytics. Group actions include `command`, `preview`, `drafts`, `draft/{id}/confirm`, `upload`, `transcribe`, `claim`, `settle`, `members` and `budget`. Draft and claim mutations carry the expected revision. A stale revision returns HTTP 409. Amounts cross the API as decimal **paise strings**. Socket.IO uses `/api/realtime`. Join with `group:join(groupId)` or `claim:join({group,draft})`, listen for `group:changed` and send `claim:toggle({group,draft,item,version,desired,mutation})`.

## Develop and test

For hot reload use Node 24.16 and pnpm 10.28.2, with a copy of .env.example at .env. Install pnpm with `npm install --global pnpm@10.28.2`. Run each server in its own terminal.

```sh
pnpm install --frozen-lockfile
docker compose up -d --wait db redis storage
pnpm migrate
pnpm dev
# second terminal
pnpm worker
# third terminal
pnpm --filter @splitwisely/web dev
```

Run `pnpm test` for the financial and mocked-provider suites. `pnpm typecheck` and `pnpm build` check the web app. With the stack running, `pnpm test:integration` exercises real database transactions, competing claims, posting, isolation, uploads and the worker. It creates throwaway test accounts and groups; use a development database. For browser checks run `pnpm exec playwright install chromium` followed by `pnpm test:e2e`. Set CHROMIUM_PATH to use an installed Chromium binary.

## Providers and operation

**DEMO_MODE** uses labeled speech, parsing, receipt and embedding fixtures. Auth, the database, queues, sockets and storage are active. **LIVE_MODE** uses the configured OpenAI and Groq credentials. See **providers/README.md** for adapters, fixture images and the optional live speech benchmark. No real-provider latency is claimed.

For email, configure the Postmark inbound Basic Auth username/password, INGEST_DOMAIN and the group-<slug> mailbox. Send Postmark to `/api/hooks/postmark`. Register the verified sender under Members → Link receipt channel. Configure your trusted inbound boundary to discard forged Authentication-Results headers and supply Postmark-authenticated DMARC results. The receiver requires matching sender-domain authentication. For Telegram set TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET, register `/api/hooks/telegram/<slug>` with the bot's webhook secret and link the numeric sender:chat identity. Telegram allows one registered webhook URL per bot; use a dedicated bot per registered group URL. Verify both providers with real deliveries before enabling live ingestion.

Use `docker compose exec worker node scripts/failed.mjs` to list dead-lettered jobs. Fix provider or storage configuration, then choose **Retry extraction** in the failed receipt. Keep backups of the database and the private object bucket together. Only remove orphaned storage keys after comparing them against ingestion_events.object_key and allowing for unfinished submissions.

For production use PostgreSQL with pgvector, Redis persistence and a private S3-compatible bucket. Supply credentials via your host's secret settings. Configure TLS and WEB_ORIGIN to your frontend's exact origin, COOKIE_SECURE=true, and APP_MODE=LIVE_MODE. Set a reachable S3_PUBLIC_ENDPOINT for signed read links. Render uses the included Blueprint for the persistent API and worker. Migrations run as a release step. For Vercel select **web** as the project root, enable workspace access and set API_INTERNAL_URL to the backend before building. Use same-site custom subdomains and configure NEXT_PUBLIC_SOCKET_URL and NEXT_PUBLIC_API_BASE_URL to the API origin when connecting directly. Railway can run the same API and worker start commands. The realtime service needs WebSocket upgrades. Snapshot the DB and bucket before upgrades; roll back application images to a schema-compatible revision. Restore from a tested backup if a migration requires a data rollback.

Live provider delivery, cloud production deployment of the application, and real microphone latency require operator credentials and testing. The owner-private download page distributes the source archive.
