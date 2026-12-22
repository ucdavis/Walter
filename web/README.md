# Web App Template

A full-stack web application template featuring a .NET 10 backend with React/Vite frontend, using OIDC authentication with Microsoft Entra ID.

## Architecture

- **Backend**: .NET 10 Web API with ASP.NET Core
- **Frontend**: React 19 with Vite, TypeScript, and TanStack Router/Query/Table
- **Authentication**: OIDC with Microsoft Entra ID (Azure AD)
- **Styling**: Tailwind CSS
- **Development**: Hot reload for both frontend and backend

## Prerequisites

- .NET 10 SDK. `global.json` pins the 10.0.300 feature band and rolls forward to its latest installed patch.
- .NET 10 ASP.NET Core Runtime on framework-dependent web hosts.
- Azure Functions runtime 4.x with the `DOTNET-ISOLATED|10.0` Linux stack for the notifications worker.
- Node.js 22 or later.

## Quick Start

1. **Clone the repository**

   ```bash
   git clone https://github.com/ucdavis/web-app-template/
   cd web-app-template
   ```

2. **Open In DevContainer**

   - Open the project folder in Visual Studio Code.
   - Click the prompt to open in container (or manually select from the command palette).

_Using the DevContainer is optional, but it will get you the right version of dotnet + node, plus install all dependencies and setup a local SQL instance for you_

3. **Start the application**

   ```bash
   npm start
   ```

   Run `npm install` from `web/` first. `npm start` starts the backend with the `http-cli` profile, waits up to two minutes for `/health`, then starts Vite with hot reload. Health is checked only at startup; existing IDE profiles retain SPA proxy.

   Install client dependencies with `npm --prefix client install` when needed.

4. **Access the application**

