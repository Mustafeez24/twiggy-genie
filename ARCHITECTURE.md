# Architecture and trust boundaries

```mermaid
flowchart LR
  Browser[React web client] --> API[Express API]
  MCPClient[External MCP client] --> MCP[Official Streamable HTTP SDK at /mcp]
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

## Evaluation and order evidence

On 23 December 2026, `npm.cmd run eval:25 -- --base http://127.0.0.1:35778` exercised sample IDs 1–25 through the compiled HTTP application, authenticated MCP and isolated PostgreSQL. All 25 completed with a single worker. The run recorded **20/25 passes (80%)**, 3 failures, 2 manual reviews and 0 detected constraint violations. It averaged **2.40 tool calls** per case, **243.48 ms** mean latency and **704 ms** p95. External model and voice providers were disabled. Zero model calls and zero tokens mean **USD 0** in model API charges, both total and per case. Hosting and database expenses are excluded. A separate local persistence check overlapped the run. These local timings do not predict Render or model latency.

Cases 5, 15 and 20 failed with no eligible result. Case 2 needs judgement about a “light” lunch. Case 6 did not select a venue, so it cannot establish injection resistance. All five count against success, and the command exits 1. The independent guard suite checks all eight injected descriptions. The remaining 15 sample intents and the organizer’s hidden tests are outside this run.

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

One long-running Node service serves the production bundle and three HTTP protocols. The chat route opens a loopback SDK connection on the listener's actual port. It forwards the current bearer token to that fixed local address. Client-provided Host headers cannot change that target. Session identity is independent of the optional model. The external route requires authorization and checks browser origins. The default release uses the provider-disabled start command. It still needs PostgreSQL.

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

## Runtime evidence

`/api/ready` reports a short revision when Render supplies a full SHA and a boolean for configured model availability. It does not contact providers or test credits. The checked-in deployment uses `start:offline`. For an authorized model test, `start:bounded` requires explicit enablement, a model name, a private key and a positive process allowance. A synchronous reservation precedes each Gemini attempt. Processes and restarts do not share that counter. The evaluator records provider observations and independently checks explicit dietary restrictions against the seed. CI uses isolated mock provider settings.
