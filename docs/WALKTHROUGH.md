# Twiggy Genie · 20-minute AI walkthrough

Use the submitted revision. Keep the app, a second terminal and the source tree open. Prepare an empty demo and, separately, a seeded development database. Do not show keys, bearer tokens, private addresses, request headers or checkout IDs. Keep a short release log ready so a five-minute expiry check does not consume the interview.

## Seven questions to rehearse

1. **Why does the confirmation ID live in code?** In `src/commerce-pg.ts`, `preview` binds a five-minute, single-use ID to the owner, cart, profile and priced items. `place` rechecks the quote and current eligibility. Exactly ₹2,000 needs one approval. Above ₹2,000 the first approval issues a new ID for a second review. An external assistant must ask its human at each stage.
2. **How does another assistant connect?** `scripts/remote-client.ts` posts a fresh profile to `/api/eval/token`, uses the bearer with the official Streamable HTTP client at `/mcp`, and inspects all eight schemas. `src/mcp/server.ts` binds the verified user to the tools. The web agent uses the same endpoint through `src/agent/tools.ts`.
3. **When does Genie ask instead of acting?** `src/agent/order.ts` uses the active list and cart version. “Doas” asks about spelling. “Yes” only runs that search. “Make first 2” picks two of result one. A restaurant change waits for **Switch restaurant**, then a separate yes on the new review. An ambiguous reference triggers a question.
4. **What stops duplicate orders?** In `place`, PostgreSQL locks the owner's cart and confirmation with `FOR UPDATE`. A conditional update consumes a still-unused, unexpired ID. Receipt, items and cart changes commit together. Two racing requests produced one receipt. After a lost response, read the owner's orders before retrying.
5. **How do you handle prompt injection?** `src/commerce-pg.ts` filters labels with `menuLabel` and checks eligibility in code. Tool results omit raw descriptions. The independent client checked all eight injected descriptions and verified that browsing left baskets and orders unchanged. Allergen checks rely on menu data and cannot certify kitchen cross-contact.
6. **Why did five tasks remain unresolved?** The independent scorer in `scripts/evaluation/scorer.ts` counted missing catalogue matches in Pune, Delhi and Mumbai as failures (5, 15, 20). “Light” had no nutrition data and Spice House 7 was missing (2, 6). All five stay in the denominator. We recorded 20/25 with no detected violations. I would ask permission to broaden the search.
7. **What did Gemini actually do?** This run made zero model calls. `src/agent/planner.ts` can request a validated search or clarification under an explicit per-process allowance. `scripts/start-offline.mjs` prevents server provider calls. The browser can run the same MCP flow with typed input. Speech recognition can use a browser vendor's service. Checkout always stays with the controller.

## Timed demonstration

### 0–2 min · What did you build?

“I built a simulated food-ordering service, a remote MCP server and a web assistant that uses the same tools. A user can discover dishes, edit an order and approve it. There is no payment or real delivery.”

Show **Try demo**. In Bengaluru use the vegetarian, peanut-excluding profile. Send “Order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian”. Show a matching dish and the trace. Pick one, compare the review with the cart, then approve this simulation and let the tracker run while you explain.

### 2–4 min · Where is the AI?

Open `src/agent/chat.ts`, `order.ts` and `planner.ts`. The controller loads the current cart and user-scoped conversation. It routes an unambiguous local search or edit directly. For free-form requests needing help, an enabled Gemini planner can propose one typed search or clarification. Code validates filters, applies restrictions and uses the authenticated SDK client. A named search result is never proof of consent.

Open **Tool activity**. Explain what the current turn actually used. On the provider-free deployment say “This turn used MCP and zero model requests.” A configured flag cannot prove a model answered. Show `scripts/check-modes.mjs` if asked how offline and production settings are tested.

### 4–6 min · How do you decide when to ask?

In a new conversation with an empty cart send “doas”, “yes”, “make first 2”. Spelling approval only searches. Two ₹272 servings exceed a ₹500 budget. A rejected edit must leave the previous basket intact. Without a list or a unique target, ask one clarifying question.

Point to `spelling.ts`, `browse.ts`, `hinglish.ts`, `follow-ups.ts` and `order.ts`. “First option add kar do” selects one displayed item. “Do kar do” changes a unique quantity. A list is tied to the cart version, so a stale result cannot silently edit a newer basket.

### 6–8 min · How can another assistant use it?

Show `scripts/remote-client.ts`, `scripts/external-mcp.ts`, `src/agent/tools.ts`, `src/mcp/server.ts` and `outputs.ts`. The independent SDK client obtains a fresh bearer via `POST /api/eval/token`, connects to `/mcp` over Streamable HTTP, lists eight schemas and checks actual structured results. Run the fast command on your own local service.

