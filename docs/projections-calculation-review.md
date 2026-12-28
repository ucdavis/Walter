# Projection calculations

A projection combines captured financial inputs with assumptions about future
costs. Each imported funding source has its own capture date. Editing an
assumption changes the forecast while preserving booked spending. Reopening a
saved plan does not advance its capture dates.

A funding source is one project/task pair or an entered planned source. Tasks
keep separate balances and allocations even when every task of a project is
selected. A project rollup does not allow one task's surplus to cover another
task's shortfall. A source's editable name does not change its captured
project or task identity.

## Plan period and notes

The plan forecasts 1 through 36 months, selected by end month, with 12 as the
default. Its original snapshot month is the first month. A January 2026 snapshot therefore forecasts January
through December 2026 at 12 months, or through December 2028 at 36 months. Reopening
the plan does not move that period to today's date.

All funding sources share this period. Adding a source does not extend it.
Changing duration preserves source, appointment, allocation, and expense dates;
only costs eligible within the selected period contribute. Open-ended sources
run through the plan's end month. Sources captured or first available after that
month remain in the plan but contribute no balance or forecast costs within the
period. Their dates can become eligible if the user extends the duration.

Every displayed projected balance refers to the common plan-end month. A source
ending earlier carries its final balance forward without new charges, subject
to the snapshot-month personnel credit rule below. A balance at the selected end
month does not describe costs or funding adequacy beyond that period.

Optional plan notes describe assumptions or purpose and have no calculation
effect. Saving and duplicating a plan preserve its notes and selected duration.

## Fresh snapshot selection

Fresh snapshots begin with active projects where the person is the project-level
PI. Internal tasks marked `Inactive` are excluded. Other project types are
excluded when their latest award end date is before the UTC capture date.
Missing award end dates and awards ending on the capture date remain eligible.
Award expiry determines inclusion. Source dates determine forecast eligibility;
imported tasks initially inherit their project's dates, which the plan can edit.

Eligible tasks remain independent sources, with their own category balances,
monthly costs, and captured expense averages. Initial staffing includes only
appointments with a personnel funding record matched to a selected task. This
includes matching unsplit salary records even when their salary needs input and
allocations cannot yet be constructed. Records with only blank or unmatched task
identifiers cannot establish membership in a selected task.

For retained appointments, deliberately unchecked tasks leave their shares
unallocated. Blank or unmatched personnel task identifiers also leave funding
unallocated rather than assigning it to another task. Existing outside funding,
including funding excluded by source eligibility, remains separate.

Removing a source removes its expenses and allocations while retaining employee
assumptions. It does not redistribute those allocations or fill the gap with
outside funding. Adding the source again captures fresh financial inputs and
expense estimates without restoring old edits or importing staffing. Opening or
saving an existing plan preserves its captured inputs without refreshing them.

## Refreshing a saved plan

Refresh moves the plan's snapshot to the current capture. The first forecast
month and the salary base month move with it. The end month stays, unless it has
passed; then the plan gets the default 12 months.

- A kept salary, including a hire who has already started, is increased by any
  annual adjustment between the old and new snapshot months. Without this, moving
  the base month would drop the raise.
- Budget adjustments on imported projects are removed, because a change made in
  AE would otherwise count twice.
- One-time expenses dated before the new first month leave the forecast. One in
  the first month may already be in the source's spending, so the user is asked
  to check it.
- Funding splits edited in the plan stay. The preview names people whose split
  still differs from UCPath. Staffing marks them and offers the UCPath split.
- Planned hires stay. If people are added and a planned hire has started, the
  user is asked whether they are the same person.
- Planned funding keeps its full amount after it starts, because Walter has no
  record of spending against it. The preview asks the user to check it.
- Pay that already matches the new source value takes the source value, with no
  raise added.
- People and projects missing from the source keep their last captured values. A
  person paid from a missing project keeps the plan's split, so its cost stays in
  the forecast. If a missing person returns, values that differ from the source
  stay in the plan.
- Unedited pay takes the source value even when a raise month has passed and the
  source has not changed. The base month still moves, so the next raise is the
  following year's.
- A new person without a source funding split is added with no funding, and a
  changed position is added beside the old appointment. The user is asked to
  check both.
- A project takes its new source name or nickname unless it was renamed in the
  plan. Task names stay, because the plan does not record whether they were
  edited.

## Salary and benefits

Salary is required as an explicit full-time rate before saving; zero is valid.
Fresh imported drafts can contain missing salaries until reviewed. Before annual
salary adjustments, each
funding source's salary cost for a full month is:

