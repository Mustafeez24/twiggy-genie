# Architecture and trust boundaries

```mermaid
flowchart LR
  Browser[React web client] --> API[Express API]
  MCPClient[External MCP client] --> MCP[Official Streamable HTTP SDK at /mcp]
  Agent[Server-side Gemini agent] --> MCP
  API --> Rules[Shared commerce service]
  MCP --> Rules
  Rules --> DB[(Neon PostgreSQL pool)]
  Seed[Verified organizer JSON] --> DB
```

The server resolves user identity from an expiring signed bearer token. The MCP tool handlers close over that user ID; tool arguments cannot select another principal. All commerce routes and MCP calls use the same service module. Menu descriptions are not passed to the model; search and menu return allowed structured facts. Catalogue allergens are data labels and cannot prove absence of cross-contact.

The PostgreSQL schema separates users, profiles, addresses, preferences, catalogue, cart items, orders, immutable order items, confirmations, sessions, conversation history and status history. Pool connections serve normal requests. `DATABASE_URL_DIRECT` is available for schema/data migrations if the Neon pooler rejects DDL. A cart version and profile version bind previews. A preview is random, single-use and expires in five minutes. Normal totals need one protocol consent call. Above ₹2,000, the first call consumes stage one and returns a new stage-two confirmation ID; a separate call is needed to place. Both stages recheck cart/profile version, availability, restrictions and total in a transaction. A bearer MCP caller can perform protocol steps; an ID cannot prove a human read the preview. The chat controller binds approval to a later user turn in the same session and invalidates the previous approval on edits or refusal.

ETA uses Haversine distance, 25 km/h proposed travel speed and `ceil(km * 60 / 25)` minutes, plus prep time. Unknown evaluator addresses use mean coordinates for the user's city. For one restaurant, preparation is parallel and cart ETA uses the maximum prep time. Fees are currently zero. `is_open` is the organizer availability snapshot; `open_hours` is metadata.

## Order simulation and recovery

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

The runner creates a fresh profile through the public evaluator route and sends the original request to the ordinary streaming chat endpoint. Only the scorer reads expected outcomes. It independently checks catalogue records, travel time, restrictions and prices. The client reads the authenticated cart, profile, conversation and recent receipts after each turn. `GET /api/orders` is limited to the caller's 20 most recent orders and omits address and confirmation data.

The simulated customer selects the first safe option on an explicit ordering request. An affirmative turn requires a matching unexpired persisted review, an unchanged safe basket, a visible total and no existing order. High-value approval requires a separate second review. The commerce service retains authority over all writes. The report strips identifiers from reply text and records transitions, prices and quantities. Receipt checks use the approved basket because the order snapshot does not persist the displayed ETA.

A request can opt out of model use or require the configured model. Neither header lets a client pick a different model. Serving counts travel with search options and are used for both display and cart edits. When a named restaurant cannot be matched, Genie asks for clarification before changing the cart.
