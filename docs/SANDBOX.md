# Walter sandbox

Start Walter with Docker Desktop or Docker Engine and Compose using the [sandbox quick start](../README.md#run-the-sandbox). Select someone under **Demo** to receive a login cookie. Return to `/login` at any time to switch people.

| Person | What to try |
| --- | --- |
| Professor Ada Example, principal investigator | Open Rainbow Soil from her three projects. Open Projections and create a plan with a Sky Garden funding source. Reload the plan to see the saved version. |
| Pat Demo, project manager | Open My Principal Investigators to see Ada and Robin Fiction and explore the four projects Pat manages. |
| Taylor Sample, report viewer | Use the search palette to find Ada or a project. Open Department Balances, select Nov-26, and filter by DEMO-COLLEGE. Its two departments have ending balances of $70,000 and $38,000. In Vacation Accruals, Taylor is at the cap. |

ASP.NET serves the built frontend and API on the same origin. A single SQL Server 2022 instance hosts `AppDb` and `WalterDatamart`. On startup, an initializer publishes the repository's datamart DACPAC and adds fictional rows for search, projection pickers, accruals, and department reports. Walter applies its EF migrations and creates the local users. Project details use Walter's existing demo dataset. The sandbox uses local feature flags and runs without campus sign-in, Azure credentials, background jobs, or mail delivery. The first build downloads the container images and dependencies. The web theme loads brand fonts from the UC Davis CDN and uses fallback fonts when it is unavailable. On Apple Silicon, Docker needs Linux AMD64 emulation for SQL Server.

## Browser checks

A browser on the host can use `http://localhost:5280`. For a browser in another container, share the app's network namespace (`network_mode: service:app` in Compose) and use `http://localhost:8080`. Both loopback URLs support the browser's UUID API for projection editing. Wait for `/health` before opening a page. It checks the app database and looks up a known fixture in the datamart.

The optional smoke check signs in through the chooser, opens a project, saves and reloads a projection, checks role restrictions, and reads the SQL-backed reports. It deletes the plan it created. To run the smoke check and the PM accessibility scan, start in the repository root.

```sh
cd sandbox/checks
npm ci
npx playwright install chromium
npm run smoke
npm run a11y
```

## Project manager accessibility scan

`npm run a11y` opens Chromium, signs in as Pat Demo and runs axe against the local chooser and named PM states. Set `SANDBOX_URL` if the sandbox uses a different URL. The scan visits both investigators and all four seeded projects, including internal task details, costs, burndown, reconciliation, search results, alerts and narrow-screen navigation. It opens editors, creates a temporary projection for Ada, reads it back as Pat and deletes the plan it created. Use a seeded sandbox for this run.

The scanner writes both reports to `sandbox/checks/a11y-results/` by default, overwriting files of the same names. Set `A11Y_OUTPUT_DIR` to choose another directory. Open `summary.md` for findings by rule and by state. `results.json` records each state's URL and viewport, plus selectors, HTML, explanations, tags and help links for violations and items that need human review. Repeated occurrences can come from one shared component. Run `npm run --silent a11y > axe-results.json` to capture the JSON on stdout. The earlier six-state, multi-role axe smoke check is available as `npm run a11y:smoke`.

| Exit code | Meaning |
| --- | --- |
| 0 | All journeys finished without scan errors or axe violations. Manual review items may remain. |
| 1 | Axe found violations and the scan finished without errors. |
| 2 | The scanner recorded an error, even if axe also found violations. See `errors` in the JSON report. |

Setup failures, interrupted journeys, axe rule exceptions and report write failures count as scan errors. The scanner also records uncaught page errors and same-origin HTTP 5xx responses. After sign-in, it also records HTTP 4xx responses to same-origin fetch or XHR requests under `/api/`. An interrupted journey may omit later states. A failed rule stays in that state's manual-review items. If the output path is an existing file or either report write fails, read the error in the redirected JSON. The report directory may still contain files from an earlier run.

### Pull request check

PRs targeting `main` that change files under `web/` run **PM accessibility** on a GitHub-hosted Linux runner. The workflow builds its own sandbox and starts independently of Azure Pipelines. A newer commit on the same qualifying PR cancels the older scan.

Open the Actions run summary for the affected PM states. Expand a state to see its route, viewport, and an example selector and explanation for each violated rule. The downloadable report includes every affected element. Axe findings produce a warning. An interrupted scan, setup failure, or missing report fails the check.

### Adding coverage

Add PM pages in [pm-states.mjs](../sandbox/checks/pm-states.mjs). Use `visit` with a name, path and locator for the loaded content. For example, project costs waits for a seeded transaction link. For an interaction, open the control, wait for the visible result and call `scan` while it is still open. The projection setup wizard is shared with the smoke check. Add its named states with `checkpoint` in [journeys.mjs](../sandbox/checks/journeys.mjs). Keep dependent steps together. Each independent journey can still run if another fails.

The report lists visible same-origin link paths that had no scanned destination. Use that list to spot new pages. Routes with different query parameters share a path, so a new filter, chart tab or modal still needs an explicit state. The suite covers the sandbox's enabled PM workflows. Admin and report-viewer workflows, developer examples, external destinations, campus sign-in and production-only feature configurations require separate scopes.

### Assessing WCAG 2.1 AA

The PM scan uses axe's WCAG 2.0 and 2.1 Level A and AA tags. When a scan completes with exit code 0, axe detected no automated violations in the scanned states. Check the report for items that still need human review. A conformance assessment also requires human evaluation of the complete pages and processes. [W3C evaluation guidance](https://www.w3.org/WAI/test-evaluate/) and [WCAG 2.1 conformance requirements](https://www.w3.org/TR/WCAG21/#conformance-reqs).

For manual review, take a PM through finding an investigator, interpreting a project and creating and reopening a projection. Use the keyboard to check focus order, visibility, dialog entry and focus return. With a screen reader, check chart alternatives, table header associations, alerts and form errors. Check text resizing and reflow at 320 CSS pixels, including access to wide tables. Record the build, state, browser and assistive technology, applicable criterion, result and reproduction steps. Review every applicable A and AA criterion before making a conformance claim.

## Supply chain chat

This optional sandbox has its own SQL database and login cookies. It needs Docker Compose, Python 3 with venv, OpenSSL and access to a CAES AI test application that allows `http://localhost:5286`. On Apple Silicon, enable Linux AMD64 emulation for SQL Server.

Get the Oracle export privately and keep it outside the checkout. Obtain the test server URL, application ID and API key through a secure channel. The sandbox uses a local demo login. Keep it on loopback and use only data approved for that test service. Chat requests can send purchase details, including item excerpts and totals, to CAES AI.

### Start the preview

From the repository root, create the ignored configuration file once and generate a signing key on your machine.

```sh
cp .env.supply-chain.example .env.supply-chain
openssl rand -base64 48
```

Edit `.env.supply-chain`. Fill in the server URL, application ID and API key. Paste the generated value into `CaesAi__ContextSigningKey`. Leave the port at `5286` so the browser origin matches the registration.

```sh
docker compose --env-file .env.supply-chain -f compose.sandbox.yml -f compose.supply-chain.yml up -d --build --wait
```

### Load purchase lines

Replace the final path below with the path to the workbook. The active sheet must have these seven columns in order.

```text
PO Description | Supplier Number | Supplier | Item Description | Purchase Order Line Amount | Category Code | Category Name
```

```sh
python3 -m venv "$HOME/.venvs/walter-po"
"$HOME/.venvs/walter-po/bin/python" -m pip install openpyxl==3.1.5
"$HOME/.venvs/walter-po/bin/python" sandbox/import-supply-chain.py "/path/to/purchases.xlsx"
```

The importer replaces the purchase lines in the `walter-supply-chain-preview` sandbox. It checks the SQL row count and net amount against the workbook before committing the transaction. Rerun just the last command to refresh the data.

Open [Supply chain chat](http://localhost:5286/supply-chain) and choose **Taylor Sample** under **Demo**. Try “Show me batteries from Amazon” followed by “What categories do those fall into?” Open a category to inspect matching lines. Try “Who do we buy gravel from?” to switch back to all suppliers.

To stop the preview and keep its data, run the following command. Run the startup command again to resume.

```sh
docker compose --env-file .env.supply-chain -f compose.sandbox.yml -f compose.supply-chain.yml down
```

### Replay conversations

After importing the workbook, install the [browser check dependencies](#browser-checks). From the repository root, run all default checks or select specific cases.

```sh
npm --prefix sandbox/checks run chat:replay
npm --prefix sandbox/checks run chat:replay -- battery-ranking topic-switch
npm --prefix sandbox/checks run chat:replay -- glove-evidence toner-without-leader
```

The [example conversations](../sandbox/checks/supply-chain-chat.json) check behavior with common products and suppliers. They assume the corresponding purchases exist in the imported data. Each case starts a fresh browser session. Cases marked `diagnostic` run only when named and require manual review.

For exact amounts, counts and source rows, set `CHAT_REPLAY_FILE` to the absolute path of a private catalog using the same JSON structure. Keep that file and replay output private. The runner prints answers, which can include financial details. Set `CHAT_EXPECT_EFFORT` to check the reasoning setting and print timings.

## Restart, isolate, or reset

This stops the containers and preserves both databases and the login keys.

```sh
docker compose -f compose.sandbox.yml down
```

Run the startup command again after editing the source. To erase saved plans and rebuild the original fixtures, run `docker compose -f compose.sandbox.yml down --volumes` first. Vacation snapshots use recent months so the report stays populated.

Compose derives the project name from the worktree directory name. Give each concurrent sandbox an unused host port. If directory names produce the same Compose project name, set `COMPOSE_PROJECT_NAME` as well. This example starts a second copy on port 5281.

```sh
export COMPOSE_PROJECT_NAME=walter-feature-a
export SANDBOX_PORT=5281
docker compose -f compose.sandbox.yml up --build --wait
```

Use the same project name for later commands, including resets. To reuse volumes created with the former default name, run `export COMPOSE_PROJECT_NAME=walter-sandbox` before startup. Compose gives each project its own SQL volume, cookie keys and network. Only the app port is published, on loopback. Anyone with access to that port or the Compose network can choose a demo identity.

If startup fails, inspect `docker compose -f compose.sandbox.yml ps -a` and `docker compose -f compose.sandbox.yml logs sql datamart-init app`. A successful datamart initializer exits with code 0.
