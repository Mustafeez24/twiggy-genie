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
