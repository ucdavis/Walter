# Walter sandbox

Start Walter with Docker Desktop or Docker Engine and Compose using the [sandbox quick start](../README.md#run-the-sandbox). Select someone under **Demo** to receive a login cookie. Return to `/login` at any time to switch people.

| Person | What to try |
| --- | --- |
| Professor Ada Example, principal investigator | Open Rainbow Soil from her three projects. Open Projections and create a plan with a Sky Garden funding source. Reload the plan to see the saved version. |
| Pat Demo, project manager | Open My Principal Investigators to see Ada and Robin Fiction and explore the four projects Pat manages. |
| Taylor Sample, report viewer | Use the search palette to find Ada or a project. Open Department Balances, select Nov-26, and filter by DEMO-COLLEGE. Its two departments have ending balances of $70,000 and $38,000. In Vacation Accruals, Taylor is at the cap. |

ASP.NET serves the built frontend and API on the same origin. A single SQL Server 2022 instance hosts `AppDb` and `WalterDatamart`. On startup, an initializer publishes the repository's datamart DACPAC and adds fictional rows for search, projection pickers, accruals, and department reports. Walter applies its EF migrations and creates the local users. Project details use Walter's existing demo dataset. The sandbox uses local feature flags and runs without campus sign-in, Azure credentials, background jobs, or mail delivery. The first build downloads the container images and dependencies. The web theme loads brand fonts from the UC Davis CDN and uses fallback fonts when it is unavailable. On Apple Silicon, Docker needs Linux AMD64 emulation for SQL Server.

## Compare staffing views

On localhost, open a saved projection and select **Staffing**. The original editor and all trial views share one draft in the same browser tab. **Save plan** writes it to the sandbox. For independent comparisons, open the views in separate tabs and leave edits unsaved.

**Option 1** contains the appointments sidebar and selected appointment in one card, like Compare. The sidebar keeps search, collapse, and an **Add appointment** button below the list. Sidebar statuses appear when attention is needed. Select a position to see its funding as horizontal blocks with solid source colors, contrasting text, extra height, and clear gaps between the bars. The bars are read-only. Hover, focus, or tap a warning icon at the end of a bar for its funding source, warning reason, and affected dates. Use **Edit distribution** beside **Edit appointment** to replace the selected appointment’s bars and month labels with inline allocation fields. While editing, **View distribution** shows the chart preview, and **Edit distribution** returns to the fields with your entries preserved. Edit each source, percentage, and date range; **Use appointment start/end** explicitly keeps an open bound. The end-date field stays visible and disabled while **Use appointment end** is checked. The appointment details and alerts stay visible, and its funding source graphs, balances, and sidebar warnings preview valid edits immediately. Incomplete or invalid entries keep the last valid preview and disable **Save distribution**. **Save distribution** applies the complete schedule to the plan draft; **Cancel** restores the previous schedule and charts. Use **Save plan** to keep applied changes in Walter. Unapplied rows remain available when selecting another appointment in the sidebar. Appointment warnings share one alert whose collapsed title shows the total, such as **5 alerts**. Expanding it shows the selected warning title, navigation arrows, and position count (such as **1 of 5**). Use **Previous warning** and **Next warning** to cycle through the warnings and their count, and **More** or **Close** to expand or collapse the current details and action button. Details stay open while navigating warnings; selecting another appointment starts collapsed. Funding bars and source balance graphs share aligned month labels and one horizontal scroll area extending to the card edges. Each source name and ending balance stay visible above its graph as you scroll. Balances include all costs in the plan that use each source.

Plan-wide funding and staffing alerts start as separate, single-line summaries. Each alert has its own **More** and **Close** controls, and keeps its open state as you switch plan tabs.

Select **All appointments** in the Option 1 sidebar to see every appointment's funding distribution. Each appointment starts expanded and can be collapsed independently. **Collapse all** and **Expand all** control the whole list. Each expanded appointment keeps its **Edit distribution** button, which selects that appointment and opens the same inline fields. Select an individual appointment in the sidebar to return to its details, alerts, and funding source balances.

### Try staffing conversations

Open **Lab planning · shared grants** as Ada. The assistant runs locally with suggested replies and a limited set of typed requests. No external model is connected. Walter’s projection calculator supplies the preview, including the effect on other people who use the same source.

- **L · Cards** keeps the conversation under the selected person. Select Taylor’s striped time. Choose **How long can a fund cover it?**, then **Lab start-up**, then **Use Sky Garden for the rest**. Each card compares the current and proposed shares for those dates. Use **Back** to revise the proposal. **Apply to draft** applies the cards together. The staffing warning count opens a walkthrough of related dates and people. You can also open the plan-wide staffing alert with **More**, then choose **Review staffing**. **Next warning** leaves the current issue open.
- **I · Timeline** shows everyone over time. Select a block to ask about it, or try “How long can startup cover Taylor?” Follow with “Could Sky Garden pick up the rest?” to try two consecutive funding periods.
- **J · Worksheet** shows a single day and the dates each split lasts. Use the arrows to jump between funding changes or choose **Show all dates**. Try “Split Sam 60/40 between Lab start-up and Sky Garden starting July” in the side conversation.
- **K · Walkthrough** groups issues that have the same cause. Select the expiring grant to see affected people, then choose **Cover these gaps together**. Compare payers or select one person.

In I, J and K, use **Compare with draft** to check the old shares. In L, use **Show draft on timeline**. **Apply to draft** changes the working plan. **Discard** leaves it alone. Switching views ends the conversation and clears unapplied previews. **Edit manually** opens Blocks for I and L, Worksheet for J and the original editor for K. Use **Back to assistant** to return.

### Earlier views

- In **F · Blocks**, select a stretch of someone’s funding. Move the divider with the mouse or arrow keys to rebalance two neighboring shares. Choose a new payer to cover open time, move a share or split one in half. **Edit dates** limits the change to part of the block. Watch for other people who would start getting budget warnings, then choose **Apply to draft**.
- In **G · Board**, set the starting day for the whole team. Each card shows one share through the end of that person’s current split. Drag a card to another column to move it immediately, or select a card to move part of it or shorten its dates. **Open time** has no payer. **Outside this plan** is covered elsewhere.
- In **H · What if**, pick the source and destination, then move the slider to change the fraction of each matching share. Uncheck people to leave their funding alone. Toggle **Current draft** and **What if** to see the impact. Apply the group in one step.
- In **D · Paint**, choose a funding source and drag across months or select the first and last month with Shift. **Fill gaps** preserves active funding and covers only open time. Select the date range to fine-tune individual days, then choose **Apply to draft**.
- In **E · Compare**, select a share to move or a gap to fill. Compare the resulting percentages and balances, then choose a source to apply it to the draft. For overlaps, choose which share to reduce.
- **Undo** and **Redo** apply to funding edits in D through L until you switch views or editing modes. **Current**, **A · Guided**, **B · Calendar** and **C · Worksheet** remain available for comparison.

To create fresh examples, run `node staffing-examples.mjs` from `sandbox/checks` after installing the browser check dependencies below. Set `SANDBOX_URL` to the local sandbox URL if using a different port. Each run creates three plans for Ada and prints links to them. Use `--team-only` to create just the seven-person plan.

- In **Lab planning · shared grants**, select Taylor’s open time in Blocks and try Lab start-up. Look for warnings on other appointments. Use What if to see the effect of covering all four open shares.
- In **Spring staffing decisions**, cover Taylor’s remaining share starting the day after Rainbow Soil ends. Compare Morgan’s outside funding with Riley’s missing salary and fringe budgets.
- In **Midmonth changes and exceptions**, find both an overlap and a gap in the same month. Try moving a share from an expired source, then splitting one worksheet row into two periods.

The trial editors work within active forecast dates. Use **Current** for changes spanning the entire appointment outside that window.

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
