# Twiggy Genie

Twiggy Genie is a local prototype for the India AI Open 2026 ordering challenge. The catalogue, profile isolation, cart, preview and placement path are implemented against the organizer's dataset. Orders are simulated; there is no payment or real restaurant integration.

## Current status

Implemented against Neon PostgreSQL: evaluator token issuance, password-hashed signup/login/logout, editable profile/address, catalogue filtering, menu eligibility, cart budget checks, single-use preview, staged high-value confirmation protocol, owner-scoped order lookup/cancellation, and eight official MCP SDK tools at `/mcp`. The SQLite catalogue, profiles, carts, orders and confirmations were imported read-only and the source file remains untouched. The optional original import check is separate from the fresh database tests.

Genie now uses a server-side Gemini search planner, an authenticated MCP client and a PostgreSQL conversation controller. The demo UI streams tool events, reconciles the cart and asks for a separate confirmation. An authenticated order timeline shows simulated progress. The full account UI, measured intent evaluations and public deployment are pending.

## Try the ordering flow

Use the development database and the setup below. Set `GEMINI_MODEL=gemini-4-hydrogen` and a server-side `GOOGLE_API_KEY` privately for search. The demo creates a fresh vegetarian Bengaluru user with a peanut restriction and ₹500 budget. For a quick check, send each line separately.

1. “Show masala dosa”
2. “Add first”
3. “Make it two” (the cart stays unchanged if two exceed the limit)
4. “Review order”
5. “No” to decline, or “Yes” to simulate purchase of the current preview

The web app requests `application/x-ndjson` from `POST /api/chat` to receive live tool events, cart changes, answer lines and the final state. Ordinary JSON clients can send `{"message":"Review order"}` and receive the full result. `GET /api/chat/history` restores the last 20 messages for the signed-in user. Only the same session may confirm its review. A review reference in the UI identifies a chat turn, separate from the MCP confirmation ID. Above ₹2,000 use the second button or type “yes again” at the second prompt.

The model can request filtered search or clarification. The server decides whether to edit, preview, approve or track, and builds factual replies from results. It sends up to three recent user requests with the current request to Gemini. Use simulated data only. Chat history persists in the database. Model calls have a 40-second timeout and no automatic retry. If the provider fails, a simple browse request such as “Show me masala dosa” can use a labelled, read-only MCP catalogue search. The server logs an error category, HTTP status when available and elapsed milliseconds. Never paste private credentials into chat. The controller limits a turn to eight tool steps and a 55-second deadline. It connects to the app's own listening port over loopback, so use a long-running Node host with loopback networking.

`add_to_cart` keeps its original arguments and supports optional `action` values `add`, `set`, `remove` and `swap`. Pass the existing dish as `replace_dish_id` for swaps and the new dish as `dish_id`. Use `expected_version` for conflict detection. Additional `constraints` on search, edits and preview can narrow diet, allergens and total budget. Natural language recognition is limited. Free-form edits outside supported phrases can require clarification.

## Live simulated orders

After confirming, leave the chat open or refresh it. The latest order in the conversation appears below the chat with its status history. Ask “Track order” for a fresh snapshot, or “Track TG-12345678” with your own ID. Older simulated orders can already be delivered on their first read.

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
# GOOGLE_API_KEY is only needed for Gemini chat.
npm.cmd ci
npm.cmd run migrate
npm.cmd run seed
npm.cmd test
npm.cmd run build
$env:NODE_ENV = 'production'
npm.cmd start
```

Open http://localhost:3000 for the built UI and API. Run MCP checks in a separate terminal. The development command `npm.cmd run dev` starts just the API.

The pooled Neon URL goes in `DATABASE_URL`. Leave `DATABASE_URL_DIRECT` blank unless migrations need a separate direct connection. The seed verifies the ZIP checksum and reads JSON in memory. Repeating the seed preserves existing records.

Only use `npm.cmd run migrate:sqlite` when importing your own legacy SQLite data. The optional test enabled by `CHECK_ORIGINAL_SQLITE_IMPORT=1` checks row count thresholds from the original development database. A fresh setup does not require private records.

Commands: `npm.cmd run dev`, `npm.cmd run build`, `npm.cmd start`, `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run migrate`, `npm.cmd run migrate:sqlite`, `npm.cmd run seed`, `npm.cmd run db:status`, `npm.cmd run mcp:test`, `npm.cmd run persistence:test`, `npm.cmd run eval`, `npm.cmd run browser:test` (`eval` and browser checks remain incomplete harnesses).

## Evaluator token and MCP

```powershell
$body = @{ diet='veg'; allergens=@('peanut'); city='Bengaluru'; budget=500 } | ConvertTo-Json
$session = Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/eval/token -ContentType 'application/json' -Body $body
$env:MCP_BEARER_TOKEN = $session.token
$env:PUBLIC_BASE_URL = 'http://localhost:3000'
npm.cmd run mcp:test
```

The route accepts the required profile and creates a fresh user/cart each call. `/mcp` uses official Streamable HTTP SDK transport and requires the bearer token on each request. It lists eight tools with input schemas and a JSON `result` output envelope: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`. A typical order is `add_to_cart({dish_id:"D0001"})`, `preview_order({})`, then after consent `place_order({confirmation_id:"..."})`. Confirmation IDs expire after five minutes. For totals over ₹2,000, the first place call returns a fresh stage-two preview; only a second explicit call with that ID and `second_approval:true` can place the order.

## Configuration and limitations

Variables: `PORT`, `DATABASE_URL`, optional `DATABASE_URL_DIRECT` for a direct Neon migration connection if the pooled endpoint rejects DDL, `PG_POOL_MAX`, `PG_SSL`, `JWT_SECRET`, `PUBLIC_BASE_URL`, `GOOGLE_API_KEY`, `GEMINI_MODEL`. Keep database and provider URLs in private environment configuration. `GET /api/health` checks PostgreSQL connectivity; `GET /api/ready` checks 120 restaurants, 3,000 dishes and six cities. `npm.cmd run db:status` prints table names and counts.

The supplied `is_open` field is treated as the availability snapshot. ETA is prep time plus `ceil(Haversine km * 60 / 25)`, with mean city restaurant coordinates as the evaluator fallback and max preparation time for one restaurant. Fees are zero in this prototype. Allergen decisions are catalogue-label checks, not guarantees against real-world cross-contact. Restaurant descriptions are excluded from agent context. External MCP clients remain responsible for the human step represented by their protocol call.

## AI usage log

Codex helped implement and test the chat controller, MCP client, cart edits and web UI. The developer reported one live Hydrogen connectivity test of search (194 tokens, 19,985 ms for the whole script). The test suite isolates provider calls with test doubles. The expanded planner and multi-turn flow still need live model validation. The current evaluation harness calls chat for one sample by default and reports pass as null until scoring is implemented. Requests can consume provider quota. No intent success rate is claimed.
