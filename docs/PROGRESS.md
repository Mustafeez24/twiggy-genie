# Progress

| Milestone | Implementation | Local checks | Live evidence | Status / next work |
|---|---|---|---|---|
| M1 Auth/data | `src/server-pg.ts`, `src/db.ts`, `migrations/001_initial.sql` | Neon integration covers evaluator, signup/login/profile/logout; typecheck passed | Local Neon verified | Implemented locally; public deployment not tested |
| M2 Commerce | `src/commerce-pg.ts`, `scripts/seed.ts` | 6 DB integration tests; seeded twice without duplicates | Neon contains 120/3000 | Core path checked; full 15 scenario suite remains |
| M3 MCP | `src/mcp/server.ts` | Official SDK invoked all eight tools over HTTP | Local Neon endpoint | Passed locally; no public endpoint tested |
| M4 Agent | `src/server-pg.ts`, `src/web/main.tsx` | Typecheck/build | None | Gemini key unavailable; complete consent controller, trace presentation and review UI |
| M5 Guardrails | `src/commerce-pg.ts` | 6 DB tests cover isolation, allergen, budget, replay, high-value stage | None | Add race and injection regression coverage |
| M6 Evaluation | `scripts/eval.ts` | Harness not run | None | Not an agent eval yet; implement exact 40-case production-path scoring |
| G1 trace | `src/server-pg.ts`, `src/web/main.tsx` | Not verified | None | Server emits tool events; UI wiring remains partial |
| G2 history | — | — | — | Not implemented |
| G3 SSE tracking | — | — | — | Not implemented |
| Hinglish bonus | — | — | — | Not verified/implemented |
| Time suggestions | — | — | — | Not implemented |
| Voice | — | — | — | Deferred |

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
