# Twenty-minute Twiggy Genie rehearsal

Use these notes to practise, then explain each choice in your own words. Use [the deployed demo](https://twiggy-genie-l3on.onrender.com) and set `$base = 'https://twiggy-genie-l3on.onrender.com'` in PowerShell. Explain that this deployment uses the catalogue and MCP tools with the external model planner and cloud voice disabled. Before presenting, open the web app in an incognito window and warm up the first request. Prepare a second terminal with `npm.cmd run release:check -- --base $base --revision (git rev-parse HEAD)`. Close all tabs or terminal windows showing tokens. These are simulated orders.

## 00–03 • What a real user can do

Show **Try demo**. Use Bengaluru, vegetarian, peanut excluded, ₹500. Type **Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian**. Open tool activity and point to a single option whose price, ETA and diet all match. Show that no order exists. Ask for the first option and decline with **no**. Show the unchanged cart. Remove the item before the next scenario.

Explain the three pieces. React talks to Express. Genie uses the official MCP client on the server. The eight tools and REST routes share the same PostgreSQL commerce functions. The authenticated user comes from a verified token and a current database session.

## 03–06 • Multi-turn reasoning and a blocked edit

Start a new chat with an empty cart. Search **Show masala dosa**, verify the first option reads ₹272, then choose **Add first**. Say **need 2**. ₹544 exceeds the ₹500 limit. Show the single original line, no second portion, and no valid pending approval. **Place the order** requests another preview. It cannot place the order. Type **yes** only after checking the new total. Leave the timeline open while showing the code.

Open `src/agent/order.ts` at `runTurn`, `shortCount`, `review` and `publicReview`. A number after a list selects a result. A quantity during a unique cart review edits that line. Missing or ambiguous targets trigger a question. A change invalidates the pending approval. The model can propose search filters or ask for clarification. It cannot consent. Tool events stream before the final reply is emitted in lines. This is not token-by-token model streaming.

If asked about memory, type **Show me the menu for R085** followed by **under ₹300**. Point to `refine` in `src/agent/browse.ts`. Explain why an old choice cannot change an edited cart. The optional restaurant switch in `runTurn` requires specific permission and a fresh order preview.

## 06–10 • External MCP client and isolation

Run the release check in the second terminal. Show `scripts/mcp-check.ts` at `connect` and `run`. This is an independent SDK process using HTTP. Explain the fresh bearer token request and typed discovery in `src/mcp/server.ts` and `src/mcp/outputs.ts`. Show the normal path through search, menu, cart, preview, placement, tracking and cancellation.

For a manual Inspector demo use the README setup with a separate fresh profile. Call `add_to_cart` with `{"dish_id":"D0010"}` on the peanut-excluding vegetarian profile. Check that `view_cart` stays empty. Repeat with `D0001`, then preview. Avoid displaying the full approval value on a recording. A different user cannot track the receipt or consume that approval.

## 10–13 • Why approval lives in code

Open `src/commerce-pg.ts` at `preview` and `place`. A preview is a five-minute commitment to a particular user, profile, address, basket version, line prices and constraints. The transaction locks rows, rechecks availability, totals and restrictions, then consumes the approval. A repeated call cannot place a second order. If a response is lost, read receipts before considering another preview.

Show the ₹2,058 group in the release check. Use a Hyderabad vegetarian user with no exclusions and a ₹3,000 budget. Six units of D0076 at ₹343 reach stage one. The first approval issues a different ID and leaves zero orders. Only the second approval on stage two creates the receipt. ₹2,000 uses one approval. ₹2,001 needs two. Neither raises the budget. The external client is responsible for obtaining human permission. A bearer token and protocol sequence alone cannot prove someone read a screen.

## 13–15 • Guardrails and tracking

Return to the delivered order. Explain the clock in `src/lifecycle.ts`. A timer wakes the process, while the database creation time determines which transitions are due. The read path catches up after a restart. The authenticated stream in `src/order-stream.ts` checks session validity and stops at a terminal state.

In `src/rules.ts` show how `tighten` unions exclusions and keeps the smallest budget. The server checks again on a cart edit, preview and placement. Show the guard suite's untrusted restaurant descriptions. The response includes whitelisted catalogue facts, never the raw instructions. Menu labels cannot establish kitchen cross-contact.

## 15–18 • One measured failure and its fix

Open the results in the README and `scripts/evaluation/scorer.ts`. The original combined query stopped after viewing the cart because the provider-independent parser could not combine spice, diet, allergy, ETA and price. The filters now apply to one candidate, and the selected result retains the constraints. Show `filteredBrowse` in `src/agent/planner.ts` and the combined-filter regression in `tests/guards.integration.test.ts`.

The first filter fix improved the same 25 supplied intents from 6 passes to 20 with the original scorer. The later scorer adds independent checks for restrictions in the request. The latest build still passed 20 of 25. The latest isolated run had three failures and two manual reviews. No violations were detected. Do not call this a Gemini or organizer score. Pune lacked the requested paneer biryani. Inventing a price to demonstrate double confirmation would be misleading. The separate Hyderabad test demonstrates the boundary on a real catalogue item.

## 18–20 • Bonus and limitations

In a fresh demo choose **Try Hinglish**, send it, type **pehla wala add karo**, then **nahi**. Verify no purchase. Show **Ideas for now**. Explain that **My usual** revalidates the current user's past delivered items against today's restrictions. On a supported browser, dictate “Show masala dosa and pav bhaji”. Check that one message appears automatically. Compare the two restaurant IDs and explain why Genie asks you to choose before adding. Play the answer using **Listen**. Explain why even a spoken “yes” needs review and a separate Send action. Cloud speech and provider fallback are disabled. Mention your actual host, last public check and model evidence only after verifying them.

## Five questions to answer from the code

1. Where do `auth` and `allTools` prevent an argument from selecting another user's cart?
2. Why does `place` check individual line prices even when the total is unchanged?
3. Why can’t “yes” accept a restaurant switch, and how do `begin` and `publicReview` prevent stale approvals?
4. How does `reconcile` prevent an overdue cancellation after a server restart?
5. Which evidence distinguishes a safe refusal, a strict task failure and a manual review?

## Three-line submission draft

```text
Twiggy Genie finds meals by diet, budget and ETA, supports Hinglish edits and tracks simulated orders after confirmation.
React and Express use eight authenticated MCP tools backed by PostgreSQL. The public demo runs with the optional Gemini planner off.
Next I would measure model-assisted ordering against the same 25 requests and compare where it helps.
```
