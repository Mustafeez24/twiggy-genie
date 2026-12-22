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
