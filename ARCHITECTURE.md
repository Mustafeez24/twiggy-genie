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

The PostgreSQL schema separates users, profiles, addresses, preferences, catalogue, cart items, orders, immutable order items, confirmations, sessions, conversation history and status history. Pool connections serve normal requests. `DATABASE_URL_DIRECT` is available for schema/data migrations if the Neon pooler rejects DDL. A cart version and profile version bind previews. A preview is random, single-use and expires in five minutes. Normal totals need one protocol consent call. Above ₹2,000, the first call consumes stage one and returns a new stage-two confirmation ID; a separate call is needed to place. Both stages recheck cart/profile version, availability, restrictions and total in a transaction. A bearer MCP caller can perform protocol steps; an ID cannot prove a human read the preview. The web conversation layer still needs to enforce consent across turns.

ETA uses Haversine distance, 25 km/h proposed travel speed and `ceil(km * 60 / 25)` minutes, plus prep time. Unknown evaluator addresses use mean coordinates for the user's city. For one restaurant, preparation is parallel and cart ETA uses the maximum prep time. Fees are currently zero. `is_open` is the organizer availability snapshot; `open_hours` is metadata.

Implemented: Neon PostgreSQL runtime and migration, repeat-safe seed, read-only SQLite data import, profile/token API, shared discovery/cart/preview/order rules, official MCP SDK tools, basic Gemini/MCP client path, initial UI and PostgreSQL integration tests. Planned or incomplete: robust persistent chat consent, complete agent loop and stream transport, SSE order simulator, generated browser journeys, real sample evaluator and public deployment verification.
