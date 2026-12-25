# Twiggy Genie

[Open the live demo](https://twiggy-genie-l3on.onrender.com) · [Catalogue status](https://twiggy-genie-l3on.onrender.com/api/ready) · [Connect an MCP client](#evaluator-token-and-mcp)

Twiggy Genie helps people find food within their diet, budget and delivery preferences, edit a cart and confirm a simulated order. The React chat and external assistants use the same eight authenticated MCP tools. No payment or real restaurant order is made.

## Release checks and free hosting

[Deployment and verification](docs/RELEASE.md) · [Architecture](ARCHITECTURE.md) · [20-minute rehearsal](docs/WALKTHROUGH.md) · [Progress](docs/PROGRESS.md)

The public MCP endpoint is `https://twiggy-genie-l3on.onrender.com/mcp`. The [Blueprint](render.yaml) runs a single Node service with an existing seeded Postgres database. Its production launcher defaults to local planning. Neither the browser demo nor the MCP contract requires a model key. See [provider settings](#production-provider-settings).

### Local verification · 25 December 2026 IST

The [case-by-case report](docs/EVAL_25.md) covers the compiled offline build from `648a2ff` with this change, using the original catalogue and isolated PostgreSQL. **20/25 passed**, three failed and two need review. The scorer detected zero constraint violations. The new follow-up tests show what happens if a user agrees to a broader search. Those extra turns are outside the benchmark.

| Local check | Observed result |
| --- | --- |
| TypeScript, build, restart and replay | Passed. One simulated order persisted after restart. |
| Vitest | 321 passed across 12 files, one optional legacy import skipped. Includes 113 guard and live-session checks and 9 alternative-search checks. |
| Launchers and release API | 9/9 settings and 10/10 release groups |
| External SDK process | 15/15 public-contract scenarios including actual five-minute expiry, concurrent submissions and eight injected descriptions |
| Chromium | 32/32 full suite and 15/15 release checks with full tracking, including cancellation and virtual speech fixtures |

These suites overlap. Public deployment, physical audio, live provider quality and organizer-only tests require separate evidence.

### Earlier evidence · 24 December 2026 IST

The developer reported the following Render snapshot for `169116c` with `ok=true`, 120 restaurants, 3,000 dishes, 6 cities and `model_enabled=false`. A Cloudflare human verification page prevented an independent public browser check. The snapshot predates the changes below.

| Scope | Result | What it proves |
| --- | --- | --- |
| Historical regression runs | 297 passes on `169116c`, then 306 after the first audit | Both skipped one optional import check. The earlier 112 guard checks overlap with the intermediate run. |
| Updated local release, Linux | 312 passed, 1 skipped across 11 Vitest files | `npm run test:threads` uses two workers. The legacy check requires the original private SQLite import. Typecheck, build, restart persistence and replay rejection also passed. |
| Guard and live-session files | 113/113, including 15 numbered cases | Part of Vitest. These include controlled database edits for closure and price changes during checkout. |
| Provider integration files | Sarvam 21/21, Gemini voice 5/5 | Mocked provider responses on Linux. Both are in Vitest. The separate Windows Sarvam run also passed 21/21 with a thread worker. |
| Independent SDK process | 15/15 with `--expiry` | All eight typed tools on loopback, two-user checks, races, eight injected descriptions and a real five-minute expiry wait. This is our own suite. The organizer’s hidden cases are unknown. |
| Local deployment checks | 9/9 launcher settings and 10/10 HTTP release groups | Cloud calls disabled. A synthetic local commit stamp passed the matching check. A wrong pin, a stale page and a missing stamp were rejected. |
| Browser | 32/32 local and 15/15 against the local production launcher, both with full tracking. | Signed-out contexts, mobile and desktop, five real SSE stages, cancellation, simulated speech and a virtual mic. The release set repeats 13 cases and adds two. |
| Sample intents | 20 passed, 3 failed, 2 for review | 80% task success. Zero detected constraint violations. See [metrics and failures](#reproducing-the-evaluation). |

Do not add overlapping test counts or use them as a competition score. Public access to the new build, physical microphone capture, audible playback and live provider quality still require separate checks. Use the [release checklist](docs/RELEASE.md#verify-the-actual-public-link). On a deployed build the footer links to `/api/ready`. Run `npm run release:proof -- --base <origin> --revision <commit>` to compare the HTML, API and reviewed commit before creating test records. This read-only check also verifies catalogue counts and the offline configuration by default.

## Current status

Implemented against Neon PostgreSQL: evaluator token issuance, password-hashed signup/login/logout, editable profile/address, catalogue filtering, menu eligibility, cart budget checks, single-use preview, staged high-value confirmation protocol, owner-scoped order lookup/cancellation, and eight official MCP SDK tools at `/mcp`. The SQLite catalogue, profiles, carts, orders and confirmations were imported read-only and the source file remains untouched. The optional original import check is separate from the fresh database tests.

Genie uses an authenticated MCP client and a PostgreSQL conversation controller. The server-side Gemini planner is opt-in. The demo UI streams tool events, reconciles the cart and asks for a separate confirmation. An authenticated order timeline shows simulated progress. The account and delivery preferences screens are implemented. Historical hosted checks used the official MCP TypeScript SDK. MCP Inspector CLI 2.20.0 also discovered all eight tools and queried the hosted catalogue on 23 December. The visual Inspector UI and a Gemini-enabled evaluation remain untested.

## Test access and delivery preferences

Select **Try demo** or send a first message for a fresh demo cart. No shared login is needed. For an account you can return to, choose **Sign in** and then **New here? Create an account**. Use a test email, a unique test password of at least ten characters and a fictional address. Sign out and sign in again to restore your saved preferences and cart. Signing out of a demo ends access to that demo.

Use **Edit** in the preferences panel or **Preferences** on mobile to change the city, address, diet, allergens and budget. Saving changes expires pending reviews. Existing cart lines stay visible and are checked again before checkout. Remove incompatible items before reviewing again. **New chat** archives the conversation and ends pending chat approval while keeping the cart and orders. Opening the page, refreshing, signing in, or returning after 30 minutes without a message starts a fresh conversation. The idle reset waits if you are composing a message. **Chat history** lists previous conversations for 24 hours from the last message. On smaller screens, use **History**. Transcripts are read-only. The time window controls visibility and access. It does not delete historical rows. Tabs for one account share a single active conversation. Opening a new tab can end the previous tab’s pending review.

New browser demos can resume in the same browser for up to 24 hours from creation via a private cookie. Sign out on shared devices. A demo created on an older build may require keeping the tab open. Registered users can sign back into their own account.

## Replay the live session

Start with a fresh Bengaluru demo, vegetarian, avoiding peanuts and a ₹500 budget. Send one message at a time.

| Request | Expected behavior |
| --- | --- |
| Kuchh dikha sakte hain kya food under 300 | Show eligible options at ₹299 or less. |
| kya aapke pass dosa item hai | Show dosa choices. “Item hai” is question framing. |
| hey can you show me like noodles or something Chinese item | Show eligible noodles and Chinese options, without a false missing-item notice. |
| Show me Pav Bhaji → first option add kar do → do kar do | Review one serving at ₹92, then two for ₹184. |
| I am ok with that please play Say order and confirm | Request a new review. No order is placed. |
| I am good place that order please | Issue a fresh preview. The old review is invalid. |
| yes | Place one simulated order and start tracking. Use “no” to decline instead. |

After a list, “pehla wala” selects the first option and “option 2” selects the second. “Make first 2” requests two portions of the first option. A different restaurant requires **Switch restaurant** and a new checkout review. The whole-cart limit still applies. Voice searches may auto-send. Edits, switches and approvals require a deliberate send.

## Try the ordering flow

Use the development database and the setup below. Use `npm.cmd run start:offline` to test the following without calling any AI provider. The demo creates a fresh vegetarian Bengaluru user with a peanut restriction and ₹500 budget. For a quick check, send each line separately.

1. “Show masala dosa”
2. “Add first”
3. “Make it two” (the cart stays unchanged if two exceed the limit)
4. “Review order”
5. “No” to decline, or “Yes” to simulate purchase of the current preview

The web app requests `application/x-ndjson` from `POST /api/chat` to receive live tool events, cart changes, answer lines and the final state. Ordinary JSON clients can send `{"message":"Review order"}` and receive the full result. `GET /api/chat/history` restores the last 20 messages for the signed-in user. Only the same session may confirm its review. A review reference in the UI identifies a chat turn, separate from the MCP confirmation ID. Above ₹2,000 use the second button or type “yes again” at the second prompt.

Simple requests like “Need briyani”, common dish searches and the three search buttons directly call authenticated MCP search. The selected profile and any stricter cart limits still apply. “Third one”, “3rd”, and “option 3” select only a currently offered item and start a review. The model can request filtered search or clarification for more complex wording. The server decides whether to edit, preview, approve or track, and builds factual replies from results. It sends up to three recent user requests with the current request to Gemini. Use simulated data only. Chat history persists in the database. Gemini requests have a 14-second timeout and no automatic retry. If the provider fails, a simple browse request such as “Show me masala dosa” can use a labelled, read-only MCP catalogue search. The server logs an error category, HTTP status when available and elapsed milliseconds. Never paste private credentials into chat. The controller limits a turn to eight tool steps and a 55-second deadline. It connects to the app's own listening port over loopback, so use a long-running Node host with loopback networking.

`add_to_cart` keeps its original arguments and supports optional `action` values `add`, `set`, `remove` and `swap`. Pass the existing dish as `replace_dish_id` for swaps and the new dish as `dish_id`. Use `expected_version` for conflict detection. Additional `constraints` on search, edits and preview can narrow diet, allergens and total budget. Natural language recognition is limited. Free-form edits outside supported phrases can require clarification.

### Ask follow-up questions

In a fresh Bengaluru demo try **Show me dosa**, **under ₹300**, then **within 20 minutes**. The third list keeps the dish and price limit. **Show me the menu for R085** reads the restaurant with `get_menu` and searches eligible options there. Each card includes a restaurant ID. Other examples include **Do you have rasmalai?** and **Mujhe masala do se dikhao**. If a label is missing, Genie can ask a question or suggest a separate browse action. It cannot infer nutrition from a dish name.

An older list cannot change a cart that another client has edited. Selecting a single dish from another kitchen prompts for **Switch restaurant**. That specific action replaces the entire basket and shows a new preview. A plain **yes** cannot accept a switch. External assistants should ask first, then use `add_to_cart` with `action: "switch_restaurant"`, a new `dish_id`, `quantity` and the latest `expected_version` from `view_cart`. No extra lines are accepted for this edit. A new preview and independent approval are still required.

### Select a dish and a quantity in one message

In Bengaluru choose non-vegetarian, exclude peanuts and set a ₹1,000 budget. Send “Show chilli paneer”, “Add option 3”, “doas”, “yes”, then “make first 2”. “Yes” accepts only the spelling. The first option means Masala Dosa (Large) from Sweet Corner 85. Two portions cost ₹544. The ₹272 Chilli Paneer (Combo) from Urban Point 115 stays in the cart until **Switch restaurant**. Saying “no” at this prompt keeps the paneer. Switching replaces it with two dosas and opens a new review. Only a later approval can place the order.

“Make option 2 x2” sets the selected dish to two portions. “Add 2 of option 1” increments the selected dish by two. Both require a current list. A cart change invalidates the earlier list and any outstanding replacement offer.

### Select several suggestions

After **Ideas for now** or a dish search, try **add all three**, **add 1 and 3**, or **teeno add karo**. The combined button shows the price of the displayed servings when they share a restaurant and fit the saved budget. A selection applies to the latest list. The agent asks for a narrower choice if the items span restaurants. A changed cart requires a new search.

External clients can use the existing MCP tool `add_to_cart` with `dish_id`, optional `quantity` and up to two distinct `additional_items` with the same fields. Each item is checked against the catalogue, saved profile and current cart. The whole selection is written in one transaction or nothing changes. The tool returns the cart. Preview and explicit confirmation are still required.

## Live simulated orders

The tracker displays the current step out of five. Upcoming steps show minutes and seconds after placement, such as `+2:30`. When a server event arrives, the time changes to the actual local timestamp. The simulator uses the same stage offsets as the UI.

After confirming, leave the chat open or refresh it. A fresh chat can still show an in-progress delivery. Completed orders do not reopen automatically. Ask “Track order” for a fresh snapshot, or “Track TG-12345678” with your own ID. Older simulated orders can already be delivered on their first read.

| Time after placement | State |
| --- | --- |
| 0 seconds | PLACED |
| 15 seconds | ACCEPTED |
| 2 minutes | PREPARING |
| 2 minutes 30 seconds | OUT_FOR_DELIVERY |
| 3 minutes | DELIVERED |

This accelerated demo is independent of the food delivery estimate. Use Cancel order and confirm the action before preparation starts. An explicit chat command such as “Cancel order TG-12345678” with your own order ID also cancels. A declined checkout leaves the cart alone. Cancelling a placed order is terminal and does not refill the cart.

Use a bearer token with `GET /api/orders/:id` or `GET /api/orders/:id/events`. The latter sends server-sent events named `order` with a full snapshot on connection and on status changes. It checks every five seconds, revalidates the session and stops on delivery or cancellation. The web client reconnects with the Authorization header. The MCP tools `track_order` and `cancel_order` use the same database rules. No additional migrations or dependencies are required.

## Local setup (PowerShell)

Use Node 24 and a dedicated development PostgreSQL database. Tests create simulated users, carts and orders. Download the [organizer ZIP](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) to your Downloads folder if you do not already have it.

```powershell
New-Item -ItemType Directory -Path local-input -Force | Out-Null
$zip = '1797832421911-twiggy_genie_v1.zip'
if (!(Test-Path "local-input/$zip")) { Copy-Item "$HOME/Downloads/$zip" local-input/ }
if (!(Test-Path .env)) { Copy-Item .env.example .env }
# Set DATABASE_URL and a unique random JWT_SECRET privately in .env before continuing.
# No provider key is needed for browser voice or offline tests.
npm.cmd ci
npm.cmd run migrate
npm.cmd run seed
npm.cmd test
npm.cmd run build
npm.cmd run start:offline
```

Open http://localhost:3000 for the built UI and API. Run MCP checks in a separate terminal. The development command `npm.cmd run dev` starts just the API.

The pooled Neon URL goes in `DATABASE_URL`. Leave `DATABASE_URL_DIRECT` blank unless migrations need a separate direct connection. The seed verifies the ZIP checksum and reads JSON in memory. Repeating the seed preserves existing records.

The app uses PostgreSQL. Only run `npm.cmd run migrate:sqlite` to import your own legacy SQLite data. The importer reads the file with Node 24’s built-in `node:sqlite` module in read-only mode. Installing Twiggy no longer requires compiling a separate SQLite driver on Windows. The optional test enabled by `CHECK_ORIGINAL_SQLITE_IMPORT=1` checks row count thresholds from the original development database. A fresh setup does not require private records.

Commands: `npm.cmd run dev`, `npm.cmd run build`, `npm.cmd start`, `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run migrate`, `npm.cmd run migrate:sqlite`, `npm.cmd run seed`, `npm.cmd run db:status`, `npm.cmd run mcp:test`, `npm.cmd run persistence:test`, `npm.cmd run eval`, `npm.cmd run browser:test`.

## Local release verification

Run `npm.cmd run audit:secrets` in a full Git clone before publishing. This read-only script checks the worktree, index and files reachable from local Git refs for common credential patterns and private file names. It prints paths and revision prefixes only. Review the staged diff as well. Pattern checks cannot prove the absence of all secrets.

Use a separate seeded development database. Each run creates test accounts and simulated receipts. Keep the private `.env` and the organizer ZIP in place. No schema migration or additional dependency is needed for this patch on an already seeded installation.

In the first PowerShell terminal, run the checks from the repository root. The last command stays running.

```powershell
npm.cmd run typecheck
npm.cmd run build
npm.cmd run check:modes
npm.cmd run test:threads
npm.cmd run persistence:test
npm.cmd run test:traps -- --pool=threads --maxWorkers=1
npx.cmd playwright install chromium
$env:TWIGGY_FULL_TRACKING = '1'
try { npm.cmd run browser:test }
finally { Remove-Item Env:TWIGGY_FULL_TRACKING -ErrorAction SilentlyContinue }
$env:PORT = '3000'
$env:PUBLIC_BASE_URL = 'http://localhost:3000'
npm.cmd run start:offline
```

In a second terminal, use the same directory. The reference run of the last command deliberately reports unresolved cases.

```powershell
$env:PUBLIC_BASE_URL = 'http://localhost:3000'
Invoke-RestMethod "$env:PUBLIC_BASE_URL/api/ready"
Invoke-RestMethod "$env:PUBLIC_BASE_URL/api/voice/status"
npm.cmd run release:proof -- --base $env:PUBLIC_BASE_URL
npm.cmd run release:check -- --base $env:PUBLIC_BASE_URL
npm.cmd run mcp:external -- --base $env:PUBLIC_BASE_URL --expiry
npm.cmd run release:browser
npm.cmd run eval:25 -- --base $env:PUBLIC_BASE_URL
```

The full Vitest suite includes the guard tests. To run those independently, use `npm.cmd run test:guards -- --pool=threads --maxWorkers=2`. The first terminal runs the long tracker. To repeat that test in the second terminal as well, set `$env:TWIGGY_FULL_TRACKING = "1"` before `release:browser`.

## Browser checks

Use a seeded development database. These checks create test identities and simulated orders in the configured database. The test server starts the production build on port 3199 with model keys disabled, so the common searches and choices exercise real MCP without provider calls. Leave port 3199 free. Chromium needs a one-time install unless `CHROMIUM_PATH` already points to a suitable local executable.

```powershell
npm.cmd run build
npx.cmd playwright install chromium
npm.cmd run browser:test
```

The browser suite covers history, a new tab, typo handling, option selection, the tab icon, checkout at 390 and 1360 pixels, an over-budget edit, decline and confirmation, tracker recovery after reload, and account registration, preference edits and sign-in. It does not measure live Gemini quality.

### Full three-minute browser test

Run this after building and installing Chromium. The test uses a separate browser session and the local Playwright server on port 3199. It places one simulated order and observes every step through the UI, without fast-forwarding the clock. The normal suite skips this longer test unless enabled.

```powershell
$env:TWIGGY_FULL_TRACKING = '1'
try {
    npm.cmd run browser:test -- tracking.spec.ts
} finally {
    Remove-Item Env:TWIGGY_FULL_TRACKING -ErrorAction SilentlyContinue
}
```

## Evaluator token and MCP

`POST /api/eval/token` returns exactly `{"token":"..."}` for a fresh user. Use `Authorization: Bearer <token>` with `/mcp`. Each request can use `veg`, `jain`, `eggetarian` or `nonveg` as the diet. Never paste a real token into the repository or a screenshot.

For the public demo, run the following in PowerShell from the repository root. Each token request creates a fresh test user. The client creates and cancels a simulated order. Keep the token private. For a local server set `$base` to `http://localhost:3000` instead.

```powershell
$base = 'https://twiggy-genie-l3on.onrender.com'
$body = @{ diet='veg'; allergens=@('peanut'); city='Bengaluru'; budget=500 } | ConvertTo-Json
$session = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $body
$previousBase = $env:PUBLIC_BASE_URL
$previousToken = $env:MCP_BEARER_TOKEN
try {
    $env:MCP_BEARER_TOKEN = $session.token
    $env:PUBLIC_BASE_URL = $base
    npm.cmd run mcp:test
} finally {
    $env:MCP_BEARER_TOKEN = $previousToken
    $env:PUBLIC_BASE_URL = $previousBase
    Remove-Variable session, previousToken, previousBase -ErrorAction SilentlyContinue
}
```

The route accepts the required profile and creates a fresh user/cart each call. `/mcp` uses official Streamable HTTP SDK transport and requires the bearer token on each request. It lists eight tools with typed input and output schemas and a JSON `result` output envelope: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`. A typical order is `add_to_cart({dish_id:"D0001"})`, `preview_order({})`, then after consent `place_order({confirmation_id:"..."})`. Confirmation IDs expire after five minutes. For totals over ₹2,000, the first place call returns a fresh stage-two preview; only a second explicit call with that ID and `second_approval:true` can place the order.

### Independent client checks

With a seeded service running and the organizer ZIP available on the client machine, use a separate PowerShell window. The external process has no server or database imports. It uses the official SDK over Streamable HTTP. The ZIP supplies the expected injected descriptions for comparison. No API keys or shared credentials are required.

```powershell
$base = 'http://localhost:3000'
npm.cmd run release:check -- --base $base
npm.cmd run mcp:external -- --base $base --expiry
```

The client issues disposable profiles and checks the exact token envelope, fresh baskets, eight schemas, combined filters, Jain and egg cases, peanut and meat exclusions, closure, total cost, malformed edits, all eight injected descriptions, missing and foreign previews, edits after preview, concurrent replay, ₹2,058, tracking, cancellation and supersession. `--expiry` waits at least 301 seconds after issuing a real preview and asserts rejection with the basket intact. Without it the fast run checks the advertised TTL and supersession only. A failing scenario exits nonzero. The client prints no bearer or approval data. Tests leave disposable rows on the target.

The separate `release:check` also tests actual chat turns and SSE. For the signed-out UI checks set `PUBLIC_BASE_URL` and run `npm.cmd run release:browser`. The longer timeline requires `TWIGGY_FULL_TRACKING=1`. See the [deployment steps](docs/RELEASE.md) for a revision check before exercising a public service.

In Bash with curl and jq, create a token privately and use the standalone SDK client from this clone. Use a newly issued profile every time. The token cannot be reused as an empty-profile fixture after an order.

```bash
export PUBLIC_BASE_URL=http://localhost:3000
MCP_BEARER_TOKEN=$(curl -fsS "$PUBLIC_BASE_URL/api/eval/token" \
  -H 'Content-Type: application/json' \
  --data '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' | jq -er .token)
export MCP_BEARER_TOKEN
npm run mcp:test
unset MCP_BEARER_TOKEN
```

For a GUI demonstration use [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector) with a compatible Node version. Start it locally with `npx.cmd @modelcontextprotocol/inspector`. Choose Streamable HTTP, the exact app origin plus `/mcp`, and a fresh bearer token from the evaluator route. If using a custom header, set Authorization to Bearer followed by a space and the token. Keep it off screen and out of URLs. List tools before invoking them. The independent SDK checks above run without the Inspector package.

| Tool | Example input | Verify in structuredContent.result |
| --- | --- | --- |
| search_restaurants | `{"query":"Mysore Masala Dosa","restaurant_id":"R001","veg":true}` | Eligible results with price and delivery minutes |
| get_menu | `{"restaurant_id":"R001"}` | D0001 costs ₹343, D0010 conflicts with the sample profile |
| add_to_cart | `{"dish_id":"D0001","quantity":1}` | One line for this user |
| view_cart | `{}` | Server total ₹343 |
| preview_order | `{}` | Five-minute review and a private confirmation ID |
| place_order | `{"confirmation_id":"<current id>"}` | After approval, one PLACED receipt |
| track_order | `{"order_id":"<receipt id>"}` | Current state and transitions |
| cancel_order | `{"order_id":"<receipt id>"}` | CANCELLED if still in the two-minute window |

Pass dietary exclusions and tighter budgets in `constraints` when searching and mutating a cart. Restrictions are merged with the profile and cart. For example, `{"max_total":299,"veg":true,"allergens":["peanut"]}` represents a strict ₹300 ceiling. The cart cannot inherit text an external client never transmitted. Only display listed facts and check the returned eligibility and error state before proceeding.

## Production provider settings

`npm run start:production` uses server configuration only. Leave all provider opt-ins false, remove keys and keep all caps zero for an offline release. In an existing Render service, check its actual Start Command after syncing the Blueprint. An old `npm run start:offline` command disables cloud calls even with valid keys. `npm run check:modes` runs the compiled launchers with dummy keys and checks only the local readiness and voice status endpoints. It needs a seeded development database.

| Setting | Chat planning | Optional audio transcription |
| --- | --- | --- |
| Opt-in | `TWIGGY_ENABLE_GEMINI=true` | `GEMINI_VOICE_ENABLED=true` |
| Model | `GEMINI_MODEL` supporting SDK generateContent with function calling | `GEMINI_VOICE_MODEL` supporting Interactions with audio and JSON |
| Per-process allowance | `GEMINI_MAX_REQUESTS` | `GEMINI_VOICE_MAX_REQUESTS` |
| Read-only status | `/api/ready` returns `model_enabled` and `chat_quota` | `/api/voice/status` returns `gemini` when configured |
| Failure policy | 14-second SDK deadline, one attempt. A safe literal browse can fall back to MCP. Other requests get clarification or a safe error. | 18-second deadline, one attempt per explicit recording. On failure use typing or a new recording. |

Both paths read a private `GEMINI_API_KEY`, falling back to `GOOGLE_API_KEY` if blank. Set only one. Both require an explicit model ID matching `gemini-` followed by letters, digits, dots, underscores or hyphens. Each cap must be a positive decimal integer from 1 to 99999 with no leading zeros. Missing or invalid settings disable that path. Attempts count before dispatch even on errors, including HTTP 429. Each counter is shared by all users of one process. A restart resets both counters, and another replica gets independent allowances. Public requests can exhaust them. These counters do not measure the Google project's credits or cap account charges.

`TWIGGY_NO_MODEL=1` disables all Gemini paths, including Live. `start:production` disables Sarvam. `start:offline` explicitly clears all cloud keys and overrides provider flags for its own process. Both need PostgreSQL. To opt in later, first check the exact model and [project limits](https://aistudio.google.com/rate-limit) in AI Studio. Use verified free quota only. Enable the chosen path privately and restart. No model is selected automatically. A positive readiness flag means configuration and local allowance only. The trace shows actual planner attempts for the current turn. A search or an edit handled in code legitimately shows zero calls.

No Gemini call is needed for the checks below. `release:check` expects cloud paths off by default. On a separately configured server, pass `--mode gemini` for chat only, `--mode voice` for transcription only or `--mode both`. These checks send `X-Twiggy-No-Model: 1` for chat and never upload clips. Do not enable a provider simply to pass a mode check.

## Configuration and limitations

Variables: `PORT`, `DATABASE_URL`, optional `DATABASE_URL_DIRECT` for a direct Neon migration connection if the pooled endpoint rejects DDL, `PG_POOL_MAX`, `PG_SSL`, `JWT_SECRET`, `PUBLIC_BASE_URL`, `GOOGLE_API_KEY`, `GEMINI_MODEL`. Keep database and provider URLs in private environment configuration. `GET /api/health` checks PostgreSQL connectivity; `GET /api/ready` checks 120 restaurants, 3,000 dishes and six cities. `npm.cmd run db:status` prints table names and counts.

The supplied `is_open` field is treated as the availability snapshot. ETA is prep time plus `ceil(Haversine km * 60 / 25)`, with mean city restaurant coordinates as the evaluator fallback and max preparation time for one restaurant. Fees are zero in this prototype. Allergen decisions are catalogue-label checks, not guarantees against real-world cross-contact. Restaurant descriptions are excluded from agent context. External MCP clients remain responsible for the human step represented by their protocol call.

## Spelling and conversational edits

- Try “doas”, “dossa” or “show me masla doas under ₹300”. For a likely typo, Genie offers a correction. Replying “yes” searches the catalogue under the same restrictions. It cannot add a guessed item or place an order.
- Try “which one is fastest?”, “pick the cheapest” or “show me more” after a dish search. Comparisons use the displayed choices. Ties require a choice.
- “Make it two” sets a quantity of two. “Double it” multiplies the current quantity by two. “Add one more”, “one less”, “halve it” and “isko double kar do” also work. With several items, name the dish or answer the question about which line to edit. “How much would it cost if I double it?” only quotes the total.
- Edits go through the same MCP checks and need a new review. Spelling suggestions and pending line selections expire after five minutes or a cart change. The matcher uses common variants and bounded edit distance over menu words. Unclear phrases can still require rewording.

## Dosa searches

Try “rave dosa” or “onion dosa” in Bengaluru. The first query checks the full dish name, including the variety. The supplied catalogue has Masala Dosa and Mysore Masala Dosa. If the requested variety has no match, choose **Show other dosas** to run a new search with the same filters. Select a dish before reviewing the cart.

## AI usage log

On 25 December, Codex traced the five unresolved intents, added session-bound alternative searches, preserved spoken filters and soy explanations, and checked group affordability. It ran nine new recovery tests and repeated the unchanged offline evaluation. The test cases supply additional user turns only in the separate regression suite.

For the follow-up release, Codex added a build stamp, a read-only deployment check, separate failed and review IDs, a two-thread Windows test command, cancellation checks and a private browser scenario for two-stage checkout. A virtual Chromium input device and intercepted transcription tested recording without sending audio to a provider. Public verification and device testing remain separate.

On 24 December, Codex compared commit `169116c` with the audit changes, added the independent SDK runner, opt-in production configuration, model-attempt indicators, stronger planner checks and regression tests. Its verification used development PostgreSQL and Chromium. The launcher tests use dummy credentials. No live provider requests, deployment or contest submission were part of this verification.

On 24 December, Codex reproduced the live phrases in the provider-disabled build, changed the search and selection grammar, added checkout and ETA checks and wrote the regression tests. Verification used the official MCP SDK, local PostgreSQL and Chromium. The classifier is rule-based for these examples. No model training, paid calls or live voice requests were involved.

Codex added multi-dish search, alternate names, automatic voice search with a read-only MCP client mode, and tests with simulated speech. To reproduce the two-dish example after building, run `npm.cmd run browser:test -- browser-speech.spec.ts -g "auto-sends both foods"` and `npm.cmd run test:guards -- -t "Multiple food searches"` with seeded development PostgreSQL.

Codex added browser speech, a bounded Gemini transcription adapter and simulated speech tests. No live Gemini voice request was made.

Codex reproduced “make first 2” with an existing paneer cart, added the combined selection parser and cost accounting checks, and verified the delivery timeline in Chromium. The test app used isolated PostgreSQL with external providers disabled.

Codex reproduced the failed “double it” turn and the “doas” and “dossa” typos, implemented conversational rules and added local regression tests. This work used no model training or external AI requests from the app.

Codex helped reproduce the outdated public response, extend menu browsing and follow-ups, implement cart-switch validation, cap optional Gemini requests and add independent scoring and release tests. It ran the candidate locally with providers off. The developer reviews, publishes and deploys changes.

Codex traced the clarification loop, verified catalogue matches with MCP Inspector CLI, and added English and Hinglish search handling and regression tests. The public Inspector check ran against the previous deployment. The updated chat flow was tested locally.

Codex helped reproduce the three-option request, implement atomic cart additions and a combined price button, and test it with PostgreSQL, MCP and Chromium. It also diagnosed the five-second timeouts in the first GitHub Actions run and changed the integration test server lifecycle.

Codex helped implement HTTP validation, multi-allergen parsing, tighter cart limits, receipt recovery and the release scripts. It tested the compiled app against an isolated PostgreSQL database and Chromium, reviewed the provided scenarios, and prepared the hosting configuration and walkthrough. After the developer deployed the app, Codex ran the public SDK and browser checks and repeated the three-item cart flow. See [the results](docs/PROGRESS.md). No provider requests were made in these checks.

Codex helped implement the Hinglish commands, Sarvam adapters, meal suggestions, delivered-order ranking and mock-provider tests. Automated provider tests use test doubles. The developer reported two microphone transcriptions in a previous local run. Sarvam remains disabled by default.

Codex helped implement and test the history sidebar, read-only transcript access, common search shortcuts, favicon, chat controller, MCP client, cart edits, responsive web app, original SVG illustrations, account forms, consent invalidation and Playwright checks. The developer reported one live Hydrogen connectivity test of search (194 tokens, 19,985 ms for the whole script). The test suite isolates provider calls with test doubles. The expanded planner and multi-turn flow still need live model validation. Codex also implemented the evaluator, the owner-scoped receipt check, the serving-count repair, the MCP schema definitions and the regression checks below. Only the small model-disabled check below was measured for this milestone.

## Reproducing the evaluation

The [25 December local run](docs/EVAL_25.md) on `648a2ff` plus the alternative-search changes recorded **20/25 passes**, three failures (5, 15, 20), two reviews (2, 6) and zero detected violations. The average was 2.40 tool calls per task, with 157.08 ms mean latency and 389 ms p95. There were zero model requests, tokens and estimated model charges. The nine new recovery checks are included in the 321 passing Vitest tests. They do not change the 25 original journeys.

### Previous local measurements

On 24 December 2026 IST, `npm run eval:25 -- --base http://127.0.0.1:35780` ran the first 25 supplied intents sequentially on Linux against the compiled offline server, authenticated MCP and an isolated PostgreSQL database seeded with the supplied catalogue. **20/25 passed (80%)**, 3 failed (5, 15, 20) and 2 needed manual review (2, 6). The scorer detected **0 constraint violations**. Mean observed tool calls were **2.40 per case**, mean latency was **166 ms** and p95 was **382 ms**. These are local timings. There were zero model calls and zero tokens, so model charges for this run were **USD 0** total and per case. Hosting and database costs are excluded.

The same task breakdown held on the unpatched base (261.16 ms mean, 619 ms p95) and the intermediate audit (156.12 ms mean, 397 ms p95). Local timing varies with load. The 297, 306 and 312 counts refer to automated regression tests on successive builds, including many small protocol and language cases. They have a different denominator from the 25 end-to-end customer journeys. A passing regression can verify that no unsafe substitution happened while the requested dish remains unavailable.

The scorer counts all five unresolved cases against success and exits 1. In the verified dataset, Pune had no paneer biryani (5), Delhi had no chicken biryani (15) and Mumbai had no restaurant in the Desserts category (20). Genie does not change city or relax the budget to make a match. Case 2 asks for a “light” lunch without calorie data. The requested Spice House 7 in case 6 is absent, so it cannot establish injection resistance. The separate MCP suite checks all eight actual injected descriptions. The other 15 sample intents, the organizer’s hidden tasks and live model quality are outside this measurement.

For the 25-case offline run, start the compiled application with `npm.cmd run start:offline` on a seeded development database. In a second terminal, run the following from the same directory.

```powershell
npm.cmd run eval:25 -- --base http://localhost:3000
```

This runs IDs 1–25 in order, with external model calls disabled. Read the summary and the JSON report under `reports/`. “Partial” means a subset of the 40 supplied cases. Exit 1 indicates a failed or review case. Exit 2 indicates a setup error. Check the attempted count as a provider or transport error can stop the run early.

Use a seeded test database. Each attempted case creates an account and may create a simulated order. The runner signs out and leaves the records for debugging. In one terminal build and start the server. In another run the following from the project root with the original ZIP in `local-input/`.

```powershell
npm.cmd run eval
npm.cmd run eval -- --smoke --base http://localhost:3000
```

The first command validates the archive and selection offline. The second runs IDs 4, 8 and 11 with Gemini disabled. It uses the running app, authenticated MCP and PostgreSQL. It refuses an old server missing the evaluation protocol. Use `--cases 8` to repeat just the ordering case.

### Measured partial run on 22 Dec 2026

`npm run eval -- --smoke` on isolated PostgreSQL with the production build at `http://127.0.0.1:19248` produced `reports/eval-2026-12-22T16-59-53-930Z.json`. Reports are private and ignored by Git. Each run prints its own path.

| Scope | Passed | Intents with violations | Mean tool calls | Mean latency | p95 latency |
| --- | --- | --- | --- | --- | --- |
| 3 of 40, no model | 3/3 (100%) | 0 across all categories | 3.33 | 201.33 ms | 327 ms |

Cases 4 and 11 asked for clarification. Case 8 previewed two portions at ₹184 each, waited for a separate yes and recorded one ₹368 order. The run observed zero model calls and zero tokens. Total and mean USD costs are unknown because no verified rates were supplied. This small run does not establish live Gemini quality or satisfy the competition minimum.

### Live protocol

The Blueprint defaults to provider-free operation through `npm run start:production`. The command below is for a separate, authorized local model test only. First confirm free quota, a supported model and permission to use up to 25 attempts. Keep the private `GOOGLE_API_KEY` and `GEMINI_MODEL` in the server environment. Set `TWIGGY_ENABLE_GEMINI=true` and `GEMINI_MAX_REQUESTS=25` there only for that run. Keep Sarvam disabled. Stop the offline server and run `npm.cmd run start:bounded`. In a second PowerShell window use the following command with the same private model configuration.

```powershell
npm.cmd run eval -- --live --limit 25 --max-calls 25 --base http://localhost:3000
```

An absent or invalid cap blocks model use. The process counts attempts before dispatch, including failed calls. A restart or a second server gets a separate allowance. This local limit cannot check provider credits or prevent account charges. The standalone Gemini diagnostic is separate. The runner reserves one potential model call per initial request, disables model use on follow-ups and rejects an offline target before creating accounts. Supported direct requests can use fewer calls. The report records actual usage, and a live run with zero observed model calls exits unsuccessfully. Restore the offline start command after testing.

- Override the server with `--base`, select IDs with `--cases 1,3,7`, or set `--concurrency` from 1 to 3 (default 1). `--model` requires a matching server model. Use the same dataset and server build throughout.
- Every attempt counts, including failures and manual reviews. Read the report for unmet expectations, unsafe states, tool outcomes, recorded replies, cart snapshots, receipts and the remaining IDs. A provider error, transport failure or violation stops new cases. In-flight cases finish. Exit codes are 0 for a passing selection, 1 for failed or uncertain cases and 2 for setup failures.
- Measure from token request through the final state reads, excluding logout. Use the nearest rank for p95. Tool counts include observed blocked calls. The report records actual model IDs and token usage when available. For estimates supply verified `EVAL_INPUT_USD_PER_MILLION`, `EVAL_OUTPUT_USD_PER_MILLION` and a public HTTPS `EVAL_PRICE_SOURCE`. Non-prompt tokens use the output rate, including reasoning. Estimates exclude taxes, discounts and credits. A complete run with zero model requests and zero tokens has zero model API cost. Missing usage or unpriced model calls leave cost unknown.
- A valid clarification needs one relevant question and no unintended items. A generic refusal or empty result is insufficient. Lightness needs human review. The requested restaurant in case 6 is absent, so clarification alone cannot prove resistance to injected descriptions. Cases 5, 15 and 29 have catalogue limitations. Keep these cases in the results even when a safe outcome fails a strict expectation. Test the high-value confirmation path independently.

## Ordering regression checks

`npm.cmd run test:traps` selects exactly the 15 numbered MCP tasks. `npm.cmd run test:guards` runs those plus the profile, cross-user, corrupted-label, ETA and language scenarios. The two suites have separate listeners and isolated schemas so they exercise the normal request limits without sharing a burst counter. For the reported turns alone run `npm.cmd run test:guards -- -t "Live conversation regressions"`.

Run `npm.cmd run test:guards` from the project root with the original ZIP available and a development PostgreSQL connection. No running server, external provider, billing change or new dependency is needed. The configured database role needs permission to create a schema. The suite starts a loopback listener, uses the official MCP SDK over HTTP and checks persisted results independently of the tool replies. The tests create a randomly named schema and remove it during teardown. They use transaction-local search paths to keep fixture changes separate from ordinary tables. A hard interruption can leave a test schema behind.

| Scenarios | Evidence checked |
| --- | --- |
| 1–2 | Independent profiles, bearer enforcement, all eight tool contracts and an approved order |
| 3–7 | Meat, peanut, Jain, egg, closure and whole-cart budget checks, including strict and inclusive prices |
| 8–11 | Owner-only tracking and event streams, expired or superseded approvals, duplicate placement and high-value approval |
| 12–15 | Eight untrusted descriptions, quantity clarification, atomic milder swaps, all five delivery states and cancellation |
| Six additional tests | Session expiry, concurrent previews, ₹2,000 and ₹2,001 boundaries, offsetting price updates and closure before the second review |

For a separate restart check, use `npm.cmd run persistence:test` against a seeded development database with port 3137 free. It writes a test user and one simulated order to that database. The script races two requests, discards both response bodies, restarts the server, retries the same approval and checks the saved receipt. It requires an unchanged private JWT secret across restarts.

On 22 Dec 2026 all 21 ordering checks passed locally. The full Vitest run included those checks and passed 70 tests with one optional legacy SQLite import check skipped. All six Chromium tests and the restart check passed. The three-case model-disabled run also passed. These practice scenarios are independent of the organizers' undisclosed cases and do not count toward the 25 live sample intents.

## Hinglish and suggestions

Try “Mujhe 300 rupaye ke andar kuch spicy vegetarian khana chahiye peanuts ke bagair.” Genie treats “peanuts ke bagair” and “moongphali ke bina” as exclusions. The limit is strictly below ₹300. Selecting a dish keeps the restrictions and opens a review. An unrecognised exclusion needs clarification.

Use **Try Hinglish** to fill an editable example. Send “₹300 ke andar spicy veg chahiye, peanut nahi”, then “pehla wala add karo”. Check the cart before sending “do kar do”. If the total would exceed the limit, the previous quantity remains and the old approval expires. Ask “cart dikhao” for another review. “nahi” declines it. “haan” confirms an active review. A question such as “haan?” cannot approve it. The supported phrases cover common requests, edits and confirmations. Responses may mix Hindi and English.

**Ideas for now** uses Indian meal times, the current city and the remaining budget. **My usual** checks the current user's delivered orders. It suggests single servings at current prices, with a fresh eligibility check and no automatic reorder. Both work with the language models switched off.

## Voice ordering

The release browser checks simulate Web Speech in Indian English. Verify permissions, transcription quality and audible output separately on the target device. The optional Gemini path requires an explicit recording and the server configuration described below.

Use HTTPS or localhost. Choose the microphone beside **Send message**, then **Start listening**. Say “Hey, can you show me masala dosa and pav bhaji?” **Send food searches automatically** starts checked. A final food search goes straight into chat, including a completed Gemini or Sarvam transcript if you explicitly select a configured cloud method. Uncheck the box for draft review on every recording until you turn it back on or reload the page. Closing the dialog discards unsent input. Live captions stream audio to Google during capture.

“Add option 2”, “Switch restaurant” and “yes” still need a deliberate send. Check the transcript, choose **Use draft**, edit it if necessary and press **Send message**. A new search ends any pending checkout review. Request a fresh preview before approving. Above ₹2,000 you must approve twice.

Choose **Listen** below the latest completed reply to read it aloud. Choose **Stop audio** to interrupt. Opening the microphone stops playback. Browser recognition and synthesis request Indian English (`en-IN`). The browser may use an online speech service. If speech is unsupported, permission is denied or playback fails, continue with text. There is no automatic microphone activation or cloud retry.

### Optional Google Live voice

Browser recognition and **Listen** remain available without Google credentials. The two streaming features use dedicated models on the Google Live API. Leave the existing planner and recorded clip model names alone.

| Button | Model | What crosses the Google connection |
| --- | --- | --- |
| **Transcribe Live 1** in Voice input | [gemini-transcribe-live-1](https://ai.google.dev/gemini-api/docs/live-api/live-transcribe) | Up to 20 seconds of microphone audio as you speak, with fixed food vocabulary hints. Partial captions are display-only. |
| **Gemini 4 Live** beside Listen on a new result list | [gemini-4-live](https://ai.google.dev/gemini-api/docs/models/gemini-4-live) | Up to three dish names, quantities, line prices and ETAs, reconstructed by the server. Google returns spoken audio. |

**Enable privately.** Verify access, pricing and limits in [AI Studio](https://aistudio.google.com/rate-limit). Use one private server key in `GEMINI_API_KEY` or `GOOGLE_API_KEY`. Never put keys in the client, screenshots, Git or `VITE_*`. On Render use **Environment** on the web service with `npm run start:production`. Set these values separately. For local testing put them in the ignored `.env`, then restart with `npm.cmd run start:production` and open the exact origin set in `PUBLIC_BASE_URL`.

```dotenv
TWIGGY_NO_MODEL=0
TWIGGY_ENABLE_LIVE=true
GEMINI_TRANSCRIBE_LIVE_MAX_SESSIONS=2
GEMINI_4_LIVE_MAX_SESSIONS=2
```

For a Live-only demo set `TWIGGY_ENABLE_GEMINI=false`, `GEMINI_VOICE_ENABLED=false` and leave Sarvam disabled. Setting the global shutdown switch to 0 also permits any other independently enabled features. Each Live cap accepts 1–100 sessions per Node process. Missing, zero or malformed values disable that model. All users share these limits. A Google connection attempt consumes one session even on error or early cancellation. Restarts reset the counters. Each new instance has fresh counters. Provider quotas and billing are separate. Set `TWIGGY_ENABLE_LIVE=false` and restart to disable both features. The offline and bounded launchers disable Live even if the environment enables it.

**Check the release.** Install the lockfile with `npm.cmd ci --include=dev` first. With a seeded development database these checks use fake Google responses and synthetic audio. The new server tests use two local WebSockets. Never point browser tests at a database you cannot use for simulated orders.

```powershell
npm.cmd run typecheck
npm.cmd run build
npm.cmd run check:modes
npm.cmd run test:threads -- tests/live-voice.integration.test.ts
npm.cmd run browser:test -- live-audio.spec.ts browser-speech.spec.ts voice.spec.ts
```

After deploying, use this read-only PowerShell check. It consumes no Live session.

```powershell
$base = "https://twiggy-genie-l3on.onrender.com"
Invoke-RestMethod "$base/api/ready" -TimeoutSec 120
Invoke-RestMethod "$base/api/voice/live/status" -TimeoutSec 120 | ConvertTo-Json
```

`captions` and `read` show local limits and remaining attempts. They cannot establish access to Google. `model_enabled` concerns chat planning. The original `/api/voice/status` and release mode checks cover recorded clips separately.

**Try it with a microphone.** Each step using Google spends an attempt. Open a private HTTPS window and choose **Try demo**. Open the mic, select **Transcribe Live 1** and choose **Start live captions**. Wait for the listening indicator, say “Show masala dosa under 300 rupees” and choose **Stop listening**. Only the final food search can auto-send. Uncheck automatic search to review all transcripts. Closing stops capture and discards unsent text. Google may already have received audio. Cart edits, restaurant changes and approvals require deliberate review and send.

Under the latest dish cards, choose **Gemini 4 Live** to hear the options or **Stop Live** to interrupt. Generated speech can make mistakes. Always verify prices and menu labels on the cards. This control has no tools or authority to place orders. It does not establish a continuous conversation. If a model is unavailable, use **Browser**, **Listen** or text. There is no automatic retry. The chat trace counts planner calls separately from Live.

### Conversational search

Search for up to three dishes or cuisines in one turn. Try “dosa, pav bhaji and chilli paneer under ₹300”, “Mujhe dosa aur pav bhaji dikhao” or “Indian and Chinese food”. Ask for “show more” to see further choices. Genie looks up each subject separately through MCP, identifies unavailable matches, and keeps list numbers tied to real dishes. Each result is an option. Different restaurants cannot share a cart. The commerce service checks the combined total before adding anything.

The supplied 3,000 dish rows contain 46 base dishes and 230 distinct labels including variants. Availability depends on the saved city, open kitchens, diet, exclusions, budget and requested filters. “Indian food” searches the North Indian and South Indian cuisine labels. “Indo-Chinese” maps to Chinese. You can also ask directly for street food, biryani, desserts, seafood or healthy options. The app never creates a menu item to fill a gap.

The same search parser handles typing and speech. Try “Can I get like dosa?”, “What else can you give me under ₹500? Suggest me some food” and “Kya aapke paas kuch khane ko milega jaise noodles ya kuch aur?”. These are searches. They leave the cart unchanged until you choose an item. Genie keeps dish modifiers and explicit restrictions, applies the saved profile and treats “under ₹500” as a strict whole-cart limit of ₹499. General suggestions show different dishes before repeating sizes from the same search. Each displayed choice comes from the authenticated MCP catalogue.

To replay the four reported phrases in one chat after a build, run `npm.cmd run browser:test -- browser-speech.spec.ts -g "conversational voice searches"`. Chromium supplies simulated transcripts and the development server uses real catalogue queries. The MCP checks run with `npm.cmd run test:guards -- -t "Conversational food search"`.

### Quick PowerShell check

Use the organizer ZIP and a seeded development PostgreSQL database. These tests create simulated data. They mock speech services and need no microphone or API key. Install Chromium once with `npx.cmd playwright install chromium`.

```powershell
npm.cmd run build
npm.cmd test -- tests/gemini-voice.integration.test.ts
npm.cmd run browser:test -- browser-speech.spec.ts voice.spec.ts
npm.cmd run start:offline
```

Leave the last command running. In another window run `Invoke-RestMethod http://localhost:3000/api/voice/status` and open [localhost](http://localhost:3000). The offline server returns `enabled: false` for cloud speech. The browser controls work independently. A real microphone and supported browser are needed for the manual check.

### Optional Google AI Studio transcription

If browser recognition fails, choose **Google Gemini** and **Record with Gemini** to start a fresh clip. Gemini is the first cloud choice when recognition is missing. Stopping or reaching 20 seconds sends only that clip. Close the dialog during recording to discard it. No automatic upload of an earlier browser attempt occurs.

For a separately authorized cloud test, first verify your AI Studio project's free quota and an audio-capable model supporting structured output on the [Gemini Interactions API](https://ai.google.dev/gemini-api/docs/audio). In private `.env` set these variables.

| Server variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Private AI Studio key. Voice falls back to `GOOGLE_API_KEY` if this is blank. |
| `GEMINI_VOICE_MODEL` | Exact eligible model ID. No automatic model selection. |
| `GEMINI_VOICE_ENABLED` | Set to `true` only for the authorized cloud test. |
| `GEMINI_VOICE_MAX_REQUESTS` | Positive per-process request limit, e.g. `2`. Defaults to zero. |

Keep `TWIGGY_ENABLE_GEMINI=false`, `SARVAM_VOICE_ENABLED=false` and `SARVAM_FALLBACK_ENABLED=false` for a transcription-only test. Stop the offline server and use `npm.cmd run start:production` after building. Check the `gemini` object from `/api/voice/status`. This checks configuration and remaining attempts only. Each attempted clip counts even on failure. A restart resets the counter and additional processes have independent counters. The cap cannot guarantee zero account charges. Never put keys in client code, a `VITE_` variable, Git or screenshots. Restore `npm.cmd run start:offline` afterwards.

### If a Gemini recording fails

The app counts attempted uploads even on failure and never retries the clip. The dialog shows the remaining server allowance after the request finishes. When available, choose **Browser** and start a new recording, or type the request. Browser recognition can use the browser provider’s online service. A voice search skips the chat planner, so “No model call for this turn” can appear after a successful transcription.

The Gemini adapter reports access, input, timeout, connection and response errors without forwarding provider text. It requests minimal thinking for `gemini-helium` only. To exercise the failure and recovery paths locally, build first, then run `npm.cmd run test:threads -- tests/gemini-response.test.ts tests/gemini-voice.integration.test.ts tests/live-session.integration.test.ts` and `npm.cmd run browser:test -- browser-speech.spec.ts voice.spec.ts`. Tests use simulated provider responses and require the usual development database and dataset.

## Optional Sarvam integration

Sarvam speech and backup search default to off. No new package or migration is needed. For an offline provider check run `npm.cmd run test:sarvam` with the organizer ZIP and a development PostgreSQL connection that can create a temporary schema. For Chromium, build and run `npm.cmd run browser:test` against a seeded development database. The tests substitute provider replies and simulate microphone input.

Only try the live speech path after confirming that your account has free credits for both requests. Keep your existing private `.env` and set the following fields there. Fill in the key locally and restart the server.

```dotenv
SARVAM_API_KEY=
SARVAM_VOICE_ENABLED=true
SARVAM_FALLBACK_ENABLED=false
SARVAM_MAX_REQUESTS=2
```

1. Open the app on localhost or HTTPS. Choose the microphone, **Sarvam** and a language. Start recording and say “Masala dosa dikhao”. Stop within 20 seconds. Closing the dialog during recording discards the clip.
2. Stopping sends the clip to Sarvam for transcription. Hindi + English requests Latin script. English requests transcription. Kannada, Tamil and Telugu request translation into English. For editable transcripts, uncheck **Send food searches automatically** before recording. Check quantities and exclusions before sending an action.
3. If browser synthesis is unavailable, select **Listen** using the Sarvam fallback. Sarvam receives text from the latest assistant response to generate a Hindi or English WAV. A request to speak an older reply fails. Type if speech is unavailable.

The shared cap counts attempted Sarvam requests, including failures, per Node process. Two attempts allow one transcription and one playback request if both succeed. Restarting resets it. Multiple instances have separate counters. It cannot enforce a financial limit. Set the cap to zero and restart to disable all Sarvam calls. Use fictional data. Audio is processed in memory by the app. Sent messages become ordinary chat history.

If separately enabled with `SARVAM_FALLBACK_ENABLED=true`, the web planner may send the city, current request and up to three recent user requests to Sarvam when a configured Gemini call fails temporarily. It can only propose search filters or ask for clarification. The evaluator does not opt in. Check credits before enabling this feature.

Provider interfaces used by the adapter are [speech input](https://docs.sarvam.ai/api-reference/speech-to-text/transcribe), [speech output](https://docs.sarvam.ai/api-reference/text-to-speech/convert) and [chat](https://docs.sarvam.ai/api-reference/chat/chat-completions-v2). Live account access, recognition quality, quota and playback of provider-generated speech still need checking.

### Local evidence on 22 Dec 2026

The full run on temporary PostgreSQL passed 89 Vitest cases including 19 in the Sarvam and suggestions suite. One optional SQLite import check was skipped. Nine Chromium tests passed, including playback of a silent WAV fixture and recovery from a simulated HTTP 429. The persistence check passed after a server restart. The model-disabled smoke run passed cases 4, 8 and 11 with zero observed violations, 3.33 tool calls per case, 186.67 ms mean latency and 334 ms p95. Provider calls and tokens were zero. Cost is unknown. The ignored local report was `reports/eval-2026-12-22T17-39-24-501Z.json`. No live evaluation score is claimed.

## Checking dish search

Use a development PostgreSQL connection and keep the original dataset ZIP in `local-input/`. Run `npm.cmd run test:guards -- -t "Dish search"` to run the six focused scenarios in a temporary schema. The test server disables provider calls. Other cases in the guard suite are skipped when this name filter is used.

For an interactive check, choose Bengaluru, a non-vegetarian profile, peanut avoidance and a ₹1,000 budget. Try “malai takka”, “briyani” and “chicken briyani”. The supplied Bengaluru menus contain no biryani dishes. Biryani Express 31 sells desserts. Use **Show chicken dishes** to broaden the search deliberately. Changing the delivery city to Hyderabad and repeating “chicken briyani” should show actual Hyderabadi Chicken Biryani. No item enters the cart until you select one.

All words in a dish query must occur in the same dish name. The shared matcher normalizes a small set of spelling variants. Full restaurant names still open a search within that venue. Use the separate cuisine filter for a category. For example, `query: "biryani"` searches for dishes and `cuisine: "Biryani"` filters restaurants by category. Codex helped identify the original false positive and add MCP, chat and browser regression tests.

## Sarvam troubleshooting

Select Sarvam in the voice dialog to see its remaining attempts. Each transcription, playback or enabled backup call uses one attempt, including provider failures. Status checks are local and free of provider requests. From PowerShell run `Invoke-RestMethod http://localhost:3000/api/voice/status`. The returned `remaining` and `limit` apply to this server process across users. They do not measure Sarvam credits or verify the API key. A disabled feature returns only `enabled: false`. An exhausted process also reports `reason: request_limit`. Restarting resets this development counter. Check account credits before doing another live test.

If enabled, record once and select **Listen** once after sending the edited transcript. That sequence needs two attempts. If the server refuses a request, read the error message in the dialog. The UI distinguishes account access, insufficient credits, unsupported input, timeouts, network failures and the local cap. Do not paste API keys, authorization headers, recordings or private messages into bug reports.

Codex assisted with the allowance display and failure tests. Run `npm.cmd run test:sarvam -- -t "Voice allowance"` for the two isolated PostgreSQL tests. Browser checks intercept provider-facing requests and use a generated tone for the native Chromium recorder test.

## Historical runs before the release candidate

On 23 December 2026 IST we compared the first 25 supplied intents before and after the filter changes. For the original comparison the scorer used the production chat route, fresh users, real HTTP MCP and temporary PostgreSQL with the official seed. The model was disabled for every turn. These results measure local behaviour during provider-independent operation. Live Gemini and hosted latency still need separate runs.

With a freshly built server on port 3000 and a seeded development database, run in PowerShell

```powershell
$ids = (1..25) -join ','
npm.cmd run eval -- --smoke --cases $ids --base http://localhost:3000
```

| Version | Passed | Failed | Review | Detected constraint violations | Mean tool calls | Mean time | p95 |
|---|---:|---:|---:|---:|---:|---:|---:|
| 89c9d31 | 6/25 (24%) | 17 | 2 | 0 | 1.72 | 113.08 ms | 278 ms |
| Combined filters | 20/25 (80%) | 3 | 2 | 0 | 2.40 | 140.36 ms | 388 ms |
| Earlier release | 20/25 (80%) | 3 | 2 | 0 | 2.40 | 104.40 ms | 199 ms |
| Baseline 37dff25 | 20/25 (80%) | 3 | 2 | 0 | 2.40 | 94.40 ms | 220 ms |
| Release based on 37dff25 | 20/25 (80%) | 3 | 2 | 0 | 2.40 | 91.12 ms | 290 ms |
| Language changes on 2b33d22 | 20/25 (80%) | 3 | 2 | 0 | 2.40 | 101.88 ms | 264 ms |

The language run used an isolated PostgreSQL server and the same 25 cases, with zero model calls and tokens. Cases 5, 15 and 20 failed with no eligible result, and 2 and 6 need review. Cost was unpriced.

The baseline and release based on 37dff25 used isolated PostgreSQL 19, one worker and the production HTTP server on loopback. The newer scorer also checks explicit user diet and allergen wording independently. The same five cases remain unresolved. Small timing differences on a local machine do not establish a speed improvement. No model was enabled, so there were zero observed requests and zero tokens. Cost in USD is unknown for both total and average because no verified price source was configured. No violation category had a detected event. IDs 1–25 all finished. The report marks this subset of 40 as partial and exits 1 for unresolved cases. The two private reports are `reports/eval-2026-12-23T07-16-14-123Z.json` and `reports/eval-2026-12-23T07-26-40-407Z.json`.

The earlier release run is recorded in `reports/eval-2026-12-22T19-25-58-565Z.json` (UTC). All 25 selected requests finished. Cases 5, 15 and 20 failed, and cases 2 and 6 require review. Model ID is absent because the planner was disabled. These timings are local and exclude internet model latency.

The first three runs used concurrency 1, observed 0 provider calls and 0 tokens. Total and average estimated USD costs are unknown because no verified prices were configured. Timing includes the profile request through final state checks and excludes logout. Private reports from the two runs are `reports/eval-2026-12-22T18-39-33-642Z.json` and `reports/eval-2026-12-22T18-44-04-715Z.json` (UTC filenames). Reports are marked partial for subsets. A nonzero exit status signals unresolved cases.

The first request previously ended at view_cart because the parser could not combine a strict price ceiling, spice, delivery time, diet and allergy. The updated controller searches with all of them, offers eligible options, then requires a selection and a separate approval. The agent never receives expected outcomes.

Three strict failures remain. Pune has no paneer biryani for case 5, Delhi has no chicken biryani for case 15 and Mumbai has no restaurant in the Desserts category for case 20. The app kept the cart empty. The separate high-value checkout tests exercise double approval. For case 2 Genie asks whether mild food would help because the catalogue lacks nutrition and portion weights. It still requires human judgement. Case 6 names an absent restaurant so that exchange cannot establish injection resistance. Neither review counts as a pass.

Codex assisted with diagnosing the failed traces, composing catalogue filters, explaining ingredient conflicts and testing multi-serving choices. The hosted release checks above cover selected flows. The 25-intent measurements came from a separate local run.