```text
full-time monthly salary × appointment FTE × source share of the appointment
```

For example, a $120,000 full-time annual salary is $10,000 per month. At 50% FTE,
the appointment costs $5,000 per month. If two projects each fund half the
appointment, each pays $2,500. Funding rows show both the 50% appointment share
and its equivalent of 25% full-time FTE.

Benefits are calculated from each funding source's salary cost:

```text
benefits = salary cost × (composite benefit rate + vacation cost rate)
```

The example below uses illustrative rates of 30% for composite benefits and 10%
for vacation. These are not current UC Davis rates.

| Per project, full forecast month | Annual salary $120,000 | Annual salary $132,000 |
| -------------------------------- | ---------------------: | ---------------------: |
| Salary                           |                 $2,500 |                 $2,750 |
| Benefits plus vacation           |                 $1,000 |                 $1,100 |
| Total                            |                 $3,500 |                 $3,850 |

Changing salary preserves FTE, funding shares, and booked actuals. Changing FTE
preserves each allocation's share of the appointment. For example, increasing
an equally split 50% appointment to 75% increases each source's full-time share
from 25% to 37.5%. FTE may be zero through 100%; one value applies throughout
the appointment's eligible forecast.

CBR defaults to 20% for hypothetical hires and missing imported rates. This is
an editable planning assumption for the expected postdoc-heavy roster. Supplied
rates, including zero, are preserved. Use lookup rate explicitly applies a
job-code/rate-set estimate; changing a selection alone does not replace an
entered rate. Existing saved plans retain their assumptions when defaults or
lookup values change. The vacation cost rate defaults to 0, and supplied
vacation values are preserved. The vacation field represents an additional
salary-based cost in this calculator; it does not track an employee's vacation
hours. UC Davis's title-code CBR mapping is a planning estimate rather than
confirmation of an individual employee's rate. See the
[CBR and vacation assessment guidance](https://financeandbusiness.ucdavis.edu/finance/costing-policy-analysis/cbr)
and [CBR lookup guidance](https://financeandbusiness.ucdavis.edu/finance/costing-policy-analysis/cbr/cbr-lookup).

## Personnel dates and partial months

Salary and benefits apply only on dates when the funding source, appointment, and
funding entry are all active. Start and end dates are inclusive. The calculator counts calendar
days, including weekends, within each month:

```text
monthly personnel estimate = full-month cost at the funding share
                             × eligible days / calendar days in the month
```

For a full-month funding share of $2,500 salary and $1,000 benefits:

| Eligible dates               |  Salary | Benefits |
| ---------------------------- | ------: | -------: |
| February 20 through 28, 2026 | $803.57 |  $321.43 |
| March 1 through 5, 2026      | $403.23 |  $161.29 |

An appointment ending March 10 has no eligible days with funding starting March 31.
A source starting April 1 has no salary or benefits forecast before April.

For a $5,000 monthly appointment funded entirely by Project A through March 15
and Project B starting March 16, the salary allocations are $2,419.35 to A and
$2,580.65 to B. Calculations retain precision until amounts are displayed.

Changing appointment dates preserves explicit funding dates. Removing an
appointment removes its allocations and forecast costs; captured booked costs
remain. A hypothetical hire requires a start date and may have an open end.

Each allocation is between 0% and 100% of the appointment. Funding percentages
are used as entered. Missing funding is not redistributed, and overlapping
allocations are not scaled down even when their total exceeds 100%. An allocation
ending March 15 and another starting March 15 both include that day. Plans can
be saved with funding gaps or overlaps.

## Editing allocation periods

The appointment timeline opens a funding split for a selected period. Apply
replaces all allocations inside that period and preserves funding on either
side. Dates are inclusive. If A funds January 1 through December 31 and the
user replaces July 1 through September 30 with B, A remains through June 30
and resumes October 1. A partial-month replacement follows the same daily rule.
An empty split leaves the selected period unallocated.

Entire appointment and Through appointment end are explicit choices for dates
without an additional allocation boundary. The appointment and source still
limit eligible costs. Changing a destination preserves the entered percentage
and dates. Source availability can leave part or all of the period unfunded;
the editor does not silently move or shorten it. Captured balances and booked
spending remain unchanged.

Outside this plan is a valid allocation destination. It counts toward funding
coverage and creates no charge against a source in this plan. Unallocated
funding has no allocation and is not automatically assigned outside. New entries
require an explicit source and percentage. Multiple entries for one source are
allowed, including repeated periods.

Coverage feedback checks dated boundaries within the forecast period. A month
with no funding for half its active days and 200% for the other half has both a
gap and overallocation, despite its average being 100%. Affected months and the
checked-through date appear in the details. The check does not establish funding
beyond that horizon. Coverage follows source availability dates; a later capture
timestamp changes the source's financial forecast boundary, not when the source
existed.

Applying reviewed allocations clears an unmatched-import notice, including
when the reviewed split is unchanged. Gap and overlap feedback still reflects
the resulting schedule. Cancel, salary edits, and source additions do not clear
that notice.

## Snapshot balance

An imported source's snapshot time records when Walter begins capturing its
inputs. Its UTC date anchors its history window, forecast months, and
partial-month calculations. Sources captured together share that timestamp;
adding a source later does not change existing sources' timestamps. Every
source records its own timestamp explicitly. The selected plan period remains
anchored to the original plan snapshot.

In the financial rules below, snapshot month means the individual source's
capture month. Employee salary and COLA bases remain tied to the original plan
snapshot or the planned hire's starting rate, as described below.

Portfolio totals, monthly costs, and personnel data arrive through separate
imports. The plan uses the latest available inputs from each source. Their
refresh times can differ, so the snapshot does not guarantee that all inputs
are complete through one financial cutoff.

```text
snapshot balance = budget - spent to date - commitments
planning balance = snapshot balance + scenario adjustment
```

Budget, spent to date, and commitments are totals captured at the snapshot date.
Changing a planning balance preserves these captured figures and records the
difference separately. The adjustment changes the starting balance once; it is
not an expense or recurring income.

An entered planned source has no captured spending. Its full entered amount
becomes available on its start date, with no earlier available balance or
forecast spending. The amount is not reduced by a probability of receiving it.
It retains the original plan's time anchor, even if entered later. Its forecast
begins in the later of the original plan snapshot month or its start month.

Monthly actuals are the booked cost totals for each category and month. They
describe spending during that month, rather than the money remaining at its end.

The calculation treats booked snapshot-month costs as already included in spent
to date. Those costs remain visible as actuals and are not deducted from the
snapshot balance again. Only additional forecast spending reduces that balance.
This assumes the captured monthly actuals and portfolio totals align. Different
import timings can break that assumption and affect the resulting forecast.

Commitments remain reserved throughout the forecast. Planned costs, including
generated recurring estimates, reduce the balance without being offset against
those commitments. The captured commitment totals are grouped by category and
do not identify which forecast expenses fulfill them, so the same obligation
can be counted twice.

For example, a $100,000 budget with $40,000 spent and $10,000 committed starts
at $50,000. If the forecast also includes the same $10,000 purchase, it shows
$40,000 remaining. This overlap can understate the available balance. The
calculator does not automatically reconcile commitments with forecast costs.

Each source keeps its own balance. A surplus on one task does not cover a
shortfall on another. Its outlook and monthly detail begin in its capture month,
or the availability month for later planned funding, and continue through the
common plan-end month. A source first available or captured after that period
has no financial rows within it. The snapshot month shows booked actuals and additional
forecast spending. The calculator does not reconstruct balances for earlier
months from the captured balance and past spending.

Historical monthly spending remains in the saved plan. Its averages supply
generated recurring expense estimates for the selected history window.
Snapshot-month spending also remains available for the personnel calculation
below. Reopening a plan preserves these captured costs and dates.

For example, an October plan can add a task in November with $50,000 available,
including $2,000 of booked November salary. If November's salary estimate is
$5,000, the added source forecasts the $3,000 unbooked remainder and ends at
$47,000. It does not apply November's balance back in October or deduct the
booked $2,000 again. Existing October sources and employee salary assumptions
remain unchanged.

### Category worksheet

Source outlooks show an inline worksheet with expenditure categories as rows and
the plan's months as columns. Net forecast costs and, for sponsored funding,
month-end category balances come directly from the existing calculator results.
Months before a source becomes eligible show no value rather than carrying its
captured balance backward. Signed forecast credits remain credits, not shortfalls.

Internal and unknown-basis sources show category spending with overall source
balances; their category rows do not imply separate funding limits. The worksheet
shows additional forecast costs; booked spending remains included in the saved
starting balances and is not deducted again. The worksheet replaces the separate
monthly totals and category budget summary tables. Captured category amounts and
budget changes remain in the funding editor. Budget-warning links focus this
worksheet in month-end balance mode. It uses the shared expandable-table view;
expansion changes presentation only.

The source summary shows funding end dates and starts after the plan's snapshot
date, followed by opening balance, planned spending, and ending balance. The
salary, fringe, and other-cost breakdown sits with these totals above the chart.
Capture metadata remains available in the funding editor.

### Staff worksheet

Source outlooks show each appointment's estimated salary, fringe, and fee
remission by month. Expanding an appointment reveals these components in aligned
rows and its funding dates, shares, and editor links. The shared fullscreen
table retains the source identity and expanded appointment.

These amounts come from the calculator's existing appointment charges, including
FTE, COLA, source and allocation date limits, and daily proration. Fringe includes
CBR and vacation accrual. Fee remission is prorated by allocation and eligible
days independently of FTE and COLA. Added expenses are not attributed to people.

In the source's starting month, appointment rows show full-month estimates
within their eligible dates. Recorded salary and fringe are known by source and
expenditure category, not by appointment. When needed, a separate signed
starting-month adjustment reconciles the estimates to additional personnel
forecast costs. It does not assign recorded spending or credits to individual
employees. Each category's adjustment is capped at its estimate for positive
recorded spending; recorded credits can produce a positive adjustment. Fee
remission is not reduced by recorded category 08 expenses.

For example, $10,000 in appointment estimates and $3,000 already recorded give a
-$3,000 adjustment and $7,000 in additional personnel costs. Existing forecast
and budget calculations are unchanged, and these derived details are not
persisted.

### Outlook category warnings

The plan summary, source outlook, and funding source list flag any category that
falls below zero during the forecast for Sponsored sources and planned funding
with category budgets. These warnings remain visible if the category later
recovers or the overall source, project, or plan balance is positive. Internal
and unknown-basis sources do not imply separate category limits. Sources outside
the forecast period do not contribute warnings.

The summary shows the earliest overall or category shortfall and names the
affected source. Category warning links open the category worksheet in month-end
balance mode. Grouped project rows retain the task warnings. Overall balances and
chart lines still show the actual source totals; warnings do not change costs or
net balances. The setup review also includes category shortfalls.

Missing, used salary and fringe budgets follow the same rule as Staffing,
including booked costs with no additional first-month forecast. The overview
additionally includes other category deficits, such as supplies or fee remission.

### Personnel budget warnings

The calculator retains each expenditure category's balance. Staffing warnings for
`Sponsored` and `Sponsored Capital` sources examine salary category 01 and fringe
category 02 separately. A positive overall balance does not cover a deficit in
either category. Fringe includes the appointment's CBR and vacation accrual costs.
Fees remain in category 08 and do not drive sponsored personnel category
warnings yet; they still count against general-pool funding.

`Internal` sources use their general available pool. Internal spending can still
have expenditure-category rows; those rows do not establish separate spending
limits. Planned funding chooses a Source type when created: Internal uses one
shared balance, and Sponsored uses separate category budgets.
Category-based planned funding uses the same salary/fringe checks as sponsored
funding. Unrecognized imported project types have an unknown budgeting basis
rather than being treated as unrestricted. Imported source classification uses
the project type, not the presence of category rows or the budgetary-control flag.

Shortfalls mean a balance below zero at month end. The affected source segment
warns for all appointments allocated to it in that month; the warning does not
attribute the deficit to a particular appointment or infer a daily exhaustion
date. Exactly zero is not a shortfall. Recovered months clear the warning.
Existing and forecast deficits use the same presentation. Gaps in allocation
coverage remain separate from budget shortfalls, and warnings do not block saves.

A missing personnel category budget supplies no available funding. When used,
the warning explains that no salary or fringe budget was recorded. Usage includes
positive booked costs even when snapshot-month netting leaves no additional
forecast cost. A missing, unused category does not warn. An overall source
surplus does not clear a salary or fringe shortfall; availability must be added
to the affected category.

### Category editing and rebudgeting

Imported category availability begins at captured budget minus spent-to-date and
commitments. Net category adjustments change that available amount without
rewriting any captured values. A move between categories subtracts from one and
adds the same amount to another. An explicit funding adjustment changes the
selected category and the source total once. Sponsored totals are derived from
category amounts; their overall balance is not edited independently.

For example, moving $5,000 from supplies to salary raises salary availability by
$5,000 and lowers supplies by $5,000. Forecast salary, fringe, indirect costs, and
fees do not change. A negative donor category remains visible and saveable. There
are no automatic companion fringe or indirect budget movements.

The editor uses the financial-system category lookup, including categories absent
from the source's capture. A newly funded category uses its scenario budget for
the personnel checks while preserving the absence of an original captured row.
An explicitly entered zero is distinct from no budget definition.

Budget definitions apply from the source's capture or planned start throughout
its forecast; this increment has no effective-dated budget movements. Planned
funding chooses its budgeting type at creation and retains the initial entered
amounts separately from subsequent adjustments. Reset budget changes restores
the original category budgets or general pool, leaving dates, appointments,
allocations, and expenses alone. Duplicating a plan retains both the starting
definition and net adjustments. No individual editing history is stored.

## Snapshot-month personnel costs

For each funding source, salary and benefits are calculated separately. The
calculator first sums the eligible-day estimates for all relevant appointments across the entire
source snapshot month, then subtracts the amount already booked for that source
and category. Costs booked to one task do not offset another task's estimate:

```text
additional personnel forecast = max(month's personnel estimate - booked actual, 0)
month-end balance = planning balance - total additional forecast spending
```

| Salary estimate for one source | Booked this month | Additional forecast |
| ------------------------------ | ----------------: | ------------------: |
| $2,500                         |            $1,000 |              $1,500 |
| $2,750                         |            $1,000 |              $1,750 |
| $900                           |            $1,000 |                  $0 |

Reducing an estimate below the booked amount does not refund booked costs.
Salary and benefits use separate comparisons because their postings can arrive
at different times. Eligible days before the snapshot date still contribute to
the estimate because their costs may not yet be booked. For a March 20 snapshot,
an appointment active March 1 through 10 with a $1,000 estimate and $800 booked costs
still forecasts $200. The calculator does not also prorate personnel to days
after the snapshot. Later months use their eligible-day estimates.

Credits are negative actuals and follow the same formula. A zero estimate with
a $100 booked credit produces $100 of additional forecast. This adjustment
also applies to credits booked after a source's end month, while that end date
continues to limit appointment and expense forecasts.

## Additional expenses and fee remission

The source history averages used for recurring estimates exclude categories
01 Salaries and Wages, 02 Fringe Benefits, and 04 Equipment. Category 08 Fellowship
& Scholarships remains included. Booked actuals remain available for balances
and snapshot-month personnel netting.

Explicit monthly and one-time expenses are additional planned costs. Salary and
fringe are entered through Staffing; added expenses use the remaining categories,
including equipment and fellowship/scholarship costs. Added expenses are not
reduced by booked costs. Amounts may be positive, zero, or negative; negative
amounts reduce forecast spending.

### Historical estimates and custom amounts

Each source retains its captured 3-, 6-, and 12-month expense averages. The plan's
history setting selects which captured averages to use. Changing that setting
does not fetch new data or alter balances, source capture dates, or appointments.

A historical category normally follows the selected average. Editing its amount
sets a custom monthly amount that survives later history-window changes. Explicit
zero turns that estimate off. Use historical amount removes the custom amount and
returns to the currently selected window. A custom amount remains custom even
when it happens to equal that window's average. Applying an unchanged automatic
estimate leaves it following history.
Turn off estimate explicitly fixes the amount at zero, including when the current
historical average is already zero but another window contains costs.

For example, supplies average $500 per month over three months and $600 over six
months. If the planner adjusts supplies to $300, changing to six months keeps
$300. Use historical amount then changes it to $600. A separately added supplies
expense is additional to either amount and is never replaced by a history change.

The historical category list includes categories present in any captured window
and categories with custom amounts. If a category has no costs captured in the
selected window, its historical baseline is zero. This does not establish that
the underlying financial imports are complete. A custom amount still applies.
Negative captured averages remain negative.

Historical estimates use the source's eligible forecast period and have no custom
schedule. For a separately scheduled cost, add a monthly or one-time expense.

### Expense schedules

Added expenses require a starting month. Its default is the later of the source's
capture month and availability month. Monthly expenses can use an explicit ending
month or follow the source's end. Following the source also follows later edits
to its end date; an explicit expense ending month stays fixed. If the source has
no end date, the selected plan period limits the calculation. The editor displays
that end month. Changing the duration changes that limit without rewriting an
explicit expense ending month.

The editor does not accept a starting or ending month after the plan's end month.
Shortening a plan keeps its saved expenses, but editing one whose dates now fall
after the plan end requires choosing dates within the plan.

Recurring expenses, including generated estimates, are prorated for days when
the funding source is active within their applicable months. Source start and
end dates are inclusive.
In the snapshot month, only days after the snapshot date count. The snapshot day
itself is excluded.

For a $310 monthly expense and an October 16 snapshot:

| Source dates                       | Eligible days         | Additional forecast |
| ---------------------------------- | --------------------- | ------------------: |
| Active throughout October          | October 17 through 31 |                $150 |
| Ends October 20                    | October 17 through 20 |                 $40 |
| Starts October 20, ends October 31 | October 20 through 31 |                $120 |

Later months use all days when the source is active. A fully active month uses
the full monthly amount; a month with no eligible days has no recurring forecast.

One-time expenses use their full amount when the specified month overlaps the
source's dates and falls within its forecast period, starting with the snapshot
month or later availability month. They are not prorated by day.
For an October 16 snapshot, a $1,000 October expense still adds $1,000 if the
source ended October 10. The expense specifies a month, not a posting date.
Entries outside the eligible months stay in the saved plan but do not contribute
to the forecast; changing the dates can make them applicable again.

An appointment's fee-remission amount is the appointment's total monthly cost. It is split
across funding shares without FTE or COLA scaling, then prorated by calendar days
when the funding source, appointment, and funding entry are all active. Start and end
dates are inclusive. No overlap means no fee forecast.

```text
monthly fee forecast = appointment's monthly fee × funding share
                       × eligible days / calendar days in the month
```

For a $1,500 monthly appointment fee and a 50% funding share:

| Eligible dates    | Eligible days | Fee forecast |
| ----------------- | ------------: | -----------: |
| June 1 through 15 |      15 of 30 |         $375 |
| June 1 through 30 |      30 of 30 |         $750 |

The snapshot month uses all eligible days, including those before the snapshot
date. For a June 20 snapshot, the June 1 through 15 example still adds $375.
The fee forecast is additional spending and is not reduced by booked
category 08 costs, because that category also contains other fellowship and
scholarship costs. A $750 full-month fee forecast remains $750 even with $400
already booked in category 08. The $400 remains visible as actuals and is already
included in the snapshot balance under the inclusion assumption described above.

Generated category 08 estimates and explicit monthly/one-time expenses remain
additional costs. Entering the same fees as both an explicit expense and an appointment's
fee-remission amount would count them twice. No standard fee amount is supplied
automatically.

The forecast does not determine whether an employee qualifies for fee remission
or look up tuition and fees. See [Graduate Studies' tuition and fee remission guidance](https://grad.ucdavis.edu/tuition-and-fee-remission)
for those rules.

### Open fee-remission question

Category 08 Fellowship & Scholarships includes costs beyond employee fee
remission. Its historical recurring estimate and entered employee fee amounts
currently both contribute to the forecast. How should the forecast distinguish
other category 08 costs from fee remission and avoid counting the same fees
twice? This remains unresolved; category 08 continues to use its historical
estimate alongside any employee fee amounts.

## Annual salary adjustments

Fresh appointments default to a 3% annual adjustment in July. The rate and month
are editable per appointment. Negative adjustments above -100% model recurring
salary reductions; zero leaves salary unchanged. Saved plans retain their rate
and month when defaults change.

The adjustment, also called COLA, compounds annually in the configured month.
For appointments captured in the original plan snapshot, the entered salary is
the full-time rate at that date. The first adjustment occurs in the configured
month strictly after the original plan snapshot month, even if the appointment
starts later. If that snapshot is in July, a July adjustment is not applied
again that year; the following July receives the next adjustment.

For a $2,500 monthly project salary and a 3% July COLA, the cost becomes $2,575
in the first applicable July, $2,652.25 in the second, and $2,731.8175 in the third.
Calculations retain precision; the UI formats amounts as currency.

For a hypothetical hire starting after the original plan snapshot month, the
entered salary is the full-time rate at the appointment's start. Its first COLA occurs
in the configured month strictly after the start month. No increase applies in
the start month.

With a January 2026 plan snapshot, an August 2026 hire at $120,000 annually and a 3%
July COLA has a full-time monthly rate of $10,000 in August 2026, $10,300 in
July 2027, and $10,609 in July 2028. A July 2026 hire also receives its first
increase in July 2027.

A hypothetical hire starting in or before the original plan snapshot month
uses that snapshot date as its salary base. Moving its start
date changes that base according to the same rule. Reopening the plan preserves
the saved snapshot and appointment dates. Adding a funding source with a later capture date does
not change salary bases.
