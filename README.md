# Walter

Warehouse Analytics and Ledger Tools for Enterprise Reporting

## Run the sandbox

Run this command from the repository root.

```sh
docker compose -f compose.sandbox.yml up --build --wait
```

Open [Walter's local login](http://localhost:5280/login) and choose a demo PI, project manager, or report viewer. See the [sandbox guide](docs/SANDBOX.md) for sample reports and how to reset the data.

From `sandbox/checks`, run `npm run a11y` to check project manager workflows with Playwright and axe against WCAG 2.1 A and AA rules.
For setup, reports, and manual checks, see the [sandbox guide](docs/SANDBOX.md#browser-checks).

## Overview

Walter includes:

- `datamart/`: The data mart schema, scripts, and CI/CD pipelines.
- `web/`: The web application for data visualization and reporting.

Instructions for setting up and using each component are provided in their respective directories.

## Managing user roles

Open **User Management** from the Admin Dashboard. Search with at least three characters from a name, email, campus username, or IAM ID. Results are limited to 25 people; refine the query if needed. Select a person to view their roles, choose a role and select **Add Role**, or use the remove button beside an existing role.

See the [admin eligibility, account linking, and refresh rules](CONTEXT.md#relationships) if a person is missing or a grant cannot resolve their account.

## Exporting a project workbook

When [workbook exports are enabled](web/README.md#feature-flags), choose
**Export Project Workbook** on a project's dashboard to download
`Walter_<projectNumber>_YYYY-MM-DD.xlsx` with your local date. The workbook
covers only that project and uses the data Walter has already loaded.
It ignores dashboard filters and includes future funding even when
**Show future entries** is off.

The button stays disabled while Walter checks access or loads project and
personnel data. If Walter can't confirm your sign-in, choose **Retry sign-in check**
on the error screen. If personnel fail to load, choose **Retry personnel** on
the dashboard. If Walter denies access to a project's personnel, it hides
the personnel lists and CSV exports that include that project for the same
investigator. Each list returns after a successful reload.

Switching tabs or windows while Walter prepares the file cancels the download.
Return to the dashboard and export again.

Print **Overview** for a one-page summary. Its links open **Expenditure Categories**
and the other detail sheets. Internal, capital and fabrication projects include
**Tasks** and **Task Categories**, even for closed or zero-balance tasks. If the
project has awards, **Award Information** lists them on one sheet, with a page
break between awards. Filtering an Excel table changes its **Visible total**
and leaves **Overview** unchanged.

If the budget is zero or negative, **Overview** bases percentages on the sum
of positive expenses, commitments and available balance. If none are positive,
it shows **No basis for shares**.

**Personnel** compares each position's pay at its FTE with the monthly cost
charged to the project. If the project has no filled positions, **Personnel**
explains this and the workbook omits **Funding**. Future-only positions have
blank current costs. To match the project totals, filter **Timing** to
**Current** on **Funding**. Blank funding amounts are unavailable. Partial
totals include only known amounts. **Funding** and the personnel CSV show
task codes only for internal projects.

Edit the gold **Distribution** cells on **Funding** to model salary and benefit
changes. Only current distributions affect the monthly totals on **Personnel**
and **Overview**. Edits stay in the workbook and leave actuals unchanged.

## Vacation accrual reporting

The department detail report includes two fields based on vacation usage history:

- **Last Vacation** is the latest reporting date with positive vacation usage across all available history through the employee's snapshot. It is not the actual day leave was taken. A later zero-usage report in the same month does not hide earlier usage.
- **Projected**, exported as **Months to Cap**, estimates time to the balance cap using the monthly accrual estimate minus average monthly usage. Usage includes signed corrections and totals all distinct reporting dates in each month, counting repeated position rows once per date. The average uses the six most recent observed months, including the current reporting month when available. Shorter histories use fewer months; missing months are not filled with zeros.

The monthly accrual estimate uses the latest positive period award, with the existing cap-tier fallback. See the [accrual calculator](web/server.core/Services/AccrualOverviewCalculator.cs) for duplicate handling, fallback, and rounding rules. Notification projection and vacation-date fields use the same calculator.

## Projection plans

From a person's Projects overview, open Projections and choose New plan. Work
through Funding sources, Staffing, Other expenses, and Review, then choose
Create plan to save the reviewed scenario and open its workspace. Canceling
before submission leaves no saved plan. Workspace edits require Save plan;
Apply accepts an editor's changes into the draft.

When you return to the tab or window, Walter hides the plan and open dialogs
while it checks your sign-in. If only your roles changed and you still have
access, you can resume your draft. If Walter says **Your access changed**
during a save or deletion, choose **Save plan** or **Retry delete** to try again.

If Walter denies access to a portfolio, even while loading a single preview,
it hides that investigator's plans from **Latest projections** until you
reopen the portfolio successfully. Other investigators' plans remain visible.

If Walter says **You do not have access to these projections**, it closes the
editor or setup wizard. **Try again** rechecks access but cannot recover
unsaved edits.

If **Save plan** reports a conflict, choose **Discard and reload** to replace
your draft with the latest saved plan. Choose **Close** to keep your draft for
reference.

Open a saved plan from Your plans. Duplicate copies its saved version after
pending changes are saved. Plan details contains the permanent Delete action,
which requires confirmation. Scenario edits do not change upstream accounting.

If a selected project or task becomes unavailable in **Add funding sources**,
Walter disables the Add button. Choose **Remove unavailable selections**,
then review the remaining choices before adding them.

Open the **Plan changes** tab after **Expenses** for a read-only comparison with
the captured inputs. The report shows the capture date and counts affected
appointments and funding sources. It uses applied draft edits; the plan header
indicates whether those edits have been saved. Restoring a captured value clears
its change from the report.

**Staffing** shows changes to appointment assumptions, including full-time base
salary, FTE, dates, benefits, and fees. It also lists proposed appointments and
appointments excluded from this plan. Expand **Funding allocation** to see
changed shares by date range, including outside-plan funding. Adjacent periods
with the same changes appear together. When personnel data marks an appointment
as Unsplit, the report labels its original funding shares unavailable.

**Funding** lists proposed sources and imported tasks with date or budget edits.
A task added to or removed from scope can still count as affected when its
staffing allocations change. For an edited task, the report shows captured and
planned funding dates and displays the task's capture date if it differs from
the plan's capture date. It shows original and revised available balances and
signed adjustments for changed categories and the source total. A redistribution
shows a zero net adjustment for the source. A newly budgeted category can appear
with a revised balance of $0.

See the [calculation reference](docs/projections-calculation-review.md) for
funding, salary, expense, and budget rules.

## Getting Started (Web)

Open the `/web` directory in VSCode and choose "Reopen in Container" to set up the development environment.

From there, read the instructions in `/web/README.md`.

## Getting Started (Data Mart)

TBD
