# Walter Context

Walter helps UC Davis users inspect project, personnel, financial, and accrual reporting data and act on report-driven risk signals.

## Language

**Accrual Snapshot**:
The available vacation accrual balance view for employees as of a specific reporting date, including the most recent non-empty employee email needed for notification.
_Avoid_: Report run, extract

**Approaching Cap**:
An employee accrual status used when the employee's vacation balance is at least 80% of their cap but below the at-cap threshold.
_Avoid_: Near cap, almost capped

**At Cap**:
An employee accrual status used when the employee's vacation balance is at least 96% of their cap.
_Avoid_: Maxed out, literally 100%

**Accrual Notification**:
A monthly reminder sent to employees whose latest accrual status is **Approaching Cap** or **At Cap**.
_Avoid_: Alert, one-time warning

**Employee Group**:
The recipient category used to choose the correct accrual notification wording and leave-request call to action.
_Avoid_: Template type, job bucket

**Faculty Academic**:
An **Employee Group** for fiscal-year academic appointee classifications, including academic administrators, coordinators, faculty, and researchers.
_Avoid_: Faculty only

**Staff**:
An **Employee Group** for staff-like classifications, including PSS, MSP, and SMG employees.
_Avoid_: Non-faculty

**Generic**:
An **Employee Group** used when an employee's classification does not map to a more specific accrual notification group.
_Avoid_: Unknown, unmapped

**Accrual Viewer Report**:
A monthly summary sent to active users who explicitly have the **Accrual Viewer** role.
_Avoid_: Admin report, manager report

**Accrual Viewer**:
A user role whose members can inspect accrual reporting and receive the monthly **Accrual Viewer Report**.
_Avoid_: Admin, viewer

**Person**:
A campus identity that may be associated with employee, student, external, and contact information. A **Person** is distinct from a Walter user account and from a project role such as Principal Investigator or Project Manager.
_Avoid_: Walter Person, Employee, User

**IAM ID**:
The stable campus identity identifier Walter uses when referring to a **Person** in navigation and client-facing person lookups.
_Avoid_: Employee ID, directory ID

**Employee ID**:
The employment identifier Walter uses to link a **Person** to financial and personnel data. Search eligibility follows the **Searchable Person** definition.
_Avoid_: IAM ID, public person identifier

**Searchable Person**:
A **Person** Walter can include in people search because they have both an **IAM ID** and an **Employee ID**.
_Avoid_: Directory user, employee-only result

