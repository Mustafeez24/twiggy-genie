# Publish one Twiggy service

Keep the contest links unlocked while testing. Use the existing public GitHub repository and a separate, seeded PostgreSQL database for the demo. The included [Render Blueprint](../render.yaml) requests one Free Node web service in Singapore. No additional database, background worker or AI gateway is provisioned.

## Before connecting the repository

1. Use a database you control. For a new database, run the README migration and seed once from your own machine with the official ZIP and private database variables. For an existing database check `npm.cmd run db:status`. Expect 120 restaurants and 3,000 dishes. Avoid importing private accounts into the demo. Test suites that create or change fixtures belong on a development database.
2. Keep `.env`, reports, SQLite files, voice recordings and the ZIP outside Git. Check `git status --short` and `git diff --cached --check`. Review the staged diff locally. Use a different signing secret for each deployment.
3. Push your reviewed changes. Check the **Twiggy checks** workflow. It uses a disposable Postgres service and downloads the organizer archive over HTTPS. The seed checks SHA-256 before reading its JSON. An unavailable download blocks CI, though a previously seeded hosted app can start without the ZIP.

## Render setup

1. In the [Render dashboard](https://dashboard.render.com/) create a Blueprint from the GitHub repo on `main`. Choose the root `render.yaml`. Rename the service if needed. Confirm **Free** and a total of zero before creating it. Stop if asked to select a paid resource.
2. Enter the **pooled** Neon connection string in the private `DATABASE_URL` field. The Blueprint generates `JWT_SECRET`. It uses the assigned `PORT` and `RENDER_EXTERNAL_URL`. Leave Gemini and Sarvam keys out. Never store database credentials in a browser variable, screenshot or GitHub issue.
3. The build installs development dependencies for TypeScript and Vite. The startup command `npm run start:offline` serves the compiled UI, REST, MCP and streaming chat in one process. It clears provider keys in that process and explicitly disables the planner and cloud speech. Browser voice remains available. Check the microphone, draft review and Listen button manually over HTTPS. PostgreSQL still needs a network connection. No tables or seed data change at startup.
4. Wait for healthy status. Open the assigned HTTPS URL in an incognito window. Avoid password gates, localhost tunnels and redirects on the submitted origin. Manual deployment is selected for code changes. After a new push, explicitly deploy the reviewed commit and compare the dashboard SHA with `git rev-parse HEAD`.
5. For another Node host use the same build and start commands, set `PUBLIC_BASE_URL` to the public HTTPS origin, and use the host-provided port. Only set `TRUST_PROXY_HOPS=1` behind one trusted proxy. Preserve Authorization, SSE and NDJSON without buffering. Allow an SSE request to stay open for at least three minutes. The app makes internal MCP requests to its own loopback listener and uses PostgreSQL for state.

## Verify the actual public link

Run from your Windows clone. The URL below targets the public demo. Use only a deployment you control. The checks create disposable users, simulated receipts and a randomly named test account on that target. Leave the development integration suites pointed at a separate database.

```powershell
$base = 'https://twiggy-genie-l3on.onrender.com'
Invoke-RestMethod "$base/api/ready" -TimeoutSec 120
Invoke-RestMethod "$base/api/voice/status"
npm.cmd run release:check -- --base $base --revision (git rev-parse HEAD)
if ($LASTEXITCODE -ne 0) { throw 'Resolve the failed API or MCP step first' }
npx.cmd playwright install chromium
$oldBase = $env:PUBLIC_BASE_URL
try {
    $env:PUBLIC_BASE_URL = $base
    npm.cmd run release:browser
    if ($LASTEXITCODE -ne 0) { throw 'Browser check failed' }
} finally {
    $env:PUBLIC_BASE_URL = $oldBase
}
```

The first check compares the first seven characters of the running Render commit with your local HEAD. A missing or different revision stops the check before test accounts are created. Verify the selected deployment in Render, wait for it to become healthy and rerun. On a local build without Render metadata, omit `--revision`.

Expect a revision match plus all nine release groups and six Chromium checks. The candidate also tests missing dosa varieties, ordinary dish questions and switching restaurants with a separate checkout approval. The external SDK client uses genuine Streamable HTTP. It checks both forbidden calls and positive outcomes, reads an SSE frame, exercises both approval stages and verifies a declined Hinglish cart. Playwright checks 390 px and desktop checkout, registration, saved settings, sign-in, live tracker recovery and typed Hinglish. No recordings or real model calls are required. Never run a local restart script against the public service.

For manual evidence, capture **Try demo** in a fresh browser, a safe search, the tool trace, cart review, a declined edit, a later confirmation and the delivered state. Check after a controlled restart with the same JWT secret and database. Reload after 3 minutes and verify the same order via `track_order` or the owner's receipts. Record the commit, UTC time, URL and outcomes in the progress log. Keep tokens, headers, emails, addresses and confirmation IDs out of screenshots.

## Free plan and recovery

[Render Free](https://render.com/docs/free) sleeps after 15 idle minutes and can take about a minute to start. A judge's first request can time out. Check the deployment after an idle period. The workspace has a shared monthly free-hour allowance. Review both hosting and Neon usage through **31 January 2027**. Free service is not a guarantee of continuous response. Use a lightweight local rehearsal if the host is cold, then verify the actual public URL before submitting. Do not submit a localhost link.

- If readiness fails, inspect whether the database URL is present and TLS verification works. Confirm the catalogue counts and that the schema has been migrated. Keep the secret out of logs.
- If MCP fails, confirm the exact `/mcp` path, a newly issued token, and a client supporting Streamable HTTP. Native clients omit Origin. Include only trusted, exact browser origins in `MCP_ALLOWED_ORIGINS` if needed. No wildcard CORS is enabled.
- If a review expires or the connection drops, check receipts before trying again. Obtain a new preview after any edit. Never retry a placement blindly.
- For a bad deploy, restore the last verified build with the same database and signing secret. Keep migrations additive. Do not drop or reseed a live database to fix a process failure.

## Provider checks are separate

The release configuration keeps external AI calls disabled. Deterministic catalogue searches, Hinglish, contextual cart edits, confirmation, tracking, favourites and time-based suggestions still work. Unrecognized requests can need a planner. Verify current free model access and quota **before** opting in. A future opt-in needs a server-side `GOOGLE_API_KEY`, a verified `GEMINI_MODEL`, explicit opt-in, a positive request allowance and `npm run start:bounded` on a separate development server. Keep both Sarvam flags false and its cap zero. Run the bounded protocol in the README only after approval. A real Gemini-backed eval must report actual calls and usage.
