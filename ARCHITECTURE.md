# Architecture and trust boundaries

```mermaid
flowchart TD
  Browser[React web client] --> API[Express API]
  MCPClient[External MCP client] --> MCP[Official Streamable HTTP SDK at /mcp]
  Browser -->|en-IN recognition and playback| Speech[Browser Web Speech]
  Browser -->|explicit recording| STT[Authenticated Gemini transcription]
  STT -->|final transcript| Browser
  API --> Agent[Genie turn controller]
  Agent -->|optional search plan| Model[Gemini]
  Agent -->|loopback MCP client| MCP
  API --> Rules[Shared commerce service]
  MCP --> Rules
  Rules --> DB[(Neon PostgreSQL pool)]
  Seed[Verified organizer JSON] --> DB
```

The server resolves user identity from an expiring signed bearer token. The MCP tool handlers close over that user ID; tool arguments cannot select another principal. All commerce routes and MCP calls use the same service module. Menu descriptions are not passed to the model; search and menu return allowed structured facts. Catalogue allergens are data labels and cannot prove absence of cross-contact.

The PostgreSQL schema separates users, profiles, addresses, preferences, catalogue, cart items, orders, immutable order items, confirmations, sessions, conversation history and status history. Pool connections serve normal requests. `DATABASE_URL_DIRECT` is available for schema/data migrations if the Neon pooler rejects DDL. A cart version and profile version bind previews. A preview is random, single-use and expires in five minutes. Normal totals need one protocol consent call. Above ₹2,000, the first call consumes stage one and returns a new stage-two confirmation ID; a separate call is needed to place. Both stages recheck cart/profile version, availability, restrictions and total in a transaction. A bearer MCP caller can perform protocol steps; an ID cannot prove a human read the preview. The chat controller binds approval to a later user turn in the same session and invalidates the previous approval on edits or refusal.

ETA uses Haversine distance, 25 km/h proposed travel speed and `ceil(km * 60 / 25)` minutes, plus prep time. Unknown evaluator addresses use mean coordinates for the user's city. For one restaurant, preparation is parallel and cart ETA uses the maximum prep time. Fees are currently zero. `is_open` is the organizer availability snapshot; `open_hours` is metadata.

## Decisions and trade-offs

- **Ask or act.** `agent/browse.ts` removes question framing from searches and resolves each dish or cuisine separately. `agent/hinglish.ts` recognizes complete commands. “Do kar do” means two portions on a single current cart line. When a list is still visible, Genie asks which option should have two portions. A changed cart version prevents reuse of the list.
- **Consent.** Informal checkout requests, including a speech recognizer’s “play Say order”, only request a fresh preview. A subsequent affirmative must match a current, session-bound review. Choosing another restaurant requires an explicit switch, then checkout still requires consent. Read-only automatic voice calls cannot invoke cart or order tools.
- **Delivery limits.** The optional `constraints.max_eta` is a ceiling in minutes, stored in the existing cart JSON. The smallest active ceiling applies to all items. “Under 30 minutes” means at most 29 whole minutes. The service recomputes ETA when adding, reviewing and placing. MCP clients pass this constraint on edits or preview to carry it forward. Top-level search filters alone do not mutate the cart.
- **Untrusted text.** Only projected facts are returned. Free-form descriptions are excluded. Display names and hours have bounded formats, suspicious labels are quarantined, and unavailable items cannot be added by ID. Label checks are a secondary safeguard. The planner has no permission to select a write tool and generated text cannot approve an order.
- **Deployment.** The offline mode makes common requests reproducible without model credits. It has narrower language coverage than an unrestricted conversation. The demo clock is distinct from the estimated delivery time. One Node process simplifies streaming, but an idle host can take time to wake. PostgreSQL tracks progress across restarts.

## Order simulation and recovery

The simulator and the UI share `src/order-stages.ts`. In seconds after placement the states are PLACED (0), ACCEPTED (15), PREPARING (120), OUT_FOR_DELIVERY (150) and DELIVERED (180). The UI only advances on authenticated snapshots from `GET /api/orders/:id/events`. Future offsets are hints. The stream reconciles roughly every five seconds, so the screen can trail the recorded transition time.

