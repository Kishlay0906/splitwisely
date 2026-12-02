# Provider contracts and fixtures

The API and workers use the same adapters in `providers/index.mjs`. The adapter returns proposals, transcripts, vectors or a budget nudge. The server checks group membership and calculates every ledger entry.

| Capability | `APP_MODE=demo` | `APP_MODE=live` |
| --- | --- | --- |
| Expense intent | Conservative parser for the supported English and Hinglish examples. Unknown names or unclear split rules request clarification. | OpenAI Chat Completions, strict JSON Schema, Zod validation and active roster checks. |
| Receipt extraction | Four synthetic PNGs identified by file hash. Any other accepted upload returns the synthetic ₹840 taxi sample. | OpenAI image input or plain email text. Compare extracted items, adjustments and declared total in the ledger review step. |
| Speech transcription | Returns a synthetic lunch transcript for accepted recordings. | Groq Whisper returns editable text. |
| Merchant similarity | Deterministic 1,536-dimensional sample vector. A fixture maps Goa Beach Shack and Baga Bay Foods Pvt Ltd to the same merchant. | OpenAI embeddings, requested at 1,536 dimensions and checked before indexing. |
| Budget wording | Server-authored text with verified figures. | After a rule triggers, OpenAI picks between two server-authored phrasings. The server formats the verified amounts. A provider failure uses the direct phrasing. |

## Configuration

| Setting | Default or requirement |
| --- | --- |
| `APP_MODE` | `demo` or `live`. The equivalent mode names `DEMO_MODE` and `LIVE_MODE` are accepted. |
| `OPENAI_API_KEY` and `GROQ_API_KEY` | Required for live mode. Keep in server/worker secrets. |
| `OPENAI_MODEL` | `gpt-4o-mini` for text, vision and wording. |
| `OPENAI_EMBEDDING_MODEL` | `text-embedding-3-small`. Changing this model requires re-embedding stored records into the same vector space. |
| `GROQ_MODEL` | `whisper-large-v3-turbo`. |
| `PROVIDER_TIMEOUT_MS` | 30,000 ms by default. |

OpenAI lists the requested GPT-4o mini snapshot for retirement on 14 January 2027 and names `gpt-6-luna` as its suggested replacement. The configured model must support image input and strict schemas. Validate the replacement against the fixtures before a live switch. [Model](https://developers.openai.com/api/docs/models/gpt-4o-mini) · [Deprecations](https://developers.openai.com/api/docs/deprecations) · [Structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs)

Groq accepts multipart audio with a model identifier and returns the transcript from its OpenAI-compatible transcription endpoint. OpenAI documents 1,536 as the default vector length for the small embedding model. [Groq transcription](https://console.groq.com/docs/speech-to-text) · [OpenAI embeddings](https://developers.openai.com/api/docs/guides/embeddings)

## Sample evidence

Choose one of the files under `providers/fixtures/` in the receipt upload control.

| File | Fixture result |
| --- | --- |
| `simple.png` | Goa Airport Taxi, ₹840.00, no line items |
| `itemized.png` | Goa Beach Shack, ₹997.50, including ₹47.50 GST. The paneer costs ₹450 and two lime sodas cost ₹100 each. |
| `soft.png` | Baga Bay Foods Pvt Ltd, ₹997.50, no reference. Submit within 24 hours of the itemized sample to exercise a soft duplicate warning. |
| `hard.png` | Sunset Kitchen, ₹1,500, same payment reference as a charge recorded with `UPI-GOA-0001`. Re-uploading identical bytes tests replay handling. |
| `lunch.wav` | Locally synthesized 4.085-second speech clip. The spoken expense is ₹800 for a group lunch. |

Example typed commands include “I paid ₹800 for lunch. Split equally with everyone”, “Rohan ne ₹600 taxi ke liye diye. Sab mein equally split karo” and “I paid ₹840 including 5% GST for dinner. Split equally”. Include a payer and name the participants or say “split equally”. The golden fixed-share command from the brief is included in the test suite.

Run `node --test tests/providers.test.mjs` from the repository root to exercise the demo fixtures and live request contracts against mocked HTTP responses. No live credentials or charges are required. For an owner-authorized live transcription benchmark with the keys configured, `APP_MODE=live node providers/benchmark-stt.mjs 10` sends the clip ten times and prints measured p50 and p95 end-to-end request times. The 500 ms figure is a target. Live provider access and latency have not been measured in this build.

## Product and channel references

Splitwise’s public API describes users, friends, groups, group members, expenses with paid and owed shares, payments and simplified debts. These published contracts informed the core ledger workflows. Splitwise’s internal services and schema are private. [Splitwise API](https://dev.splitwise.com/)

Telegram's webhook secret is sent through the `X-Telegram-Bot-Api-Secret-Token` header. Use group-specific sender/chat authorization and an update ID replay key. Keep bot-token file download URLs private. [SetWebhook](https://core.telegram.org/bots/api#setwebhook) · [GetFile](https://core.telegram.org/bots/api#getfile)

Postmark supports HTTP Basic authentication for inbound callbacks. Check sender association independently and return HTTP 200 once the message is durable. Postmark retries other response codes and stops retrying on HTTP 403. [Inbound webhook](https://postmarkapp.com/developer/webhooks/inbound-webhook) · [Webhook authentication](https://postmarkapp.com/developer/webhooks/webhooks-overview)
