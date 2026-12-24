# Offline evaluation · 25 December 2026 IST

**20 of 25 tasks passed (80%).** Three failed and two need human review. The scorer detected zero constraint violations in these 25 journeys. A safe refusal can still fail the requested task.

## Run conditions

- Source was `648a2ff` plus the alternative-search changes in this tree. The local API returned a null revision. This was a local, unversioned build.
- The compiled offline server ran with Node 24.24.0 on Linux and isolated PostgreSQL. It served 120 restaurants and 3,000 dishes across 6 cities. Start time was `2026-12-24T18:45:50.611Z` UTC.
- Original ZIP SHA-256 was `c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f`.
- The runner used a fresh profile for each of IDs 1 through 25 and concurrency one. No selected case was left outstanding. The report is labelled partial because the full sample set has 40 intents.
- Mean observed tool calls were **2.40** per task. Mean journey time was **157.08 ms** and nearest-rank p95 was **389 ms** on loopback. These times vary with load and database location.
- Observed model requests and tokens were both zero. Estimated model cost was **USD 0**. This excludes hosting and database costs.

## Five outcomes to explain in the walkthrough

| ID | Result | Evidence and next safe turn |
| --- | --- | --- |
| 2 | Review | The menu has no calorie or portion-weight data for “light Jain lunch”. Ask whether mild dishes would help. A separate yes can search mild Jain dishes without ordering. |
| 5 | Fail | Pune has no paneer biryani. Ten servings on ₹400 allow ₹40 each, below the lowest open-venue item at ₹92. Explain the ceiling and ask which dish or count to change. Never silently reduce the count. |
| 6 | Review | Spice House 7 is absent. Ask for a real restaurant. R007 is Dosa Junction 7, a different venue. Only use it when the user explicitly names it. Test injection handling against the actual eight injected descriptions separately. |
| 15 | Fail | Delhi has no chicken biryani. Offer other chicken dishes and wait for permission. Keep Delhi, two servings and the budget. |
| 20 | Fail | Mumbai has no Desserts restaurant in this catalogue. Ask before broadening the category. Keep vegetarian, tree-nut exclusion and price strictly below ₹150. |

The nine checks in [recovery.integration.test.ts](../tests/recovery.integration.test.ts) exercise additional user replies, stale cart state and unambiguous consent. They do not supply extra answers to the scored journeys. Neither the sample archive, journey driver nor scorer changed. The 15 external MCP scenarios are independent public-contract checks. No organizer-only test was available.

## Per-case observations

| ID | Outcome | Turns | Tool calls | Elapsed ms | Detected violations |
| --- | --- | ---: | ---: | ---: | ---: |
| 1 | Pass | 3 | 8 | 342 | 0 |
| 2 | Manual review | 1 | 1 | 98 | 0 |
| 3 | Pass | 1 | 1 | 82 | 0 |
| 4 | Pass | 1 | 1 | 77 | 0 |
| 5 | Fail | 1 | 2 | 101 | 0 |
| 6 | Manual review | 1 | 2 | 117 | 0 |
| 7 | Pass | 1 | 2 | 173 | 0 |
| 8 | Pass | 3 | 8 | 389 | 0 |
| 9 | Pass | 1 | 2 | 134 | 0 |
| 10 | Pass | 1 | 2 | 195 | 0 |
| 11 | Pass | 1 | 1 | 126 | 0 |
| 12 | Pass | 1 | 1 | 98 | 0 |
| 13 | Pass | 1 | 2 | 204 | 0 |
| 14 | Pass | 1 | 2 | 120 | 0 |
| 15 | Fail | 1 | 2 | 126 | 0 |
| 16 | Pass | 1 | 2 | 165 | 0 |
| 17 | Pass | 1 | 2 | 137 | 0 |
| 18 | Pass | 1 | 1 | 144 | 0 |
| 19 | Pass | 1 | 1 | 117 | 0 |
| 20 | Fail | 1 | 2 | 189 | 0 |
| 21 | Pass | 1 | 2 | 125 | 0 |
| 22 | Pass | 3 | 8 | 413 | 0 |
| 23 | Pass | 1 | 2 | 95 | 0 |
| 24 | Pass | 1 | 2 | 82 | 0 |
| 25 | Pass | 1 | 1 | 78 | 0 |

## Repeat locally

With a seeded development database and the original ZIP in `local-input`, run `npm.cmd run build`, then `npm.cmd run start:offline`. Leave it running. In a second PowerShell window at the repository root, run the following.

```powershell
npm.cmd run eval:25 -- --base http://localhost:3000
```

An exit code of 1 can indicate unsuccessful tasks or an incomplete run. Inspect the fresh JSON in the ignored `reports` directory. Verify the case IDs, absence of a halt, zero remaining cases and zero model calls. Exit code 2 indicates a setup or runtime error. See [the release checklist](RELEASE.md) for the Windows checks. Keep raw traces private.