The application will auto launch in your browser (to http://localhost:5174).

If you want to access endpoints individually, you can do so at the following URLs:

- Frontend: http://localhost:5174
- Backend API: http://localhost:5166 (nothing to see, but /api/\* has the direct API endpoints)
- API Documentation (Swagger): http://localhost:5166/swagger/index.html
- Health check: http://localhost:5166/health

### Database configuration

The backend requires a SQL Server connection string. By default `appsettings.Development.json` has a connection string configured for the local SQL Server instance.

When you want to specify your own DB connection, provide it by setting the `DB_CONNECTION` environment variable (for example in a `.env` file) or by updating `ConnectionStrings:DefaultConnection` in `appsettings.*.json` (`.env` is recommended)

For connecting to actual data sources, you'll also need to set `DM_CONNECTION` which should point to the Elzar database for real data connections.

### Auth Configuration

We use OIDC with Microsoft Entra ID (Azure AD) for authentication. The auth flow doesn't use any secrets and the settings in `appsettings.*.json` are sufficient for local development.

When you are ready to get your own, go to [Microsoft Entra ID](https://entra.microsoft.com/) and create a new application registration. Set the redirect url to `http://localhost:5166/signin-oidc` and check the box for "ID tokens".

You might also want to set the publisher domain to ucdavis.edu and fill in the other general branding info.

### Feature flags

Outside Sandbox, configure `AppConfiguration__Endpoint` to connect to Azure App Configuration. For local development, authorize Azure CLI with `az login` using an account with access to the store. Leave the endpoint unset to use local feature settings. Sandbox always uses local feature settings.

The app checks Azure for flag updates every ten minutes while it receives requests. With local settings, restart the app to pick up changes. Active browser tabs check for updates every two minutes.

Missing flags are off. Connection failures prevent startup; failures after startup retain cached values.

`walter.ProjectWorkbookEnabled` controls the [project workbook download](../README.md#exporting-a-project-workbook).
Only Development and Sandbox enable `FeatureFlags:ProjectWorkbookEnabled` in
their local settings. The flag leaves project permissions and CSV exports unchanged.

`walter.ProjectionsEnabled` controls the Projections link, dashboard, and saved-plan
routes. When the flag is off, new visits show an unavailable message without
fetching plan data. An open editor or setup wizard can still recheck portfolio
access and finish saving. A notice explains that the plan cannot be reopened
until the flag is back on. Duplication stays hidden while disabled. The flag
leaves saved plans and API permissions unchanged.

#### IAM targeting

Use the native `Microsoft.Targeting` filter for an IAM allowlist or exclusions. Keep the feature itself enabled. For a preview, set the default rollout to `0` and add IAM IDs under `Audience.Users`. For a feature enabled for everyone except selected users, set the default to `100` and add IAM IDs under `Audience.Exclusion.Users`. Exclusions take precedence over inclusions. Example filter parameters:

```json
{
  "Audience": {
    "Users": ["1234567890"],
    "Groups": [],
    "DefaultRolloutPercentage": 0,
    "Exclusion": { "Users": ["0987654321"], "Groups": [] }
  }
}
```

The example IDs are placeholders. Walter resolves the authenticated user's `ucdPersonIAMID` claim, falling back to that user's stored IAM ID. During emulation it uses the emulated user's stored IAM ID. It never accepts targeting identity from a query parameter or the project page's IAM ID. If IAM cannot be resolved, global flags still work, targeted flags return off even with a default of `100`, and Walter logs a warning. Group membership and percentage rollouts other than the `0`/`100` defaults are outside this workflow.

### Health check

The health check endpoint (`/health`) is configured to return the status of the application and its dependencies. It includes a database health check to ensure the SQL Server connection is healthy. See [Health Checks](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/health-checks?view=aspnetcore-10.0#entity-framework-core-dbcontext-probe).

## Logging and Monitoring

Outside Sandbox, Walter uses OpenTelemetry to send backend logs, traces, and metrics to Elastic. The frontend can also send browser performance data to Elastic APM with Real User Monitoring (RUM).

### Backend OpenTelemetry

Sandbox uses the default ASP.NET Core logging providers. In other environments, `server/Helpers/TelemetryHelper.cs` configures backend telemetry.

- Logs are written to JSON console output and also exported over OTLP.
- Traces and metrics include ASP.NET Core requests, outgoing HTTP calls, and SQL client activity.
- Backend `service.version` is derived from the app build/version metadata, so you do not need to hardcode it in `OTEL_RESOURCE_ATTRIBUTES`.
- The OTLP exporter is configured through the standard `OTEL_*` environment variables, for example:
  - `OTEL_EXPORTER_OTLP_ENDPOINT`
  - `OTEL_EXPORTER_OTLP_HEADERS`
  - `OTEL_EXPORTER_OTLP_PROTOCOL`
  - `OTEL_RESOURCE_ATTRIBUTES`

If your Elastic APM / OTLP endpoint is already ready, setting those environment variables is enough for the backend to start shipping telemetry.

For Azure environments, a typical value is:

```text
OTEL_RESOURCE_ATTRIBUTES=service.name=walter,deployment.environment=test
```

### Frontend RUM

The frontend can send page-load, route-change, and browser request timing data to Elastic APM with the JavaScript RUM agent.

To find the RUM server URL in Elastic:

1. Open Kibana.
2. Go to `Integrations`.
3. Open `APM`.
4. Open the installed APM integration or policy and copy the APM server URL from that setup.

Use these environment variables for Walter:

```text
Rum__Enabled=true
Rum__ServerUrl=https://<your-apm-endpoint>
Rum__ServiceName=walter-web
Rum__Environment=development
Rum__TransactionSampleRate=1.0
```

Notes:

- `Rum__ServiceName` should stay `walter-web`. That is the frontend service name Walter reports to Elastic.
- Use `development` locally and `production` in deployed environments for `Rum__Environment`.
- Use `1.0` sampling locally while bringing it up, and a lower value such as `0.2` in production.
- If `Rum__Enabled=false`, the frontend agent does not initialize.

The frontend fetches RUM settings from `/api/system/rum-config` at page startup. After changing App Service settings, restart the app and reload the browser. No frontend rebuild is needed.

Browser RUM uses the existing `/api/user/me` IAM ID as its user context and clears it when the authenticated user provider leaves the page. Events captured before identity is available may remain anonymous. Backend request traces and log scopes use `user.id` for the authenticated `ucdPersonIAMID` claim. Backend log `user.id` previously held the Entra GUID; new request telemetry no longer includes that GUID.

Backend enrichment does not perform identity lookups. Requests without the IAM claim, including sign-ins that resolved IAM ID through profile fallbacks and some emulation sessions, omit the trace tag and have a null log scope value. Enrichment runs before authorization so authenticated denied requests are covered. These are event attributes, not metric dimensions. After deployment, verify an ordinary authenticated request in Elastic and inspect the exported RUM, OTLP trace, and log fields before assuming their indexed field paths match.

Source-map generation and upload are not configured yet. Readable production stack traces need that separate build step.

Once configured, start the app and open Walter in the browser. To verify it is working:

1. Open browser devtools and look for network requests to your Elastic APM host.
2. In Kibana, open `Applications` and look for service `walter-web`.
3. Open `User Experience` to inspect page performance such as page-load timing and Core Web Vitals.

## Development

### Backend Development

The backend is configured with hot reload via `dotnet watch`. Any changes to C# files will automatically restart the server.

### Frontend Development

The frontend uses Vite's hot module replacement (HMR). Changes to React components, TypeScript files, and CSS will be reflected immediately.

### Authentication Flow

1. Frontend routes requiring authentication redirect to the backend's login endpoint
2. Backend handles OIDC flow with Microsoft Entra ID
3. Upon successful authentication, a same-site cookie is set
4. Frontend API calls automatically include the authentication cookie
5. Backend validates the cookie for protected endpoints

The workbook button, Project Costs, Project Burndown and Projections check
`/api/user/me` on entry and when the tab or window regains focus. The client
keeps project financial results separate by viewer and role set. For an open projection,
`viewerPrincipal` identifies the same person and emulating operator across role
changes.

[`fetchViewerJson`](client/src/queries/user.ts) sends the profile's `viewerScope`
as `X-Walter-Viewer` on viewer-specific project, nickname, projection and
feature requests. Shared projection lookups omit the header.
The [viewer filter](server/Helpers/ViewerScopeAttribute.cs) rejects a mismatch
before the action runs, returning `409` for GET and `412` for writes. The client
refreshes a stale profile without replaying writes. Older clients can omit the
header. Cookie authentication and server authorization apply either way.

### Local dev login

When running locally in **Development** on **loopback** (`127.0.0.1` / `::1`), `GET /login` shows a small chooser page:

- **Login as PI**: signs in as `esspang@ucdavis.edu` (must already exist in the local DB)
- **Login as PM**: signs in as `kkolson@ucdavis.edu` (must already exist in the local DB)
- **Login as self**: uses the normal Entra (OIDC) auth flow
- **Login as Accrual Viewer**: uses the local development accrual viewer

The **Demo** section appears when demo data is enabled, GraphQL is off, and a datamart connection is configured. Ada opens her own PI portfolio. Pat manages Ada and Robin Fiction. Taylor can search across people and projects and view the accrual and department balance reports.

The [Docker sandbox](../docs/SANDBOX.md) serves the demo choices on its private network. Deployed environments use the normal Entra sign-in flow.

### Demo data

Sandbox always enables the fictional portfolios and uses the datamart reader with GraphQL disabled. In other environments, `FeatureFlags:DemoDataEnabled` (environment variable `FeatureFlags__DemoDataEnabled`) controls demo data at startup. It defaults to on in Development and off in deployed environments. Restart the app after changing it.

Open the demo PI at `/projects/DEMO000001`; the project, burndown, project costs, and projections pages work from there. The projects are `SP0DEMO101`, `SP0DEMO102` (runs out of money), and `FPDEMO0104`. A second demo PI, `/projects/DEMO000003`, has `SP0DEMO103`.

The demo project manager's page is `/principalInvestigators/DEMO000002`, which lists both demo PIs.

- The demo router reads fictional portfolios from memory for both `DEMO`-prefixed person IDs and the demo project numbers listed above.
- Portfolio access uses normal ownership, project membership, and role checks. The demo PI and PM accounts match the fictional project team.
- Outside Sandbox, demo portfolios require `FeatureFlags:UseGraphQLAPI` to be `false` (the Development default), because AE rejects demo ids.
- Global search, projection pickers, accruals, and department balances read the configured datamart. The Docker sandbox seeds those tables for the demo accounts.
- Projections saved for the demo PI are real rows in the app database and are shared by everyone who opens it.

## Testing

### Client tests

- Run `cd client && npm test` to execute the Vitest suite once.
- Use `npm run test:watch` inside `client/` for red/green feedback while you work.
- Tests run against a jsdom environment with Testing Library so you do not need the backend running.

### Server tests

- Run `dotnet test` from the repository root to execute the .NET test project included in `app.sln`.
- Alternatively, target the project directly with `dotnet test tests/server.tests/server.tests.csproj`.
- The tests use EF Core's in-memory provider (see `tests/server.tests/TestDbContextFactory.cs`) so no SQL Server instance is required.

## Updating Dependencies

### Client

- JavaScript/TypeScript packages: run `npm outdated` at the repository root and inside `client/` to see what can be updated. Use `npm update` in each location for compatible updates, or `npm install <package>@latest` when you need to jump to a new major version.
- After updating Node packages, reinstall if needed (`npm install`, `cd client && npm install`) and rerun key checks like `npm run lint`, `cd client && npm test`, and `dotnet test`.

### Server

.Net is a bit more complicated, but we're going to use the dotnet-outdated tool to help.

Run the following command from the repository root:

```
dotnet-outdated
```

and it'll show you a nice table of what can be updated. Be careful when updating major versions, especially with packages that are pinned to the .net version.

You can update individual packages or you can use the `--upgrade` flag to update all at once. Here's a nice way to do it and only update minor/patch versions:

```
dotnet-outdated --upgrade --version-lock Major
```

If you update `Microsoft.EntityFrameworkCore.Design` or another package that a tool depends on, you'll want to update that tool as well to match, ex: `dotnet tool update dotnet-ef --local --version 10.0.9`. That will update it for you but also set the value in our `dotnet-tools.json` so it's consistent for everyone.

And as always, after updating dependencies, make sure to run `dotnet build` and `dotnet test` to verify everything is working.

## Project Structure

├── client/ # React frontend
│ ├── src/
│ │ ├── routes/ # TanStack Router routes
│ │ ├── queries/ # TanStack Query hooks
│ │ ├── lib/ # API client and utilities
│ │ └── shared/ # Shared components
│ ├── package.json
│ └── vite.config.ts
├── server/ # .NET backend
│ ├── Controllers/ # API controllers
│ ├── Helpers/ # Utility classes
│ ├── Properties/ # Launch settings
│ ├── Program.cs # Application entry point
│ └── server.csproj
├── package.json # Root package.json with start script
└── app.sln # Visual Studio solution file

```

## Available Scripts

### Root Level

- `npm start` - Starts both backend and frontend with hot reload

### Client Directory

- `npm run dev` - Start Vite development server
- `npm run build` - Build for production
- `npm run lint` - Run ESLint
- `npm run preview` - Preview production build
- `npm test` - Run tests

### Server Directory

- `dotnet run` - Start the .NET application
- `dotnet watch` - Start with hot reload
- `dotnet build` - Build the application
- `dotnet test` - Run tests
```

## Deployment

Deployments use Azure DevOps (https://dev.azure.com/ucdavis/Walter) with separate pipelines for backend and web.

### Deploy Prep

When setting up a new Azure environment, you'll need:

- Website (Azure App Service - Linux preferred)
- Database (Azure SQL Database)

You'll then need to allow the App Service to access the SQL Database by configuring the firewall rules to allow Azure services. I've included a script in `deploy/test/set-sql-firewall.sh` that can help with this.

Then you'll need to setup Env Settings, basically mirror the `.env` file. Remember to set the correct connection string for your database.