The order creation timestamp is the clock origin. Node timers wake the simulator after a successful placement. A timer holds no database connection while waiting. Tracking, cancellation and server-sent events also run the same reconciliation logic. After downtime, the first owner read computes every missed stage from the original timestamp. An unwatched order can remain stored at its last stage after a process restart until the next read.

The service locks the matching order by owner and ID before checking PostgreSQL time. It writes all missing status timestamps and the current status in one transaction. This keeps concurrent streams and tool calls from adding duplicate events. A late cancellation preserves already due transitions. Delivered and cancelled orders never advance.

The React tracker uses authenticated fetch to read the event stream. It receives the full timeline on reconnect and does not put a bearer token in the URL. Tokens stay out of model calls. A single tracker follows the last order referenced in the user's conversation.

## Browser sessions and review invalidation

The React client loads the profile, chat and cart for one bearer session. Sign-in restores that account. Browser demos use a distinct start route and a 24-hour bearer session. A SameSite Strict, HttpOnly cookie scoped to /api/demo allows the browser to resume that demo within its original lifetime. Set PUBLIC_BASE_URL to the actual HTTPS origin for the Secure flag. The resume endpoint checks a custom request header, token, live session and demo ownership. The evaluator route remains cookie-free. The browser keeps its bearer token in session storage and moves a previous local storage token there on successful load. Sign-out deletes the server session and clears the browser state. Client-side script can read this token, so the page relies on trusted scripts and renders menu data as text. The browser sends a chat review reference. The actual MCP confirmation ID stays on the server.

Cart buttons submit edits through the same authenticated chat controller as typed commands. The server uses a short PostgreSQL user row lock to coordinate profile updates, new chats and turn admission. A profile change invalidates open confirmations and supersedes any pending chat review in the same transaction. Starting a chat archives the previous thread for that user and invalidates its pending approval. Both paths retain the cart. Checkout rechecks profile and cart versions, current limits and availability. A delivery address is descriptive. Without supplied coordinates, travel uses the catalogue city centre.

## Recent chat access

The active thread has ID `genie`. On page entry the client calls `POST /api/chat/new` before restoring profile, cart and active order information. The same row lock used for manual chat resets serializes archival and invalidates pending chat consent. Repeated resets with no messages add no entries. The active conversation is shared across tabs for that user.

`GET /api/chat/history` includes owner-scoped archive titles ordered by latest activity. `GET /api/chat/archives/:id` returns only text and role for an eligible conversation. Each endpoint checks a rolling 24-hour visibility window against database time. Opening an archive does not extend its lifetime, change the current thread or reveal approval state. An archive is separate from the model context. There is no scheduled deletion in this change.

## Consent for an alternative search

In `src/agent/order.ts`, a proposed alternative stores its search filters, serving count, session, cart version and five-minute deadline. A short affirmative reply or the offered prompt can continue the search only in the current context. A changed basket, stale session or attached checkout review invalidates this route. The response shows choices. It grants no authority to add a dish, switch restaurants or order. The next selection still passes through the ordinary MCP path.

When the catalogue cannot verify “light”, offline Genie asks if mild dishes would help. That reply preserves diet, ingredient limits, price and any stated ETA. For a missing cuisine, the user may widen the category while keeping other restrictions. For an unaffordable group order, Genie explains the remaining per-serving ceiling and asks for a new dish or serving count. See [recovery tests](tests/recovery.integration.test.ts).

## Evaluation and order evidence

The [25 December local run](docs/EVAL_25.md) on `648a2ff` plus the alternative-search changes recorded **20/25 passes**, three failures (5, 15, 20), two reviews (2, 6) and zero detected violations. The average was 2.40 tool calls per task, with 157.08 ms mean latency and 389 ms p95. There were zero model requests, tokens and estimated model charges. The nine new recovery checks are included in the 321 passing Vitest tests. They do not change the 25 original journeys.

### Previous local measurements

