# 20-minute practice walkthrough (current prototype)

1. (2 min) Explain this is simulated ordering and show `/api/health` and `/api/ready` after seeding.
2. (3 min) Show `src/commerce-pg.ts`: `eligible` applies saved diet/allergen labels and `add` checks city, open state, single-restaurant cart and total in a locked PostgreSQL transaction.
3. (3 min) Run the evaluator token PowerShell example in README twice; explain each call creates an isolated identity and empty cart.
4. (4 min) Connect an official MCP SDK client. `src/mcp/server.ts` registers exactly eight tools and `handleMcp` uses the Streamable HTTP transport. Show `get_menu` and `view_cart`.
5. (3 min) Explain preview binding and staged approval in `src/commerce-pg.ts` `preview`/`place`. A model prompt cannot override server rules. For external clients, the bearer protocol caller represents the consent step.
6. (3 min) Show the light React shell and explain the unfinished review UI and provider-key dependency honestly.
7. (2 min) Report only checks in `docs/PROGRESS.md`. No real evaluation or live deployment has been verified.

Practice questions: Why are catalog IDs used for mutations? Which function enforces peanuts? What invalidates a preview? What does the second high-value confirmation do? Which claims remain unverified?
