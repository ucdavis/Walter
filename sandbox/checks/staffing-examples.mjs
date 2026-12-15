// Run against a local sandbox to create editable plans for comparing Staffing views.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { signIn } from './journeys.mjs';

const baseURL = process.env.SANDBOX_URL || 'http://localhost:5280';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ baseURL });
  await page.goto('/login');
  await signIn(page, /Ada Example/, 'DEMO000001');
  const path = '/api/projections/by-iam/DEMO000001';
  const response = await page.request.get(path + '/seed?historyMonths=6');
  assert.equal(response.status(), 200);
  const { draft } = await response.json();
  const { appointments, fundingSources } = draft.content;
  const [taylor, morgan] = appointments;
  const [lab, sky, soil] = fundingSources;
  assert.equal(taylor.name, 'Taylor Sample');
  assert.equal(soil.projectNumber, 'SP0DEMO102');
  const day = (offset, date = 1) => {
    const value = new Date(draft.seededAt.slice(0, 7) + '-01T00:00:00Z');
    value.setUTCMonth(value.getUTCMonth() + offset, date);
    return value.toISOString().slice(0, 10);
  };
  const share = (fundingSourceId, percent, startDate = null, endDate = null) =>
    ({ fundingSourceId, percent, startDate, endDate });
  const teamOnly = process.argv.includes('--team-only');
  async function create(name, content = draft.content) {
    if (teamOnly && content === draft.content) return;
    const result = await page.request.post(path, {
      data: { creationKey: randomUUID(), draft: { ...draft, content, name } },
    });
    assert.equal(result.status(), 200, await result.text());
    const { id } = await result.json();
    const views = content === draft.content ? ['paint', 'choices'] : ['cards', 'ask', 'desk', 'review', 'blocks', 'board', 'scenario'];
    for (const view of views) {
      console.log(name, baseURL + '/projections/DEMO000001/' + id + '?section=staffing&staffingView=' + view);
    }
  }

  sky.name = 'Sky Garden';
  soil.name = 'Rainbow Soil';
  lab.name = 'Lab start-up';
  morgan.allocations = [share(lab.id, 0.6), share(null, 0.4)];
  const pilot = {
    ...sky, id: ++draft.content.lastFundingSourceId, name: 'Fieldwork pilot',
    actuals: [], budgets: [ { ...sky.budgets.find(row => row.expenditureCategory.startsWith('03 ')),
      budget: 45000, spentToDate: 0, committed: 0 } ],
    awardName: null, awardNumber: null, capturedStartDate: null, capturedEndDate: null,
    plannedBudgetMode: 'Categories', projectName: null, projectNumber: null, projectType: null,
    runRates: [], sourceKind: 'Planned', startDate: day(0), taskName: null, taskNumber: null,
  };
  fundingSources.push(pilot);
  appointments.push({
    ...morgan, id: ++draft.content.lastAppointmentId, isSeeded: false, employeeId: null,
    name: 'Riley Park', title: 'Field assistant', positionNumber: null, fte: 0.25,
    startDate: day(2, 15), endDate: day(7, 0), allocations: [share(pilot.id, 1)],
  });
  await create('Spring staffing decisions');

  // Several people draw on the same award. The open shares start on different days.
  const team = structuredClone(draft.content);
  const hire = (name, title, fte, monthlySalary, allocations, startDate, endDate) => {
    team.appointments.push({
      ...morgan, id: ++team.lastAppointmentId, isSeeded: false, employeeId: null,
      name, title, positionNumber: null, fte, monthlySalary, startDate, endDate, allocations,
    });
  };
  hire('Sam Rivera', 'Graduate researcher', 0.5, 4600, [
    share(sky.id, 0.5), share(soil.id, 0.5, null, day(2, 1)),
  ], day(0), day(10, 0));
  hire('Avery Chen', 'Lab technician', 0.75, 5200, [
    share(lab.id, 0.5), share(null, 0.25), share(sky.id, 0.25, null, day(5, 15)),
  ], day(0), day(12, 0));
  hire('Casey Nguyen', 'Field assistant', 0.35, 3800, [
    share(sky.id, 1, null, day(6, 0)), share(null, 1, day(6)),
  ], day(1, 12), day(9, 0));
  hire('Jordan Lee', 'Visiting scholar', 0.4, 5750, [
    share(null, 0.5), share(soil.id, 0.5, null, day(2, 1)), share(lab.id, 0.5, day(7)),
  ], day(0), day(9, 0));
  // Give the lab enough funding for part of the open time.
  team.fundingSources[0].balanceAdjustment += 40000;
  await create('Lab planning · shared grants', team);

  draft.content.forecastMonths = 18;
  lab.projectType = null;
  taylor.allocations = [
    share(sky.id, 0.75), share(soil.id, 0.5, null, day(1, 15)),
    share(soil.id, 0.25, day(3), day(4, 0)), share(null, 0.25, day(4)),
  ];
  morgan.allocations = [share(lab.id, 1)];
  appointments[2].allocations = [];
  appointments[2].hasUnmatchedFunding = true;
  appointments.push({
    ...taylor, id: ++draft.content.lastAppointmentId, title: 'Instructor',
    positionNumber: 'DEMO-SECOND', fte: 0.2, allocations: [share(null, 1)],
    startDate: day(5), endDate: day(8, 0),
  });
  await create('Midmonth changes and exceptions');
} finally {
  await browser.close();
}