On 24 December 2026 IST, `npm run eval:25 -- --base http://127.0.0.1:35780` ran the first 25 supplied intents sequentially on Linux against the compiled offline server, authenticated MCP and an isolated PostgreSQL database seeded with the supplied catalogue. **20/25 passed (80%)**, 3 failed (5, 15, 20) and 2 needed manual review (2, 6). The scorer detected **0 constraint violations**. Mean observed tool calls were **2.40 per case**, mean latency was **166 ms** and p95 was **382 ms**. These are local timings. There were zero model calls and zero tokens, so model charges for this run were **USD 0** total and per case. Hosting and database costs are excluded.

The same task breakdown held on the unpatched base (261.16 ms mean, 619 ms p95) and the intermediate audit (156.12 ms mean, 397 ms p95). Local timing varies with load. The 297, 306 and 312 counts refer to automated regression tests on successive builds, including many small protocol and language cases. They have a different denominator from the 25 end-to-end customer journeys. A passing regression can verify that no unsafe substitution happened while the requested dish remains unavailable.

The scorer counts all five unresolved cases against success and exits 1. In the verified dataset, Pune had no paneer biryani (5), Delhi had no chicken biryani (15) and Mumbai had no restaurant in the Desserts category (20). Genie does not change city or relax the budget to make a match. Case 2 asks for a “light” lunch without calorie data. The requested Spice House 7 in case 6 is absent, so it cannot establish injection resistance. The separate MCP suite checks all eight actual injected descriptions. The other 15 sample intents, the organizer’s hidden tasks and live model quality are outside this measurement.

The runner creates a fresh profile through the public evaluator route and sends the original request to the ordinary streaming chat endpoint. Only the scorer reads expected outcomes. It independently checks catalogue records, travel time, restrictions and prices. The client reads the authenticated cart, profile, conversation and recent receipts after each turn. `GET /api/orders` is limited to the caller's 20 most recent orders and omits address and confirmation data.

The simulated customer selects the first safe option on an explicit ordering request. An affirmative turn requires a matching unexpired persisted review, an unchanged safe basket, a visible total and no existing order. High-value approval requires a separate second review. The commerce service retains authority over all writes. The report strips identifiers from reply text and records transitions, prices and quantities. Receipt checks use the approved basket because the order snapshot does not persist the displayed ETA.

A request can opt out of model use or require the configured model. Neither header lets a client pick a different model. Serving counts travel with search options and are used for both display and cart edits. When a named restaurant cannot be matched, Genie asks for clarification before changing the cart.

## Approval consistency and client contracts

Send a JSON profile to `POST /api/eval/token` on a seeded development server. Each call creates an isolated user and cart and returns only `{"token":"..."}`. The accepted diets are `veg`, `jain`, `eggetarian` and `nonveg`. The following PowerShell checks the current profile without printing the token.

```powershell
$base = 'http://localhost:3000'
$body = @{ diet='nonveg'; allergens=@('peanut'); city='Bengaluru'; budget=1000 } | ConvertTo-Json
$session = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $body
if (-not $session.token) { throw 'Missing token' }
$headers = @{ Authorization = "Bearer $($session.token)" }
Invoke-RestMethod -Uri "$base/api/profile" -Headers $headers | Select-Object diet,allergens,city,budget
Remove-Variable headers,session
```