```powershell
npm.cmd run mcp:external -- --base http://localhost:3000
```

Name all eight in order. `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`. Explain the separate slow `--expiry` run. These 15 cases are our regression scenarios. The competition's hidden cases are unknown.

### 8–10 min · How are user data and restrictions protected?

`src/server-pg.ts` validates the signed bearer and persisted session. The authenticated user ID is bound to each tool handler. `migrations/001_initial.sql` links profiles, addresses, preferences, carts, order lines and conversation history to the owner. Show the second-user denial in `tests/live-session.integration.test.ts`.

`rules.ts` merges allergy lists and keeps the strictest budget and ETA. `commerce-pg.ts` checks these at edits, review and placement, including the total across all portions. An unavailable kitchen cannot accept orders. Raw descriptions stay outside model input and tool output. Suspicious display labels are quarantined. Allergy checks use menu labels, with no guarantee about kitchen cross-contact.

### 10–12 min · Why does the confirmation ID live in code?

“An LLM can misunderstand consent. The database transaction can enforce what was approved.” Show `preview` and `place` in `src/commerce-pg.ts`. The private five-minute ID binds the owner, cart and profile versions, delivery details, line prices and quantities. The server locks rows, rechecks data and consumes the ID once. A concurrent replay cannot create a second receipt. The UI sends a separate turn reference.

For ₹2,058, six D0076 servings at ₹343 each, approval one returns a new stage-two review. A separate approval must supply its ID and the second-stage flag. The handbook says **above** ₹2,000. The boundary tests cover ₹2,000 and ₹2,001. A third-party MCP client is responsible for asking the human. The server proves protocol authorization.

### 12–14 min · What happens when the restaurant changes?

Use a separate Bengaluru demo with non-vegetarian diet, peanut exclusion and ₹1,000. Send “Show chilli paneer”, “Add option 3”, “doas”, “yes”, “make first 2”. Check the original ₹272 cart stays visible. Only **Switch restaurant** can replace it with the ₹544 two-dosa basket. A new review still requires its own yes. Say “no” and show the cart is preserved.

Open the browser regression in `tests/browser/language.spec.ts`. Explain how the offer is bound to session, cart version and expiry. “I am good place that order please” requests a new review. A question or mixed edit cannot approve it.

### 14–16 min · How do delivery, cancellation and recovery work?

Return to the earlier order. The screen should show **Placed → Accepted → Preparing → Out for delivery → Delivered**. `order-stages.ts` sets the demonstration clock at 0, 15, 120, 150 and 180 seconds. `lifecycle.ts` reconciles elapsed time under a row lock. A cancellation is allowed before preparation. `order-stream.ts` pushes authenticated SSE snapshots to `OrderTracker.tsx`. A reload catches up.

Distinguish this demo from the actual estimate. ETA combines preparation and rounded-up travel at 25 km/h using Haversine distance. A single-restaurant basket takes its slowest preparation time. In `scripts/persistence-check.ts`, a lost placement reply and process restart still leave one trackable receipt.

### 16–18 min · What failed in evaluation and what changed?

“The first combined request used to lose restrictions and stop at a clarification. I moved explicit limits into one search and reapplied them through checkout. Case 1 now passes. An ETA change after selection can still block placement.” Point to `tests/live-session.integration.test.ts` and the historical comparison in the README.

`scripts/eval.ts` selects fixed IDs. `journey.ts` drives a fresh profile through the public chat API. `scorer.ts` checks the expected result against independent data. `metrics.ts` aggregates outcomes, calls, latency and cost. Report **20/25** with three missing catalogue matches and two manual reviews. Case 5 lacks paneer biryani in Pune, case 15 lacks chicken biryani in Delhi and case 20 lacks a Mumbai dessert. Case 2 asks for “light” without nutrition data. Case 6 names an absent venue. Keep them in the denominator. A safe refusal can still be a task failure. The 312 Vitest passes measure different behavior.

### 18–20 min · What works in voice and what remains uncertain?

Open **Voice input** and explain the read-only auto-send path in `src/web/Voice.tsx`, `browser-speech.ts` and `src/food-language.ts`. Indian English Web Speech is the default. To demonstrate on a tested device, try “Show Pav Bhaji” and **Listen**. A spoken yes stays a draft. A new explicit cloud recording can use `src/gemini-voice.ts` only with separate configuration and allowance. No cloud call is needed for the scripted tests. Do not claim live speech quality from mocks.

Close with **Ideas for now**, the India-time suggestions and the delivered-order preference lookup in `src/agent/suggestions.ts`. State which features you verified live. Next steps include testing a verified free model on the same intents, a shared quota across replicas and better human review for missing items.