**Projection Plan**:
A saved scenario for one PI that contains captured funding inputs and editable cost assumptions. The plan is saved and copied as a whole.
See the [saved document contract](docs/PLAN.md#agreed-document-names-and-ownership).
_Avoid_: Project, live financial report

**Forecast Period**:
The window selected by end month for a **Projection Plan**, from 1 through 36 months,
counting its original snapshot month as the first month. All sources use the same
end month. Changing the period preserves entered source, appointment, allocation,
and expense dates.
_Avoid_: History window, source lifetime

**Refresh**:
Merging current source data into a saved **Projection Plan**. The plan starts in the current month and keeps its end month. Edits are kept, except **Budget Adjustments** on imported projects, which are replaced by the source budget. New people on the plan's projects are added; new projects are not.
_Avoid_: Reset, which discards every edit

**Nickname**:
A short, shared name for a project or for one project and task pair, set only by a PI or PM on that project and visible to everyone who can see the project. It is shown ahead of the official name and never replaces it; reverting a nickname restores the official name as the lead.
_Avoid_: Alias, label, display name

**Funding Source**:
An independently tracked pool of funding within a **Projection Plan**. It can represent an imported project/task pair or hypothetical funding. Project and task numbers identify its origin; its plan-local ID identifies it inside the scenario. Its editable name is separate from the captured project name used for grouping.
_Avoid_: Project when referring to every kind of source

**Budget Adjustment**:
A net scenario change to a **Funding Source**'s starting available money. Captured
budgets, spending, and commitments remain intact. Moving money between categories
preserves the source total; adding or removing funding changes that total. Budget
adjustments do not change forecast expenses or submit changes to accounting.
_Avoid_: Expense credit, booked spending, allocation

**Initial Planned Funding**:
The original pool amount or category budgets entered when a hypothetical
**Funding Source** is created. It is the baseline for later budget adjustments
and resets. It is user-entered funding, not a captured financial-system balance.
_Avoid_: Captured budget when describing hypothetical funding

**Appointment**:
A position or hypothetical hire within a **Projection Plan**, with salary, FTE, benefit, fee, and date assumptions. One person can have several appointments, and an appointment can receive funding from several sources.
_Avoid_: Person or employee when referring to a particular appointment

**Allocation**:
A dated share of an **Appointment** paid by a **Funding Source** or explicitly funded outside the plan. The appointment's collection is named `Allocations`; each in-plan allocation references `FundingSourceId`.
_Avoid_: Funding source when referring to a share assigned to an appointment

**Historical Expense Estimate**:
A monthly cost derived from a **Funding Source**'s captured spending averages for the plan's selected history window. A custom amount replaces that category's average until explicitly restored; zero turns it off.
_Avoid_: Added expense when referring to an adjusted historical amount

**Added Expense**:
A monthly or one-time planned cost owned by one **Funding Source**, with an entered description, category, amount, and schedule. It contributes in addition to historical estimates and appointment costs. A negative amount represents a cost credit.
_Avoid_: Allocation when referring to a scheduled expense

## Relationships

- Walter refers to a **Person** by **IAM ID** in navigation and client-facing person lookups
- A **Person** can be displayed from downstream project or personnel data without being navigable when Walter cannot identify their **IAM ID**
- Project lookup can navigate to a **Person** only when Walter can identify their **IAM ID**
- People search includes **Searchable People**
- Admin user search also reads **Searchable People** from the imported People table, including its email address; it does not fall back to Entra directory search
- Admin permission operations require a current People record with an **Employee ID**
- Granting an admin-managed role requires an enabled Entra account. Its user type must be `Member` or blank, and `extensionAttribute7` must match the selected **IAM ID**
- If Walter already links the **Person** to an Entra account, it checks only the linked object. A missing or ineligible object blocks the grant. A first-time link requires exactly one eligible match across all result pages
- Walter users and permissions remain keyed by Entra object ID, allowing grants before first login; reading and removing roles resolve the existing Walter user by **IAM ID** without Graph
- Admin grants save the selected People record's name, **Employee ID**, and nullable email to Walter; campus IAM supplies the Kerberos username. Missing email is not inferred from a login ID
- The [normal login profile refresh](web/server/Services/UserProfileOrchestrator.cs) can later replace these saved fields, including the email read by the **Accrual Viewer Report** recipient provider
- After Graph returns an eligible account, Walter rejects the grant with HTTP 409 if the selected **Person** is linked to another account or the returned account is linked to another **Person**. Imported identities can lag campus changes until the next successful People refresh
- An **Accrual Snapshot** classifies each employee as active, **Approaching Cap**, or **At Cap**
- An **Accrual Snapshot** identifies the employee recipient email for each employee row
- Employees who are **Approaching Cap** or **At Cap** are eligible for accrual notifications
- An **Accrual Notification** can be sent again in later months while the employee remains **Approaching Cap** or **At Cap**
- An **Accrual Notification** uses the recipient's **Employee Group** to choose the correct wording and leave-request call to action
- An employee receives at most one **Accrual Notification** for the same **Accrual Snapshot**
- An active **Accrual Viewer** receives the monthly **Accrual Viewer Report**
- A scheduled notification run does not create new **Accrual Notifications** when the latest **Accrual Snapshot** has already been notified
- Employees with unmapped classifications receive the **Generic** employee-group variant
- A **Projection Plan** keeps **Funding Sources** and **Appointments** as separate collections
- An **Appointment** owns its **Allocations**, which can refer to several **Funding Sources**
- A **Funding Source** owns its **Historical Expense Estimates** and **Added Expenses**
- A **Funding Source** retains its starting budget definition separately from its **Budget Adjustments**
- Resetting **Budget Adjustments** leaves source dates, appointments, allocations, and expenses unchanged
- Changing the plan's history window preserves custom historical amounts and all **Added Expenses**
- Removing a **Funding Source** removes its expenses and allocations but retains the appointments and leaves those shares unallocated

## Example dialogue

> **Dev:** "Should we notify only employees whose balance is 100% of cap?"
> **Domain expert:** "No. Use the report's **At Cap** threshold, which starts at 96%, notify employees who are **Approaching Cap**, and send the **Accrual Notification** again each month while the risk remains."
>
> **Dev:** "Should admins receive the **Accrual Viewer Report** because they can view accrual pages?"
> **Domain expert:** "No. Only active users explicitly assigned the **Accrual Viewer** role receive it."

## Flagged ambiguities

- "At cap" can sound like exactly 100% of the cap; resolved: **At Cap** follows the report threshold and starts at 96%.
- Multiple accrual rows for the same employee can carry different emails; resolved: use the most recent non-empty employee email.
- "Faculty" can exclude academic researchers or coordinators; resolved: **Faculty Academic** includes fiscal-year academic appointee classifications used by the accrual report.