Use the same Authorization header with a Streamable HTTP client at `/mcp`. [The SDK smoke command](README.md#evaluator-token-and-mcp) exercises all eight tools. A review lasts five minutes. A cart or profile change, another preview, expiry or prior use invalidates it. Up to and including ₹2,000 requires one approval. Above ₹2,000 the first approval returns a fresh confirmation ID for a second, distinct approval.

The MCP route shares the API's bearer and session check. The official SDK exposes the output fields defined in `src/mcp/outputs.ts`. The existing `result` wrapper remains stable. Placement returns either a saved order ID and status or a pending second review with its own ID.

Preview and placement lock the profile and then the cart before updating confirmations. Concurrent previews therefore serialize. Placement takes a shared lock on the current dish and restaurant rows and compares each item, price, quantity and line total with the reviewed version. A price increase on one item and a matching decrease on another leave the total unchanged but invalidate the quote. Both approval stages check availability and eligibility. A conditional update consumes the ID using the database clock after locks are acquired. Rejection rolls back the transaction, including any attempted consumption. The receipt, immutable lines, initial status and cart clear commit together.

## Comparing dishes

The parser processes allergen exclusions before splitting dish names. For two or three subjects, the controller runs a separate authenticated search for each eligible subject with shared profile, spending limit, ETA, rating and spice filters. The controller interleaves ranked results by dish ID, shows one per matching subject first and keeps filters and pagination in conversation state. A missing subject is identified in the answer. Selecting an option still checks the cart version and restaurant. An alternate spelling needs its own response before a search. Names, IDs and prices always come from the catalogue.

## Speech, language and suggestions

The chat bar defaults to `SpeechRecognition` or `webkitSpeechRecognition` and `speechSynthesis`, requesting `en-IN`. Browser speech can use a network service. A final food search is submitted once to the standard chat endpoint with `voiceSearch: true` and no review token. Browser, Gemini and Sarvam transcripts use the same dispatch function. An optional checkbox keeps every transcript in review. Commands and approvals stay editable. **Use draft** fills the composer and the user sends it separately.

The API checks the automatic request before admitting the turn. The automatic path uses the local catalogue planner and limits its MCP client to `view_cart`, `get_menu` and `search_restaurants`. Even if a transcript sounds like a cart edit, the client blocks any write. A new search supersedes an older checkout review. There is no speech-specific order endpoint. The MCP controller still requires cart replacement consent, applies dietary, allergy and budget rules and enforces `preview_order` → unexpired `confirmation_id` → `place_order`. Playback uses the latest assistant text, omits order references and masked locations, and stops when the microphone opens or the tab hides. If synthesis fails, users can read the reply.

Browser failure or missing support allows an explicit new cloud recording. `POST /api/voice/gemini/transcribe` requires an authenticated session, a recognized audio format and matching container signature, and at most 1 MiB. The UI limits capture to 20 seconds. The route sends inline audio with a fixed transcription instruction, structured output, `store: false`, no tools, no cart and no chat history. It accepts only a completed response containing a single transcript field of 1–1,200 characters. The route never invokes the agent, writes chat or saves audio. It blocks redirects, has an 18-second deadline, skips retries and returns sanitized errors. Provider data policies still apply.

`GEMINI_VOICE_ENABLED=true`, `GEMINI_VOICE_MODEL`, a private `GEMINI_API_KEY` or `GOOGLE_API_KEY` and a positive `GEMINI_VOICE_MAX_REQUESTS` are required. The server checks the burst limit per IP and reserves a process attempt before the outbound request. `start:offline` and `start:bounded` both disable cloud voice. For a quick local check run `npm.cmd run build` then `npm.cmd run browser:test -- browser-speech.spec.ts` in PowerShell with seeded development PostgreSQL and Chromium installed. See [voice setup](README.md#voice-ordering).

The separately enabled Sarvam adapter retains `/api/voice/transcribe` for its recording modes. Its playback route compares the requested text with the latest assistant reply in the owner's active thread and strips order references and masked delivery locations before asking Bulbul for a WAV. Sarvam playback requires a separate click when browser synthesis is unavailable.

The controller uses the same whole-message command parser at turn admission and checkout. Only an explicit affirmative can preserve a pending review. Unknown ingredient exclusions trigger clarification. Budget and ingredient filters travel with the cart to the commerce service. A suggestion, transcript or model output cannot supply consent.

The optional backup planner requires server configuration plus the web client's opt-in header. Gemini has a 14-second request deadline even when backup is available. Temporary failures permit one Sarvam chat request with an 11-second deadline. Only one validated search or clarification call is accepted. The controller displays candidates for selection even if the user originally requested an addition. Speech uses an 18-second deadline. The shared server adapter limits attempts per process and per user in one-minute windows, disallows redirects and returns bounded error categories. Limits reset on restart and are independent across replicas.

Suggestions are read-only. The time filter uses Asia/Kolkata and falls back to other eligible cuisines if needed. A query scoped to the current user ranks up to eight delivered dishes by frequency and recency. The agent checks current MCP results from at most three restaurants and respects the existing cart's restaurant. This bounded search can omit an older favourite. Neither the profile's order records nor a prior price become model instructions.


## Deployment and decision boundaries

One long-running Node service serves the production bundle and three HTTP protocols. The chat route opens a loopback SDK connection on the listener's actual port. It forwards the current bearer token to that fixed local address. Client-provided Host headers cannot change that target. Session identity is independent of the optional model. The external route requires authorization and checks browser origins. The production launcher defaults to local planning and supports independent opt-ins for chat and transcription. It still needs PostgreSQL.

1. Read the user's cart and the current conversation. Serialize admission with a short database transaction. Do not hold the transaction open during model work.
2. Handle explicit consent, refusals, order tracking and unambiguous edits in code. Ask one question for an unknown ingredient or ambiguous item. Keep a restrictive budget or allergy across later edits. A failed change leaves the previous basket intact.
3. Use deterministic searches for supported dishes, filters and Hinglish. With a planner enabled, validate its search arguments and merge them with the user's own restrictions. The model never receives approval capabilities. A clarification, timeout or interrupted placement must not trigger an automatic purchase.
4. Recheck at the shared service boundary. A tighter preview updates the cart version when its stored constraints change. Lock profiles before carts and orders during the relevant operations. A failed transaction rolls back the edit.
5. Emit tool progress and the final answer over NDJSON. Authenticated SSE is a separate stream for order progress. Read-only receipt listing also reconciles overdue transitions for the newest twenty orders.

The HTTP layer adds no-store headers to sensitive responses, generic errors for invalid bodies, explicit browser-origin checks for MCP and bounded per-IP request windows on login, signup, chat and profile issuance. Rate limits are in memory and reset on restart. A scaled deployment would need shared counters. The API cannot apply constraints a third-party client never communicates. External clients must pass them through the typed constraints field and ask for consent at each step.

Production startup needs a pre-seeded database. The release command never reads a dataset from ephemeral hosting storage. See [the deployment runbook](docs/RELEASE.md) for the default free host and its cold-start trade-off.

## Search memory and competing edits

An explicit ordinal plus quantity such as “make first 2” is parsed before generic cart edits. The ordinal indexes the latest result list, and the quantity is checked independently (1–20). Editing an existing selection sets its quantity while an explicit add increments it. A different kitchen produces a version-bound switch offer. Accepting a spelling, accepting a restaurant switch and approving an order are separate actions. No model decides any of those permissions.

`src/agent/browse.ts` extracts literal menu terms for provider-free browsing and narrowly scoped recovery after provider failures. `runTurn` combines that result with saved diet, allergies, budget and the current cart. A menu request reads the restaurant with `get_menu` and restricts `search_restaurants` to its ID. Follow-ups can narrow the last result list while its cart version matches. Genie asks when a request depends on missing facts such as calories. A missing dish never authorizes a substitute.

For a change of restaurant, Genie stores a proposed dish, quantity, session, expiry and basket version. Only a separate switch action can use this offer. External MCP clients can explicitly request the same edit with a version. They must obtain permission to discard the previous cart. The transaction locks the owner’s cart and validates the replacement including price, restrictions, availability and city before deleting old lines. Failure rolls back. The switch has no placement authority. A successful change still needs a new preview and later approval.

## Revision proof

The developer reported the following Render snapshot for `169116c` with `ok=true`, 120 restaurants, 3,000 dishes, 6 cities and `model_enabled=false`. A Cloudflare human verification page prevented an independent public browser check. The snapshot predates the changes below.

At build time `vite.config.ts` stamps the static page in a `twiggy-revision` meta tag. At runtime `src/server-pg.ts` independently reports the revision through `/api/ready`. Both use `shortRevision` in `src/revision.ts`, which accepts only a 40-character hexadecimal `RENDER_GIT_COMMIT` and returns seven lowercase characters. A missing or invalid value yields a null API revision and an unversioned page with a **Build details** link. The footer reads the build stamp. No environment dump, branch name, deployment token or private URL is exposed.

`scripts/remote-client.ts` checks the static page against the API and the operator's expected Git commit. For remote `release:proof` the expected revision is mandatory. The check uses anonymous reads and detects a stale build or a verification page before a test creates accounts. A short SHA identifies a release for debugging. It cannot certify the source, CDN contents or a successful model response. The readiness counts reflect the database attached to that running instance.

## Runtime evidence

`scripts/start-production.mjs` loads private server settings before the compiled imports and disables Sarvam. `start:offline` forces all server providers off for its process, even if keys are present. `start:bounded` refuses incomplete chat credentials and turns off cloud audio. Each mode serves the same UI and MCP service. `scripts/check-modes.mjs` checks the compiled launchers through ephemeral loopback listeners with dummy settings and GET requests only.

Chat uses `TWIGGY_ENABLE_GEMINI=true`, `GEMINI_MODEL` and `GEMINI_MAX_REQUESTS`. Transcription independently uses `GEMINI_VOICE_ENABLED=true`, `GEMINI_VOICE_MODEL` and `GEMINI_VOICE_MAX_REQUESTS`. Each reads `GEMINI_API_KEY` first and otherwise `GOOGLE_API_KEY`. Set just one. Both paths require explicit model names and a positive 1–99999 attempt limit without leading zeros. `TWIGGY_NO_MODEL=1` blocks all Google paths, including Live. Each process reserves before dispatch, counts failed attempts and never retries a provider call. The two counters are independent and shared across users in that process. New processes and restarts have fresh allowances. Use account-level controls for financial limits.

For a clear selection, edit, correction, approval, tracking request, supported direct search or automatic voice browse, the controller can act without an LLM. For remaining supported free-form turns, `planner.ts` sends city, the redacted request and up to three truncated recent requests. It accepts one validated search or asks a question. A proposed add must use terms present in both the request and the selected menu item. Otherwise Genie shows choices. Neither the model nor the browser receives an MCP checkout capability in the chat flow. A 14-second SDK deadline, rate limit or provider failure can fall back to a safe literal browse. Unknown ingredients, ambiguous edits and checkout never become fallback writes. Browser speech uses a separate 18-second cloud deadline only after a new, deliberate recording. It can deliver a transcript, never an order.

`/api/ready` reports the short Render revision, `model_enabled` and the app's chat allowance. `/api/voice/status` reports availability for recorded clips. Neither checks external quota or local microphone support. The UI reports attempts and measured tokens for the current turn. A trace with zero model attempts still shows actual MCP calls. The independent release client explicitly opts out of model use. CI runs without private provider keys.

## Single-turn Google Live voice

Voice is an optional input and output layer. Browser Web Speech, recorded clips and these two streams have distinct controls. The Live connection carries no MCP tools. The controller and commerce API remain responsible for every cart mutation and checkout decision.

1. `src/web/live-audio.ts` requests a ticket with a bearer-authenticated same-origin POST to `/api/voice/live/ticket`. The first frame on `/api/voice/live` carries this single-use, 15-second ticket. The server checks the exact browser origin, session expiry and owner in PostgreSQL. It admits at most one active stream per owner. The browser never receives a Google key.
2. `src/live-voice.ts` opens a server-side Google `BidiGenerateContent` WebSocket with a fixed model after validation. It reserves the per-model allowance before dispatch. A closed, rejected or timed-out stream cannot initiate a second request. Errors are reduced to known categories. Status and logs contain no transcript or credential.
3. For captions, `public/live-pcm.js` converts Web Audio samples into 100 ms mono PCM16 frames at 16 kHz. Manual speech boundaries define one turn with a 20-second input limit. The server accumulates finalized verbatim segments. An interim guess cannot become a command. Only a completed final transcript can reach `VoiceDialog`. The existing automatic search gate and server-side read-only MCP client apply. Edits and approvals require the regular draft flow.
4. For playback the server matches the request to the owner's latest active assistant message and reconstructs a readout from validated choices. It excludes free text, restaurant descriptions, address, review identifiers and prior turns. At most 30 seconds of mono 24 kHz PCM reach Web Audio. Generated speech has no effect on state. The on-screen result cards and order preview remain authoritative.

The app targets a single Render web service. Ticket redemption and process limits are in memory. A restart discards tickets and resets allowances. Horizontal scaling would require shared atomic ticket and budget storage or session affinity plus a shared quota service. Browser-to-server connections require WebSocket upgrades on the same host and port as HTTPS. Set `TWIGGY_ENABLE_LIVE=true`, a server key and one or both positive caps in the README. `TWIGGY_NO_MODEL=1` always wins. The status probe `GET /api/voice/live/status` reveals only the application's Live counters. Standard evals bypass this layer.
