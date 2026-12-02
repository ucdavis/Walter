# Walter sandbox

From the repository root, start Walter with Docker Desktop or Docker Engine and Compose.

```sh
docker compose -f compose.sandbox.yml up --build --wait
```

Open [the local chooser](http://localhost:5280/login) and select someone under **Demo**. The browser receives a real login cookie. You can return to `/login` at any time to switch people.

| Person | What to try |
| --- | --- |
| Professor Ada Example, principal investigator | Open Rainbow Soil from her three projects. Open Projections and create a plan with a Sky Garden funding source. Reload the plan to see the saved version. |
| Pat Demo, project manager | Open My Principal Investigators to see Ada and Robin Fiction and explore the four projects Pat manages. |
| Taylor Sample, report viewer | Use the search palette to find Ada or a project. Open Department Balances, select Nov-26, and filter by DEMO-COLLEGE. Its two departments have ending balances of $70,000 and $38,000. In Vacation Accruals, Taylor is at the cap. |

ASP.NET serves the built frontend and API on the same origin. A single SQL Server 2022 instance hosts `AppDb` and `WalterDatamart`. On startup, an initializer publishes the repository's datamart DACPAC and adds fictional rows for search, projection pickers, accruals, and department reports. Walter applies its EF migrations and creates the local users. Project details use Walter's existing demo dataset. The sandbox uses local feature flags and runs without campus sign-in, Azure credentials, background jobs, or mail delivery. The first build downloads the container images and dependencies. The web theme loads brand fonts from the UC Davis CDN and uses fallback fonts when it is unavailable. On Apple Silicon, Docker needs Linux AMD64 emulation for SQL Server.

## Browser checks

A browser on the host can use `http://localhost:5280`. For a browser in another container, share the app's network namespace (`network_mode: service:app` in Compose) and use `http://localhost:8080`. Both loopback URLs support the browser's UUID API for projection editing. Wait for `/health` before opening a page. It checks the app database and looks up a known fixture in the datamart.

The optional smoke check signs in through the chooser, opens a project, saves and reloads a projection, checks role restrictions, and reads the SQL-backed reports. It deletes the plan it created. Run these commands from the repository root.

```sh
cd sandbox/checks
npm ci
npx playwright install chromium
npm run smoke
npm run a11y
```

The accessibility check runs axe against the populated pages and exits with status 1 if it finds violations. To save the JSON report with rule IDs and affected selectors, run `npm run --silent a11y > axe-results.json`. Set `SANDBOX_URL` when the app uses a different URL.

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
