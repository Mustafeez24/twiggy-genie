# Twiggy Genie

Twiggy Genie is a local prototype for the India AI Open 2026 ordering challenge. The catalogue, profile isolation, cart, preview and placement path are implemented against the organizer's dataset. Orders are simulated; there is no payment or real restaurant integration.

## Current status

Implemented against Neon PostgreSQL: evaluator token issuance, password-hashed signup/login/logout, editable profile/address, catalogue filtering, menu eligibility, cart budget checks, single-use preview, staged high-value confirmation protocol, owner-scoped order lookup/cancellation, and eight official MCP SDK tools at `/mcp`. The SQLite catalogue, profiles, carts, orders and confirmations were imported read-only and the source file remains untouched. The optional original import check is separate from the fresh database tests.

Still incomplete: the React page does not yet expose the complete preview and confirmation flow reliably; order progression, SSE and the persistent consent controller are unfinished. Gemini chat needs `GOOGLE_API_KEY`; no real model evaluation or public deployment was run. The local MCP client test passed against the local Neon-backed endpoint, not a public deployment.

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

Gemini is configured as the planned server-side conversational model through `GOOGLE_API_KEY` and `GEMINI_MODEL`. Tool schemas are discovered from Twiggy's MCP endpoint. Provider calls were not run in this workspace because no key was configured. No evaluation score is claimed. The evaluation harness calls chat for one sample by default and reports pass as null until scoring is implemented. Requests can consume provider quota. Set EVAL_LIMIT explicitly to change the sample count.
