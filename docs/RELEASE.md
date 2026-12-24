# Release checklist for Twiggy Genie

Use one public [web app](https://twiggy-genie-l3on.onrender.com) and the same origin for `/mcp`. Do not submit a localhost link. Keep the real provider switches off for the release rehearsal.

## Local verification on Windows

Use Node 24, Git and a **development** PostgreSQL database with the original ZIP under `local-input`. See [setup](../README.md#local-setup-powershell) if starting fresh. Keep credentials in the private `.env`. The scripts create disposable accounts, carts and simulated orders. The guard suites require permission to create and remove their own test schemas. Run the integration suites on development data only.

In a clean PowerShell terminal from the patched repository, stop any older local server. This sequence assumes an already migrated and seeded development database. For a new development database, run `npm.cmd run migrate` and `npm.cmd run seed` after installation.

```powershell
function Invoke-TwiggyNpm {
    & npm.cmd @args
    if ($LASTEXITCODE -ne 0) { throw "Failed npm step $args" }
}
Invoke-TwiggyNpm ci --include=dev
Invoke-TwiggyNpm run audit:secrets
Invoke-TwiggyNpm run typecheck
Invoke-TwiggyNpm run build
Invoke-TwiggyNpm run check:modes
Invoke-TwiggyNpm run test:threads
Invoke-TwiggyNpm run persistence:test
npx.cmd playwright install chromium
if ($LASTEXITCODE -ne 0) { throw 'Chromium installation failed' }
$env:TWIGGY_FULL_TRACKING = '1'
try { Invoke-TwiggyNpm run browser:test }
finally { Remove-Item Env:TWIGGY_FULL_TRACKING -ErrorAction SilentlyContinue }
$env:PORT = '3000'
$env:PUBLIC_BASE_URL = 'http://localhost:3000'
npm.cmd run start:offline
```

The two-worker thread run includes the guard, language, Sarvam and chat suites. This is an alternative to the default fork pool after one Windows worker stopped unexpectedly. It keeps the same assertions and timeouts. The optional legacy SQLite check requires the original private import. No browser needs to be open. For a quick repeat of only the safety tests run `npm.cmd run test:guards -- --pool=threads --maxWorkers=2`.

Leave the server running. Use a second PowerShell window at the repository root.

```powershell
$base = 'http://localhost:3000'
$env:PUBLIC_BASE_URL = $base
Invoke-RestMethod "$base/api/ready"
Invoke-RestMethod "$base/api/voice/status"
npm.cmd run release:proof -- --base $base
if ($LASTEXITCODE -ne 0) { throw 'Check the build, readiness and provider settings' }
npm.cmd run release:check -- --base $base
if ($LASTEXITCODE -ne 0) { throw 'Release checks failed' }
npm.cmd run mcp:external -- --base $base --expiry
if ($LASTEXITCODE -ne 0) { throw 'External MCP checks failed' }
$env:TWIGGY_FULL_TRACKING = '1'
try {
    npm.cmd run release:browser
    if ($LASTEXITCODE -ne 0) { throw 'Browser checks failed' }
} finally {
    Remove-Item Env:TWIGGY_FULL_TRACKING -ErrorAction SilentlyContinue
}
$started = Get-Date
npm.cmd run eval:25 -- --base $base
$evalExit = $LASTEXITCODE
if ($evalExit -gt 1) { throw 'Evaluation setup or runtime failure' }
$report = Get-ChildItem reports/eval-*.json |
    Where-Object { $_.LastWriteTime -ge $started } |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1
if (!$report) { throw 'Missing fresh evaluation report' }
$run = Get-Content -Raw -Encoding UTF8 $report.FullName | ConvertFrom-Json
$run.summary | Format-List
if ($run.summary.attempted -ne 25 -or $run.halt -or $run.remaining.Count -gt 0 -or
    ($run.selected -join ',') -ne ((1..25) -join ',') -or
    $run.base -ne $base -or $run.summary.observed_model_calls -ne 0) {
    throw 'Unexpected run. Check the selected cases, target and model settings.'
}
if ($run.summary.intents_with_violations -gt 0) { throw 'Review the reported constraint violations' }
```

For a completed offline run, exit code 1 from `eval:25` means at least one unsuccessful or review case. Inspect the full summary and failure IDs. Verify that all 25 ran, including the failures. The measured reference is 20 passed, 3 failed, 2 review, zero detected violations. Never check in reports, private user data or bearer tokens. The 15 public-contract scenarios are independent of the organizer's private tests. The slow client checks a real 300-second expiry. No provider credentials are required. For a quicker second pass, omit the external client’s `--expiry` and leave `TWIGGY_FULL_TRACKING` unset. That skips wall-clock expiry and delivery proof.

## Deploy the reviewed revision

1. Review the staged changes and the credential scan from a full clone. Confirm the public repo contains no private input, recording or report. Keep the existing seeded Neon database and JWT secret. This release adds no migration.
2. After pushing, check the GitHub workflow. Sync the existing Render Blueprint using [render.yaml](../render.yaml) and check the actual web service. Build with `npm ci --include=dev && npm run build`. Start with `npm run start:production`. Use `/api/ready` for health. Keep the free instance selection. A manual deployment of the reviewed commit is required.
3. Keep the pooled `DATABASE_URL` and signing secret private. Leave both Gemini opt-ins false, keys unset and caps zero. Production disables Sarvam. The [provider settings](../README.md#production-provider-settings) describe a separate future opt-in. `start:offline` is a hard override for emergencies.
4. Wait for readiness. A Render cold start can delay the first request. Check the site from a separate network or a clean browser. If the API returns a login, verification page or HTML, stop and investigate public access. A judge's machine client must get JSON and MCP without entering a browser challenge. Do not weaken bearer authentication.

## Verify the actual public link

Run only on your own deployment. The following read-only preflight compares the current checkout and the live version before any fixture creation. The subsequent tests create disposable profiles, a randomized registration and simulated orders. All chat tests opt out of models. Speech tests use browser stubs and intercepted cloud responses.

```powershell
$base = 'https://twiggy-genie-l3on.onrender.com'
$sha = git rev-parse HEAD
if ($LASTEXITCODE -ne 0) { throw 'Use the reviewed Git checkout' }
if (git status --porcelain) { throw 'Commit the reviewed files before checking the deployed revision' }
npm.cmd run release:proof -- --base $base --revision $sha
if ($LASTEXITCODE -ne 0) { throw 'Check the site, UI stamp, API revision and provider settings' }
```

The new footer shows **Build** and seven hexadecimal characters on Render. Compare these with the release commit and the revision from the footer link. A build without a valid Render SHA shows **Build details** and the API returns a null revision. A pre-patch page such as the reported `169116c` has no HTML marker. Do not set a fake revision to pass this check. Check the active deployment and rebuild the static files if either side is stale.

After the read-only check succeeds, run the following from the same terminal. It writes simulated test records.

```powershell
npm.cmd run release:check -- --base $base --revision $sha
if ($LASTEXITCODE -ne 0) { throw 'Resolve the failed HTTP or MCP step' }
npm.cmd run mcp:external -- --base $base --revision $sha --expiry
if ($LASTEXITCODE -ne 0) { throw 'Inspect the failed public-contract scenario' }
$oldBase = $env:PUBLIC_BASE_URL
$oldTracking = $env:TWIGGY_FULL_TRACKING
try {
    $env:PUBLIC_BASE_URL = $base
    $env:TWIGGY_FULL_TRACKING = '1'
    npm.cmd run release:browser
    if ($LASTEXITCODE -ne 0) { throw 'Review the failed browser scenario' }
} finally {
    $env:PUBLIC_BASE_URL = $oldBase
    $env:TWIGGY_FULL_TRACKING = $oldTracking
}
```

Expect a revision match, ten release groups, fifteen separate client scenarios and fifteen release browser cases with full tracking. The browser set overlaps the 32 local cases and adds a high-value checkout and a virtual microphone. Do not add these suite totals. The short browser run skips the 180-second delivery test. An optional [Inspector connection](../README.md#independent-client-checks) uses the same Streamable HTTP URL and a newly issued test bearer.

## Final incognito smoke checklist

- [ ] Start a fresh private session on the HTTPS homepage. Verify **Try demo**, a blank conversation and an empty basket. No login or verification wall should block a judge.
- [ ] Try the default Bengaluru vegetarian profile. Type “Kuchh dikha sakte hain kya food under 300”. Check the price is below ₹300, the allergen labels exclude peanuts and the trace shows a completed search.
- [ ] Ask “kya aapke pass dosa item hai” and “hey can you show me like noodles or something Chinese item”. Confirm matching food cards with no contradictory missing-food banner.
- [ ] Open **Voice input**. With browser permission and a supported microphone, say “show me Pav Bhaji”. Check for a single message and selectable options. Click **Listen**, hear the right reply and stop playback. A real-device check is required for acoustics. Browsers can use a remote speech service. Keep cloud recordings off during this rehearsal.
- [ ] Say “first option add kar do”. Verify it waits as an editable draft. Use **Use draft**, then **Send message**. Check ₹92. Type “do kar do” and check ₹184. “I am good place that order please” should produce a new review. Verify no order until a separate yes. Decline once, request another review and approve. Check all five steps over three minutes and reload to confirm recovery.
- [ ] In a fresh demo set non-vegetarian, avoid peanuts and use ₹1,000. Send “Show chilli paneer”, “Add option 3”, “doas”, “yes”, “make first 2”. The ₹272 paneer must remain until **Switch restaurant**. After switching, check two dosas at ₹544. Decline the separate checkout. Verify “yes” after decline creates no order.
- [ ] In a fresh vegetarian Bengaluru demo set ₹3,000. Ask for “Show masala dosa” and “make first 8”. Check the total is ₹2,176. **Continue to second review** must leave the basket in place without a receipt. Only **Confirm again** should start the tracker.
- [ ] Place another simulated order after review. Cancel before 120 seconds, acknowledge the cancellation prompt and check the terminal state. Verify another isolated browser profile sees no cart, history, preferences or receipts from this demo. Two private tabs can share cookies, so use separate profiles or close all private windows between tests.
- [ ] Save the deployed SHA, time and observed outcomes. Exclude passwords, tokens, review IDs and personal details from evidence. Mark untested features explicitly. Rehearse [the interview](WALKTHROUGH.md) on that exact revision.

## Recovery

If the app loses contact during placement, read the authenticated receipt list before retrying. Request a new preview after edits or expiration. If a release regresses, restore the last verified build using the existing database and signing secret. No database reset is needed.
