# Progress

## 24 December 2026 IST · Build verification

The footer now links to readiness. The client compares the HTML build stamp and server revision with a reviewed commit. The local verification rejected a mismatched target and a stale page. Added release checks for a second approval at ₹2,176, cancellation and a Chromium virtual microphone recording. The evaluation summary lists unresolved IDs. See the [current results](../README.md#release-checks-and-free-hosting) for separate test and task denominators. Recheck the published revision after deployment.

## 24 December 2026 IST · Candidate for 169116c

Local replay of the original revision passed 297 Vitest checks. The intermediate audit added nine and this release added six. The [README evidence table](../README.md#release-checks-and-free-hosting) records the separate 25-intent result, launchers, browser, guard, external MCP and restart checks. A test that removed the model name affected a later mock rate-limit case. Restoring environment stubs before each chat test isolated the cases.

The public browser stopped at a Cloudflare human verification challenge. Leave the new revision marked pending until a clean browser and a separate SDK process reach Render. The patch includes no database migration, hosted credentials, vendor calls during tests or automatic deployment.

## Local release audit · 24 December 2026 IST

The four conversational regressions reproduced using the offline server. The replay now returns filtered dishes, resolves the first Pav Bhaji to ₹92, sets two servings to ₹184, and issues a fresh preview for each spoken checkout request. Only a later explicit approval places the simulated order. The ETA ceiling also survives edits and the final availability check.

An expanded test run reached the per-IP limit on a shared test server. Each integration suite now owns its listener, rate window and temporary PostgreSQL schema. Production request limits are unchanged. See the [verification table](../README.md#release-checks-and-free-hosting) and [measured evaluation](../README.md#reproducing-the-evaluation). The deployment check and the local results are recorded separately.

## Conversational edits and spelling · 23 December 2026 IST

Reproduced three failures on the previous controller. “Double it” left a ₹272 Chilli Paneer (Combo) at one portion, and both “doas” and “dossa” failed to suggest Dosa. The new controller uses the current cart line, updates through authenticated MCP and requests a new preview. Two portions cost ₹544. Doubling again would exceed the ₹1,000 budget, so the cart stays at two. Accepting a spelling only searches. It never approves an earlier checkout.

Applied independently to a clean copy of 2b33d22. Typecheck, production build, 234 Vitest checks, all 18 Chromium scenarios and all eight local release groups passed. The optional legacy SQLite import check was skipped. Browser coverage includes the correction and over-budget doubling flows at 390 and 1360 pixels. The tests used isolated PostgreSQL, simulated orders and no external model or voice calls. Deployment remains separate.

The local evaluation of IDs 1–25 still had 20 passes, 3 failures with no eligible result (5, 15 and 20), and 2 manual reviews (2 and 6). No constraint violations were detected. The 25 requests averaged 2.40 tool calls and 101.88 ms, with p95 of 264 ms. Observed model calls and tokens were zero. Cost was unpriced.

## Release candidate based on 37dff25 · 23 December 2026 IST

- M2–M4 now support restaurant-specific menu questions, conversational dish searches, narrower follow-ups, expired-list checks and a separate approval to replace the basket. M5 validates the entire replacement inside one PostgreSQL transaction. The eight tool names are unchanged.
- A fresh application of the patch passed typecheck, build and 145 Vitest tests including all 70 guard tests. One optional private SQLite import check was skipped. All 16 browser scenarios passed. Restart and replay checks passed. The release subset passed 8 API and MCP groups and 6 browser scenarios locally. Local fixtures accepted a matching revision and rejected a mismatched revision before creating users.
- M6 passed 3/3 smoke cases. Of the first 25 supplied requests, 20 passed, 3 failed and 2 require review. No constraint violation was detected. See the [benchmark](../README.md#combined-food-filters-and-evaluation-with-providers-disabled). External providers and voice stayed disabled.
- The earlier public checks below remain historical. A new public check found the correct seed counts and voice off. “Onion dosa” and “Do you have rasmalai?” still returned the generic clarification. Deploy the reviewed commit manually and follow [the release procedure](RELEASE.md). Live model access, quota, restart recovery on the host and availability through 31 January remain unverified.


Suggested commit — `feat: improve menu follow-ups, guard restaurant switches and verify deployed revisions`.

## Dosa varieties · 23 December 2026 IST

On the public service, MCP Inspector CLI 2.20.0 listed eight tools using Streamable HTTP and a fresh evaluator profile. In Bengaluru with a ₹500 vegetarian profile excluding peanuts, search returned 0 matches for “onion dosa”, 0 for “rava dosa” and 15 for “dosa”. The test session was signed out.

The previous chat flow stopped after viewing the cart. The local fix recognises common dosa varieties and maps “rave” and “rawa” to “rava” in dosa searches. A missing variety offers a separate search. Tests check that the broader results respect limits, that old choices expire and that no substitute enters the cart automatically. Three mock-provider tests now use longer prompts to exercise the same planner and fallback assertions.

Local verification passed typecheck, production build, 133 Vitest tests and 15 Chromium tests. One optional test was skipped. No live AI or speech requests were made.

## Public deployment · 23 December 2026 IST

[Open Twiggy Genie](https://twiggy-genie-l3on.onrender.com) · [Source at 8f85210](https://github.com/Mustafeez24/twiggy-genie/tree/8f852104473cfe657e014a2fd1548656a271f21a) · [Repeat the checks](RELEASE.md#verify-the-actual-public-link)

The release checks ran against Render at approximately 01:40 IST (20:10 UTC on 22 December). PostgreSQL reported connected. Readiness returned 120 restaurants, 3,000 dishes and six cities. Voice was off. All receipts were simulated.

- **7/7 public API and MCP groups passed.** The official SDK connected over Streamable HTTP. Requests without credentials received HTTP 401. The checks exercised all eight tools, fresh carts, menu and diet filters, budget and allergen rejection, approval ownership and replay, tracking, an SSE event, cancellation, two approvals for ₹2,058 and a declined Hinglish checkout.
- **4/4 public Chromium scenarios passed in 51.4 seconds.** The first browser attempt failed before navigation. The runner used its environment's proxy and trusted CA for the rerun. No application change was needed. Both 390 px and 1360 px covered a budget rejection, decline, confirmation and tracker recovery after reload. The other two scenarios covered account preferences across sign-out and sign-in, and typed Hinglish.
- **Additional browser check.** “Ideas for now” returned three late-night vegetarian street food suggestions in Bengaluru. The trace showed cart and search calls. “Add all three” produced three lines at ₹92 each. Declining kept the ₹276 cart and the app confirmed no order was placed.

These checks used disposable accounts and no Gemini or Sarvam calls. The 25-intent benchmark remains local. Hosted restart recovery, idle wake-up time, external GUI use and live model quality were not measured here.

| Milestone | Implementation | Local checks | Live evidence | Status / next work |
|---|---|---|---|---|
| M1 Auth/data | `src/server-pg.ts`, `src/db.ts`, `migrations/001_initial.sql` | Neon integration covers evaluator, signup/login/profile/logout; typecheck passed | Public registration, saved preferences and login passed | Check future releases |
| M2 Commerce | `src/commerce-pg.ts`, `scripts/seed.ts` | Seed and ordering scenarios passed | Public menu, price, filters and positive ETA passed | Check other cities |
| M3 MCP | `src/mcp/server.ts`, `src/mcp/outputs.ts` | SDK discovered all eight tools over HTTP | Public SDK checks passed. Inspector CLI listed all eight tools and ran searches. | Optional GUI demo |
| M4 Agent | `src/agent/order.ts`, `src/agent/planner.ts` | Chat and consent tests passed | Public multi-turn checkout and refusal passed | Gemini disabled on Render |
| M5 Guardrails | `src/commerce-pg.ts` | 70 candidate guard checks passed | Public diet, allergy, budget and approval checks passed | Hidden cases unknown |
| M6 Evaluation | `scripts/eval.ts`, `scripts/evaluation/` | 20/25 with models disabled, 3 failed, 2 for review | Pending | Separate model run after quota and authorization |
| G1 trace | `src/agent/chat.ts`, `src/web/main.tsx` | Local streamed tool events and answer lines | Public tool trace and NDJSON frames verified | Per-frame latency unmeasured |
| G2 suggestions | `src/agent/suggestions.ts` | Owner isolation and eligibility checks passed | Pending | Try after simulated delivery |
| G3 SSE | `src/order-stream.ts`, `src/web/OrderTracker.tsx` | Lifecycle and restart passed | Public SSE event and tracker reload passed | Test a controlled host restart separately |
| Hinglish | `src/agent/hinglish.ts` | Controller and Chromium checks passed | Public selection and refusal passed | Try free-form variations |
| Meal suggestions | `src/agent/suggestions.ts` | Five time windows and results checked | Public late-night suggestions passed | Try other meal windows |
| Voice and backup | `src/sarvam/`, `src/web/Voice.tsx` | Simulated providers and browser audio passed | Disabled | Keep off until requested |

## Multi-item ordering and CI follow-up · 23 Dec 2026 IST

The previous GitHub run on `ba685da` hit 17 five-second test timeouts. Five integration suites now share a loopback listener within each file and close it after the suite. The provider stubs, real MCP path and assertions remain in place. The default CI timeout for tests without their own timeout is 15 seconds. The [follow-up GitHub Actions run](https://github.com/Mustafeez24/twiggy-genie/actions/runs/51153589925) passed on `8f85210`.

The local suite passed 126 tests with one optional import check skipped, plus 14 browser tests. A fixed late-night meal window reproduced three eligible Bengaluru suggestions at ₹92 each. One MCP edit produced a ₹276 preview. Declining left zero orders. Other checks cover combined budgets, duplicates, blocked items, stale lists and restaurant mismatches.

Suggested commit `fix: add multiple suggestions atomically and reuse HTTP listeners in integration tests`.

## Release rehearsal · 23 Dec 2026 IST

An isolated PostgreSQL run passed typecheck, production build, 121 Vitest tests, 13 browser tests and the restart/replay check. The legacy SQLite import assertion was skipped. The external HTTP release harness passed all seven groups and the four deployment-browser scenarios were rerun locally. The 25-case provider-disabled selection is recorded in README. No live provider calls, GitHub Actions run, third-party GUI connection or hosted deployment were verified in this rehearsal.

The patch adds HTTP validation, persistent preview restrictions, complete ingredient lists, receipt recovery, external checks, CI, a Render Blueprint and walkthrough notes. Next, deploy the reviewed commit and run the public checks in [RELEASE.md](RELEASE.md). Check quota separately before enabling Gemini. Keep speech disabled.

Suggested commit `feat: harden checkout and add release verification and free hosting setup`.

## Actual checks (2026-12-22)

- Neon connectivity: passed; PostgreSQL 18.7. URL and credentials were not printed.
- `npm.cmd run migrate`: passed; 15 tables present.
- `npm.cmd run seed` twice: passed; each report 120 restaurants, 3,000 dishes, six cities, 9 closed and 430 spice-zero dishes.
- `npm.cmd run migrate:sqlite` twice: passed; imported 27 users, 5 cart lines, 6 orders, 6 order lines and 6 confirmation records; counts remained stable on rerun. SQLite source was opened read-only and preserved.
- `npm.cmd test`: 6 Neon integration tests passed, including evaluator isolation, signup/login/profile/logout, diet/budget guards, normal placement, and two-stage high-value approval.
- `npm.cmd run typecheck` and `npm.cmd run build`: passed.
- Local `/api/health` and `/api/ready`: passed; 120/3000/6 counts.
- `npm.cmd run mcp:test`: passed SDK discovery and actual calls to all eight tools, including cancellation.
- `npm.cmd run persistence:test`: passed; restarted the server process and retrieved the placed order with its original bearer token.
- Still not run: live Gemini, browser checks, real eval, public deployment.

Next action: finish frontend preview confirmation, chat persistence/consent and order SSE/simulator. Suggested commit: `feat: migrate Twiggy Genie commerce to Neon PostgreSQL`.

## 22 December — chat and approval milestone

The local Gemini search diagnostic passed on the developer's machine. The new controller uses an SDK client over HTTP, validates provider arguments and stores user-scoped history. The model never receives approval tools. A separate server check handles a current review and binds it to the login session. The second stage needs its own human action. Cart edits run in one transaction.

Verified against disposable PostgreSQL 18.7 with simulated Gemini responses. Typecheck and build passed, 17 tests passed and one original SQLite import check was skipped. The eight-tool SDK smoke test and restart persistence passed. A Chromium check at 1280 and 390 pixels covered recommendations, selection, reload, decline, review and simulated confirmation. The external browser harness is separate from the repository test runner.

Next, verify the updated planner with real Gemini, add the order simulator and live status updates, then evaluate at least 25 organizer intents. No competition results or deployment are claimed.

Suggested commit — feat: add consent-controlled Genie chat and transactional MCP cart edits

## 22 December — Gemini search diagnostics

The separate connectivity check passed, while the first live website search returned a generic provider error. The original HTTP status was unavailable. Simplified the tool declaration, kept server-side argument validation, added safe diagnostics and allowed read-only catalogue lookup on simple browse requests during provider failures. Verified against local PostgreSQL with simulated provider responses. The test run passed 26 cases and skipped one optional legacy import check. Chromium exercised the success path and a simulated HTTP 400 response. The updated Gemini request still needs a live check.

## 22 December — order simulator and live tracking

The developer verified the ₹272 checkout after Gemini returned HTTP 503 and the catalogue fallback returned results. The budget rejection preserved the cart, a stale yes failed, decline left the cart intact, and fresh consent placed one simulated order.

Codex implemented the accelerated simulator, authenticated event stream, in-chat timeline and owner-scoped cancellation. The first integration run exposed a timestamp serialization error with MCP structured content. Converting dates to ISO strings fixed the failure.

Local PostgreSQL checks passed 31 tests with one optional legacy-import test skipped. The browser harness used simulated provider replies. Desktop Chromium observed the real 15-second acceptance, reconnected after a server restart and restored all five timestamps on reload. The harness advanced only its own test order clock for the later stages. Mobile Chromium verified cancellation and refresh. The external harness is separate from the repository test suite. Public hosting, live model reliability and measured intent evaluations still need verification.

Suggested commit — feat: simulate order progress and stream private tracking updates

## 22 December — accounts and responsive ordering

Added sign-up, sign-in, logout, editable delivery preferences, a fresh demo entry point, selectable catalogue results and quantity controls. Wide screens show a side cart. Small screens use a cart drawer. Profile edits and new chats invalidate pending checkout approval. A blocked quantity change now explains how to review the unchanged cart instead of inviting an ambiguous yes.

The isolated PostgreSQL run passed 34 Vitest checks with one optional legacy import skipped. TypeScript and the production build passed. All three Playwright tests passed in Chromium with provider keys disabled, including 390 px and 1360 px checkout, budget rejection, decline, confirmation, tracking after refresh and account restoration. A separate Chromium run with simulated model output also exercised mobile cart edits, profile changes and starting a fresh chat. No live model or public hosting checks were performed in this milestone.

Next, measure sample intents after checking model quota and verify the deployed app and remote MCP endpoint from outside the host.

Suggested commit — feat: add account settings and responsive ordering with browser tests

## 22 December — recent chats and reliable dish choices

Opening the page starts a fresh conversation. The same happens after 30 minutes without a message when no draft or dialog is open. The last 24 hours of archived chats are available read-only by owner. Existing reviews expire, the cart stays, and an active delivery can still be tracked. New web demos can resume via a one-day cookie. Signing out revokes access. The new SVG tab icon uses the Twiggy Genie mark.

Before the fix, two isolated regression tests failed. “Need briyani” timed out with a simulated provider timeout. “Third one” missed the displayed third dish when the simulated next call returned HTTP 503. Common searches now use validated MCP catalogue filters and ordinal choices use the current result list. Other requests can still require Gemini. No live provider reliability improvement is claimed.

After the fix, typecheck and build passed. Vitest passed 39 checks on isolated PostgreSQL with one optional legacy test skipped. Six Chromium checks passed with provider keys disabled, including fresh chat on reload, simulated inactivity, history on desktop and mobile, refusal of old approvals, the favicon resource and demo recovery in a new tab. These are regression checks, separate from the 40 supplied intents. Next, measure intents under an agreed provider budget and verify public deployment.

Suggested commit — fix: add recent chat history, reliable menu choices and a Twiggy tab icon

## 22 Dec 2026 • Evaluation runner and multi-portion ordering

A regression against the previous selection logic reproduced a lost quantity on a Mumbai request for two portions. The first failure excerpt from the integration test was:

```text
AssertionError: expected 1 to be 2 // Object.is equality
expect(selected.cart.lines[0].quantity).toBe(2);
```

The selection handler added one item regardless of the request. It now carries servings into the option price, selection and preview. The test passes. The subsequent smoke run selected two portions at ₹184 each and stored one order for ₹368 after confirmation. A separate regression checks that a missing restaurant does not result in a silent substitution.

The first smoke report (16:55:52 UTC) flagged a missing receipt ETA. The evaluator had applied the cart schema to an order. The corrected scorer validates ETA on choices and carts, independently computes travel time, and compares the saved receipt with the approved items and total. A test still catches an incorrect displayed ETA.

Verification against a disposable seeded PostgreSQL database included typecheck, build, 49 passing Vitest tests, one optional SQLite import check skipped and 6 passing Chromium tests. The 16:59:53 UTC smoke report passed 3/3 with no violations and no provider calls. A call cap below the selected case count was rejected before network access.

Next, verify free quota before a small live test and the required 25 or more measured cases. Publish actual numbers, review uncertain cases, and verify deployment separately. No live model quality, hidden score or ranking is inferred here.

Suggested commit — feat: add independent ordering evaluations and preserve requested portions

## 22 Dec 2026 • Ordering regression suite

The initial run against d72de6e passed 16 of 19 tests. A bare valid token reached MCP negotiation (HTTP 406 instead of 401). A ₹1 increase paired with a ₹1 decrease passed the old total-only price check. Closing a restaurant between the preview and first high-value approval still issued a second prompt. The last case created no order but offered a stale quote.

REST and MCP now share bearer validation. Both stages of checkout compare every priced line and revalidate availability. The test harness also checks simultaneous previews and expired sessions. Eight tools have field-level output schemas. The test-only PostgreSQL adapter creates an isolated schema, loads the official archive and sets the search path locally inside each transaction.

After the changes, 21/21 dedicated checks passed on an initially empty disposable database with no public tables or test schemas left behind. Typecheck and production build passed. The seeded full run passed 70 Vitest tests with one optional import check skipped, six Chromium tests and three model-disabled smoke cases. The restart test recovered exactly one receipt and rejected replay. No model requests or live deployment checks were performed.

Next, check available free quota and run a small live sample before measuring at least 25 intents. Check public deployment separately.

Suggested commit — fix: validate checkout snapshots and add MCP ordering regression coverage

## 22 Dec 2026 • Hinglish, previous orders, meal suggestions and opt-in speech

Added optional voice input, reviewable drafts, spoken replies and a read-only fallback for transient Gemini failures. Common Hinglish requests, corrections and meal suggestions run through the existing authenticated MCP client. The tests exercise multiple ingredient exclusions, question marks on an affirmative, stale approval after a blocked quantity change, the recording cancel path and audio playback after a rate-limit response.

Typecheck and production build passed. On a disposable PostgreSQL database, 89 Vitest checks passed with one optional import check skipped. All nine Chromium checks passed at desktop or mobile widths. Restart persistence and three model-disabled sample journeys passed. No live provider, quota, public deployment or full evaluation was tested. The next step is a short live speech check using verified credits, followed by measured agent evaluations and hosted client verification.

Suggested commit — feat: add Hinglish ordering, meal suggestions and optional Sarvam voice

## 22 Dec 2026 • Dish search relevance

A browser report showed desserts for “briyani”. The original filter searched a combined dish, venue and cuisine string. The browser test checked the entire result card and accepted a match in the restaurant name. The new check inspects the dish title and covers an empty result in Bengaluru, a separate request for alternatives and a successful search after changing the city to Hyderabad.

Updated `src/food-query.ts`, the shared commerce search, the planner, controller and result controls. Search keeps the selected city, dietary restrictions and budget. Corrections do not create dishes or modify the original seed. The six targeted scenarios check the real local HTTP MCP route with external models disabled. Live deployment and the full agent evaluation are still pending.

Suggested commit — fix: distinguish menu dishes from venue names and offer explicit alternative searches

## 22 Dec 2026 • Voice availability and safe errors

Two live microphone transcripts were reported by the developer. The original generic failure did not identify the provider response or server allowance at failure time. Playback with the live account is still unverified. The app now checks the shared process allowance when the voice window opens and before playback, refreshes after recording, and reports a local cap separately from provider or browser failures. No billing, model, retry or cap changes were made.

## 22 Dec 2026 • Short quantities and checkout requests

The old controller treated a bare number as a menu selection and sent “need 2” and “place the order” to the search planner. Codex helped add local handling and regression tests for these turns. After a list, a bare number selects the corresponding item. After a single-item review it sets the quantity. Multiple items require clarification. The controller checks the cart version, reuses the commerce constraints and obtains a fresh preview after the edit. A checkout request always reviews the current cart and waits for separate confirmation.

Use a development database and run npm.cmd run test:guards -- -t "Short quantities|Checkout phrases" with the organizer ZIP available. These tests exercise authenticated HTTP MCP with providers disabled. They include the ₹228 to ₹456 cart correction, cancellation, stale reviews and an explicit approval.

## 23 December 2026 IST · Combined filters

Codex compared the same 25 local journeys with provider calls disabled and the scorer unchanged. Before the fix, 15 journeys reported model_disabled. Case 1 stopped before search. The chat controller now combines supported bounds for catalogue searches, explains direct ingredient conflicts and offers quantity-priced options. Unsupported modifiers still need a planner or clarification.

Typecheck and production build passed on a freshly patched copy. Temporary PostgreSQL and Chromium ran 114 passing Vitest tests, one optional legacy import test skipped, and 13 passing browser tests. The 25-case result rose from 6 passes to 20, with 3 failures and 2 reviews documented in the README. The real provider run, public deployment and remote client verification remain pending.
