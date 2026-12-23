import { checkProjection, inspectDatePicker, pickMonth } from './journeys.mjs';

// Each journey starts at a known route. Wait for the state-specific content before scanning.
export async function scanPmStates(page, journey, scan) {
  const role = (type, name) => page.getByRole(type, { name, exact: true });
  const button = name => role('button', name);
  const heading = name => role('heading', name);
  const link = name => role('link', name);
  const ada = '/projects/DEMO000001';
  const sky = ada + '/SP0DEMO101';
  const robin = '/projects/DEMO000003';
  const internal = ada + '/FPDEMO0104';
  const piList = link('Professor Robin Fiction');
  async function visit(label, path, ready, explore) {
    await journey(label, async () => {
      await page.goto(path);
      await ready.waitFor();
      await scan(label);
      if (explore) await explore();
    });
  }

  await visit('PM dashboard', '/', piList, async () => {
    await role('tab', /^Alerts/).click();
    await page.getByRole('alert').filter({ hasText: 'Rainbow Soil' }).first().waitFor();
    await scan('Dashboard alerts');
    await page.keyboard.press('Control+k');
    const search = page.getByPlaceholder('Search projects, people, reports...');
    await role('option', /Ada Example/).first().waitFor();
    await role('option', /My Personnel Report/).waitFor();
    await scan('Search opened');
    await search.fill('Sky Garden');
    await role('option', /Sky Garden/).first().waitFor();
    await scan('Search results');
    await search.fill('no-matching-sandbox-project');
    await page.getByText('No matches found.').waitFor();
    await scan('Search with no matches');
  });
  await visit('Managed investigators', '/principalInvestigators', piList, async () => {
    await button('Expand table').click();
    await button('Collapse table').waitFor();
    await scan('Expanded investigators table');
  });
  await visit('Named manager investigator list', '/principalInvestigators/DEMO000002', piList);
  await visit('Ada portfolio', ada, button(/Morgan Makebelieve/));
  await visit('Robin portfolio', robin, button(/Casey Placeholder/));
  await visit('Moon Orchard project', robin + '/SP0DEMO103', button(/Casey Placeholder/));
  await visit('Rainbow Soil project', ada + '/SP0DEMO102', button(/Taylor Sample/));
  await visit('Sky Garden project', sky, button(/Taylor Sample/), async () => {
    await button('Graph View').click();
    await button('Table View').waitFor();
    await button('Show more').click();
    await button('Expand all').click();
    await button('Collapse all').waitFor();
    await scan('Project chart, personnel and award details expanded');
  });
  const balancedAlert = page.getByRole('alert').filter({ hasText: 'GL/PPM is Balanced' });
  await journey('Internal project', async () => {
    await page.goto(internal);
    await button(/Morgan Makebelieve/).waitFor();
    await balancedAlert.waitFor();
    await scan('Internal project');
    await link(/View expenditure categories for task/).click();
    await heading('Expenditure Category Breakdown').waitFor();
    await role('combobox', /Task/).waitFor();
    await scan('Internal task expenditure breakdown');
  });
  await journey('Reconciliation', async () => {
    await page.goto(internal);
    await balancedAlert.click();
    const project = page.getByText('Project FPDEMO0104', { exact: true });
    await project.waitFor();
    await link('Details').waitFor();
    await scan('Reconciliation');
    await link('Details').click();
    await heading(/^PPM Tasks \([1-9]/).waitFor();
    await project.waitFor();
    await scan('Reconciliation detail');
  });
  await visit('Project costs', '/projectcosts/DEMO000001/SP0DEMO101', link(/900000 Open/), async () => {
    await button('From Any start date').click();
    await role('spinbutton', 'Calendar year').waitFor();
    await scan('Project costs date picker');
  });
  await visit('Burndown chart', '/projectburndown/DEMO000001/SP0DEMO101', heading('All Expenses'), async () => {
    for (const series of ['Personnel', 'Non-Personnel']) {
      await role('tab', series).click();
      await heading(series).waitFor();
      await scan('Burndown chart: ' + series);
    }
  });
  for (const [project, path, sponsored] of [
    ['Moon Orchard', 'DEMO000003/SP0DEMO103', true],
    ['Rainbow Soil', 'DEMO000001/SP0DEMO102', true],
    ['Internal project', 'DEMO000001/FPDEMO0104', false],
  ]) {
    await visit(project + ' costs', '/projectcosts/' + path, link(/Open in Aggie Enterprise/).first());
    if (sponsored) await visit(project + ' burndown', '/projectburndown/' + path, heading('All Expenses'));
  }
  await visit('PM projections', '/projections', piList, async () => {
    await heading('Latest projections').waitFor();
    await heading('My Principal Investigators').waitFor();
    const latest = role('region', 'Latest projections');
    await latest.getByText('No saved plans yet.', { exact: true })
      .or(latest.getByRole('article').first()).waitFor();
    await scan('PM projections loaded');
    await piList.click();
    await button('New plan').waitFor();
    await scan('PI projections from PM investigator card');
  });
  await visit('Robin projection list', '/projections/DEMO000003', button('New plan'));
  await visit('Ada projection list', '/projections/DEMO000001', button('New plan'), async () => {
    // Exercise an incomplete import without changing the sandbox records.
    await page.route('**/api/projections/by-iam/DEMO000001/seed?*', async route => {
      const response = await route.fetch();
      const seed = await response.json();
      for (const appointment of seed.draft.content.appointments) appointment.monthlySalary = null;
      await route.fulfill({ response, json: seed });
    }, { times: 1 });
    await button('New plan').click();
    await role('textbox', 'Plan name').fill('Salary review');
    await button('Continue').click();
    await page.getByRole('checkbox', { name: /Include all sources for Sky Garden/ }).check();
    const salary = role('textbox', /^Full-time annual salary for Taylor Sample/);
    await salary.waitFor();
    await scan('Plan setup: missing salary');
    await salary.fill('-1');
    await page.getByText(/^Enter a salary of zero or more/).waitFor();
    await scan('Plan setup: invalid salary');
    await button('Cancel setup').click();
    await button('Discard').click();
    await button('New plan').waitFor();
  });
  await journey('Create and inspect a projection for Ada', () => checkProjection(page, {
    checkpoint: scan,
    inspectSaved: async saved => {
      await page.goto('/projections');
      const recentCard = role('article', saved.name);
      await recentCard.getByText('Professor Ada Example', { exact: true }).waitFor();
      await recentCard.getByRole('img', { name: 'Combined projected balance over the forecast period', exact: true }).waitFor();
      await scan('PM projections with latest saved plan');
      await page.goto('/projections/DEMO000001');
      const card = role('article', saved.name);
      await card.getByRole('img', { name: 'Combined projected balance over the forecast period', exact: true }).waitFor();
      await scan('Ada projection list with saved plan');
      await card.getByRole('link', { name: 'Open plan ' + saved.name, exact: true }).click();
      await page.waitForURL(url => url.pathname === '/projections/DEMO000001/' + saved.id);
      await heading(saved.name).waitFor();
      await role('img', /^Monthly remaining balance for Sky Garden/).waitFor();
      await scan('Saved projection overview');
      await button('Edit plan details').click();
      const editor = role('dialog', 'Edit plan details');
      await editor.waitFor();
      const forecastThrough = editor.getByRole('button', { name: /^Forecast through\b/ });
      const firstMonth = await forecastThrough.getAttribute('data-min-month');
      const lastMonth = await forecastThrough.getAttribute('data-max-month');
      const monthLabel = month => new Date(month + '-01T00:00:00Z').toLocaleDateString('en-US', {
        month: 'short', timeZone: 'UTC', year: 'numeric',
      });
      await pickMonth(page, 'Forecast through', firstMonth,
        () => scan('Plan details: forecast month picker'));
      await editor.getByText('Forecast from ' + monthLabel(firstMonth) + ' through ' + monthLabel(firstMonth) + '.', { exact: true }).waitFor();
      await scan('Plan details: snapshot month forecast');
      await pickMonth(page, 'Forecast through', lastMonth);
      await editor.getByText('Forecast from ' + monthLabel(firstMonth) + ' through ' + monthLabel(lastMonth) + '.', { exact: true }).waitFor();
      await scan('Plan details: 36-month forecast');
      await editor.getByRole('button', { name: 'Delete plan' }).click();
      const confirmation = role('dialog', /^Delete /);
      await confirmation.waitFor();
      await scan('Delete plan confirmation');
      await confirmation.getByRole('button', { name: 'Cancel' }).click();
      await editor.getByRole('button', { name: 'Cancel' }).click();
      const nav = role('navigation', 'Plan sections');
      for (const [name, ready] of [
        ['Funding', button('Add funding source')],
        ['Staffing', role('group', 'Choose appointment')],
        ['Other direct costs', button('Change history window')],
        ['Plan changes', heading('No changes from captured inputs')],
      ]) {
        await nav.getByRole('button', { name, exact: true }).click();
        await ready.waitFor();
        await scan('Saved projection: ' + name);
        const dialogs = {
          Funding: [['Add funding source', 'Add funding sources'], ['Add planned source', 'Add planned funding']],
          Staffing: [['Edit appointment for Taylor Sample', 'Edit appointment for Taylor Sample']],
          'Other direct costs': [['Change history window', 'Change spending history'], [/Edit expense /, /^Edit expense:/]],
        };
        for (const [trigger, title] of dialogs[name] || []) {
          await button(trigger).first().click();
          const dialog = role('dialog', title);
          await dialog.waitFor();
          if (title === 'Add funding sources') {
            await dialog.getByRole('checkbox', { name: /Include all sources for Rainbow Soil/ }).waitFor();
            await dialog.getByLabel(/^1 person tied to Rainbow Soil/).waitFor();
          }
          if (name === 'Other direct costs' && trigger instanceof RegExp) {
            await dialog.getByLabel('Monthly amount', { exact: true }).waitFor();
            await dialog.getByLabel('Category', { exact: true }).waitFor();
          }
          await scan('Projection editor: ' + await dialog.getByRole('heading').first().innerText());
          if (title === 'Add planned funding' || name === 'Staffing') {
            await inspectDatePicker(page, 'Start date', scan, 'Projection editor: ' + name + ' start date picker');
            await inspectDatePicker(page, 'End date', scan, 'Projection editor: ' + name + ' end date picker');
          }
          if (name === 'Other direct costs' && trigger instanceof RegExp) {
            await dialog.getByRole('button', { name: 'Turn off estimate', exact: true }).click();
            await dialog.getByText('This estimate will stay off when the history window changes.', { exact: true }).waitFor();
            await scan('Projected expense editor: estimate turned off');
            await dialog.getByRole('button', { name: 'Use historical average', exact: true }).click();
            await dialog.getByText(/^Applying will restore the selected historical average/).waitFor();
            await scan('Projected expense editor: historical average selected');
          }
          await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
        }
        if (name === 'Funding') {
          const skySource = page.getByRole('region', { name: /Sky Garden.* funding sources$/ });
          await skySource.getByText('SP0DEMO101', { exact: true }).waitFor();
          const editSource = skySource.getByRole('button', { name: /^Edit details for / });
          const sourceLabel = (await editSource.getAttribute('aria-label')).replace(/^Edit details for /, '');
          await editSource.click();
          const dialog = role('dialog', 'Edit ' + sourceLabel);
          const budgets = dialog.getByRole('table', { name: 'Category budgets', exact: true });
          await budgets.waitFor();
          await scan('Projection category budget editor');
          const amount = budgets.getByRole('textbox').first();
          const initial = Number(await amount.inputValue());
          await amount.fill((initial - 1000).toFixed(2));
          await budgets.getByText('Decrease from original budget: ($1,000)', { exact: true }).first().waitFor();
          await scan('Projection category budget: decreased amount and net change');
          await dialog.getByRole('button', { name: 'Reset budget changes', exact: true }).click();
          await budgets.getByText('Decrease from original budget: ($1,000)', { exact: true }).first().waitFor({ state: 'hidden' });
          await scan('Projection category budget: reset');
          await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
        }
        if (name === 'Staffing') {
          const appointments = role('group', 'Choose appointment');
          await appointments.getByRole('button', { name: /Taylor Sample/ }).click();
          await role('region', 'Taylor Sample monthly funding').waitFor();
          await role('region', 'Taylor Sample funding source balances').waitFor();
          await role('region', 'Funding source graphs').getByRole('img').first().waitFor();
          await scan('Staffing: selected appointment, alerts and source graphs');
          const sourceTable = role('table', 'Funding sources');
          await sourceTable.getByRole('columnheader', { name: 'Project balance trend' }).waitFor();
          await sourceTable.getByRole('columnheader', { name: 'Project total' }).waitFor();
          await sourceTable.getByRole('columnheader', { name: 'Personnel total' }).waitFor();
          await scan('Staffing: funding source totals and sparklines');
          const sourcesViewport = page.viewportSize();
          await page.setViewportSize({ width: 390, height: 844 });
          await sourceTable.getByRole('cell').getByText('Personnel total', { exact: true }).first().waitFor();
          await scan('Staffing: funding sources on mobile');
          await page.setViewportSize(sourcesViewport);
          const distributionWarning = role('region', 'Taylor Sample monthly funding').getByRole('button', { name: /^Funding warning for / }).first();
          if (await distributionWarning.count()) {
            await distributionWarning.hover();
            await role('tooltip').waitFor();
            await scan('Staffing: distribution warning hover details');
            await page.keyboard.press('Escape');
            await role('tooltip').waitFor({ state: 'hidden' });
            await distributionWarning.focus();
            await role('tooltip').waitFor();
            await scan('Staffing: distribution warning keyboard details');
            await page.keyboard.press('Escape');
            await role('tooltip').waitFor({ state: 'hidden' });
          }
          await sourceTable.getByRole('rowheader').first().getByRole('button').hover();
          await role('tooltip').waitFor();
          await scan('Staffing: full funding source name');
          await page.keyboard.press('Escape');
          await role('tooltip').waitFor({ state: 'hidden' });
          const fundingTimeline = role('region', 'Taylor Sample funding timeline');
          await fundingTimeline.evaluate(element => { element.scrollLeft = element.scrollWidth; });
          await scan('Staffing: horizontally scrolled funding timeline and balances');
          await fundingTimeline.evaluate(element => { element.scrollLeft = 0; });
          // The Sky Garden plan includes only Taylor. An unsaved hire provides a fully open period.
          await role('complementary', 'Appointments').getByRole('button', { name: 'Add appointment', exact: true }).click();
          const addFromSidebar = role('dialog', 'Add appointment');
          await addFromSidebar.getByLabel('Appointment name', { exact: true }).waitFor();
          await scan('Staffing: add appointment from sidebar');
          await addFromSidebar.getByLabel('Appointment name', { exact: true }).fill('Planned hire');
          await addFromSidebar.getByLabel('Full-time annual salary', { exact: true }).fill('60000');
          await addFromSidebar.getByRole('button', { name: 'Apply', exact: true }).click();
          const openTime = role('region', 'Planned hire monthly funding').getByRole('button', { name: /^100% Open time, edit funding/ });
          await openTime.waitFor();
          await scan('Staffing: unallocated appointment');
          await appointments.getByRole('button', { name: 'All appointments', exact: true }).click();
          const allAppointments = role('region', 'All appointment funding');
          await allAppointments.getByRole('region', { name: 'Taylor Sample monthly funding', exact: true }).waitFor();
          await allAppointments.getByRole('region', { name: 'Planned hire monthly funding', exact: true }).waitFor();
          await scan('Staffing: all appointment distributions');
          await allAppointments.getByRole('button', { name: 'Funding distribution for Taylor Sample', exact: true }).click();
          await allAppointments.getByRole('region', { name: 'Taylor Sample monthly funding', exact: true }).waitFor({ state: 'hidden' });
          await scan('Staffing: independently collapsed appointment distribution');
          await allAppointments.getByRole('button', { name: 'Expand all', exact: true }).click();
          await allAppointments.getByRole('button', { name: 'Collapse all', exact: true }).click();
          await allAppointments.getByRole('region', { name: 'Planned hire monthly funding', exact: true }).waitFor({ state: 'hidden' });
          await scan('Staffing: all distributions collapsed');
          await allAppointments.getByRole('button', { name: 'Expand all', exact: true }).click();
          await openTime.click();
          const allDistribution = role('dialog', 'Planned hire funding');
          await allDistribution.getByRole('button', { name: 'Specific dates', exact: true, pressed: true }).waitFor();
          await allDistribution.getByRole('button', { name: 'Add allocation', exact: true }).waitFor();
          await scan('Staffing: open time from all appointments');
          await allDistribution.getByRole('button', { name: 'Cancel', exact: true }).click();
          await appointments.getByRole('button', { name: /Taylor Sample/ }).click();
          await role('region', 'Funding source graphs').getByRole('img').first().waitFor();
          const selectedAppointmentAlerts = role('region', 'Taylor Sample alerts');
          if (await selectedAppointmentAlerts.count()) {
            const nextAppointmentWarning = selectedAppointmentAlerts.getByRole('button', { name: 'Next warning', exact: true });
            const localMore = selectedAppointmentAlerts.getByRole('button', { name: /^More about / }).first();
            const moreLabel = await localMore.getAttribute('aria-label');
            const detailsId = await localMore.getAttribute('aria-controls');
            await localMore.click();
            await page.locator('[id="' + detailsId + '"]').waitFor();
            await scan('Staffing: expanded appointment alert');
            if (await nextAppointmentWarning.count()) {
              const firstWarningTitle = await selectedAppointmentAlerts.getByRole('heading').textContent();
              await nextAppointmentWarning.click();
              await selectedAppointmentAlerts.getByRole('heading', { name: firstWarningTitle, exact: true }).waitFor({ state: 'hidden' });
              await page.locator('[id="' + detailsId + '"]').waitFor();
              await scan('Staffing: next expanded appointment warning');
            }
            await selectedAppointmentAlerts.getByRole('button', { name: moreLabel.replace('More about ', 'Close '), exact: true }).click();
            await selectedAppointmentAlerts.getByRole('button', { name: moreLabel, exact: true }).waitFor();
            await scan('Staffing: collapsed appointment alert');
          }
          const optionFundingMore = button('More about plan-wide funding alert');
          const optionStaffingMore = button('More about plan-wide staffing alert');
          if (await optionFundingMore.count()) {
            await optionFundingMore.click();
            await button('Close plan-wide funding alert').waitFor();
            await scan('Plan-wide funding alert: expanded details');
          }
          if (await optionStaffingMore.count()) {
            await optionStaffingMore.click();
            await role('region', 'Plan-wide staffing alert').getByRole('button', { name: 'Review staffing', exact: true }).waitFor();
            await scan('Plan-wide staffing alert: independently expanded details');
          }
          const optionFundingClose = button('Close plan-wide funding alert');
          if (await optionFundingClose.count()) {
            await optionFundingClose.click();
            await optionFundingMore.waitFor();
            await scan('Plan-wide funding alert: closed independently');
          }
          const optionStaffingClose = button('Close plan-wide staffing alert');
          if (await optionStaffingClose.count()) {
            await optionStaffingClose.click();
            await optionStaffingMore.waitFor();
            await scan('Plan-wide staffing alert: closed');
          }
          await page.getByLabel('Search appointments', { exact: true }).fill('Planned');
          await appointments.getByRole('button', { name: /Planned hire/ }).waitFor();
          await scan('Staffing: searched appointments');
          await button('Clear appointment search').click();
          await button('Collapse appointment list').click();
          await button('Expand appointment list').waitFor();
          await scan('Staffing: collapsed appointment sidebar');
          await page.setViewportSize({ width: 390, height: 844 });
          await page.getByLabel('Search appointments', { exact: true }).waitFor();
          await scan('Staffing: search after narrowing a collapsed sidebar');
          await page.setViewportSize(sourcesViewport);
          await button('Expand appointment list').click();
          await page.getByLabel('Search appointments', { exact: true }).waitFor();
          const fundingBar = role('region', 'Taylor Sample monthly funding').getByRole('button', { name: /Sky Garden.*edit funding/ }).first();
          await fundingBar.hover();
          await page.getByText('Select any bar to edit distributions for this date range', { exact: true }).waitFor();
          await scan('Staffing: highlighted funding date range');
          await fundingBar.click();
          const optionDistribution = role('dialog', 'Taylor Sample funding');
          await optionDistribution.getByLabel('Funding source 1', { exact: true }).waitFor();
          await optionDistribution.getByRole('img', { name: /^Allocation preview: / }).waitFor();
          await optionDistribution.getByRole('button', { name: 'Specific dates', exact: true, pressed: true }).waitFor();
          await scan('Staffing: selected funding period from a colored bar');
          await optionDistribution.getByRole('button', { name: 'Entire appointment', exact: true }).click();
          await optionDistribution.getByRole('button', { name: 'Replace entire appointment', exact: true }).waitFor();
          await scan('Staffing: entire appointment distribution modal');
          await optionDistribution.getByRole('button', { name: 'Specific dates', exact: true }).click();
          await optionDistribution.getByRole('button', { name: /^Start date\b/, disabled: false }).waitFor();
          await scan('Staffing: specific dates distribution modal');
          await inspectDatePicker(page, 'Start date', scan, 'Staffing: distribution start date picker');
          await inspectDatePicker(page, 'End date', scan, 'Staffing: distribution end date picker');
          await optionDistribution.getByLabel('Appointment share 1 (%)', { exact: true }).fill('125');
          await optionDistribution.getByRole('alert').waitFor();
          await scan('Staffing: invalid distribution modal');
          await optionDistribution.getByLabel('Appointment share 1 (%)', { exact: true }).fill('50');
          const distributionViewport = page.viewportSize();
          await page.setViewportSize({ width: 390, height: 844 });
          await optionDistribution.getByRole('button', { name: 'Cancel', exact: true }).waitFor();
          await scan('Staffing: narrow distribution modal');
          await page.setViewportSize(distributionViewport);
          await optionDistribution.getByRole('button', { name: 'Cancel', exact: true }).click();
          await optionDistribution.waitFor({ state: 'hidden' });
          await appointments.getByRole('button', { name: /Planned hire/ }).click();
          await role('region', 'Planned hire monthly funding').waitFor();
          await scan('Staffing: another appointment');
          await openTime.press('Enter');
          const openDistribution = role('dialog', 'Planned hire funding');
          await openDistribution.getByRole('button', { name: 'Add allocation', exact: true }).click();
          await openDistribution.getByLabel('Funding source 1', { exact: true }).waitFor();
          await scan('Staffing: add funding to open time by keyboard');
          // Leave the same share open across a change in who pays for the planned hire.
          const share = openDistribution.getByLabel('Appointment share 1 (%)', { exact: true });
          const source = openDistribution.getByLabel('Funding source 1', { exact: true });
          await openDistribution.getByLabel('Months to replace').getByRole('button').first().click();
          await source.selectOption('outside');
          await share.fill('50');
          await openDistribution.getByRole('img', { name: 'Allocation preview: 50% Outside this plan, 50% Open time', exact: true }).waitFor();
          const unallocated = openDistribution.getByText('50% of the appointment remains unallocated.', { exact: true });
          await unallocated.waitFor();
          await scan('Staffing: live allocation preview with outside funding and open time');
          await openDistribution.getByRole('button', { name: 'Add allocation', exact: true }).click();
          await openDistribution.getByLabel('Funding source 2', { exact: true }).selectOption(await source.getByRole('option', { name: /Sky Garden/ }).getAttribute('value'));
          await openDistribution.getByLabel('Appointment share 2 (%)', { exact: true }).fill('75');
          await openDistribution.getByText('Funding exceeds the appointment by 25%.', { exact: true }).waitFor();
          await scan('Staffing: distribution above 100%');
          await openDistribution.getByRole('button', { name: 'Remove allocation 2', exact: true }).click();
          await unallocated.waitFor();
          await openDistribution.getByRole('button', { name: /^Replace / }).click();
          await openDistribution.waitFor({ state: 'hidden' });
          await openTime.click();
          await openDistribution.getByRole('button', { name: 'Add allocation', exact: true }).click();
          await source.selectOption(await source.getByRole('option', { name: /Sky Garden/ }).getAttribute('value'));
          await share.fill('50');
          await openDistribution.getByRole('button', { name: /^Replace / }).click();
          await openDistribution.waitFor({ state: 'hidden' });
          const partialGaps = role('region', 'Planned hire monthly funding').getByRole('button', { name: /^50% Open time, edit funding/ });
          await partialGaps.nth(1).waitFor();
          await scan('Staffing: separate partial gaps across different funding sources');
          await partialGaps.first().click();
          await openDistribution.getByLabel('Funding source 1', { exact: true }).waitFor();
          await openDistribution.getByRole('button', { name: 'Specific dates', exact: true, pressed: true }).waitFor();
          await scan('Staffing: edit a partially outside-funded period');
          await openDistribution.getByRole('button', { name: 'Cancel', exact: true }).click();
          await partialGaps.nth(1).click();
          await source.selectOption('outside');
          await openDistribution.getByRole('button', { name: /^Replace / }).click();
          await openDistribution.waitFor({ state: 'hidden' });
          await partialGaps.waitFor();
          await scan('Staffing: merged matching outside and open shares');

          await page.reload();
          await role('group', 'Choose appointment').waitFor();
        }
        if (name === 'Other direct costs') {
          await button('Add new expense').first().click();
          const expense = role('dialog', 'Add expense');
          const startMonth = expense.getByRole('button', { name: /^Start month\b/ });
          await startMonth.waitFor();
          await pickMonth(page, 'Start month', await startMonth.getAttribute('value'),
            () => scan('Added expense: start month picker'));
          await expense.getByRole('combobox', { name: 'End condition', exact: true }).selectOption('fixed');
          const endMonth = expense.getByRole('button', { name: /^End month\b/ });
          await endMonth.waitFor();
          await pickMonth(page, 'End month', await endMonth.getAttribute('value'),
            () => scan('Added expense: end month picker'));
          await expense.getByRole('combobox', { name: 'Frequency', exact: true }).selectOption('OneTime');
          const expenseMonth = expense.getByRole('button', { name: /^Expense month\b/ });
          await pickMonth(page, 'Expense month', await expenseMonth.getAttribute('value'),
            () => scan('Added expense: one-time expense month picker'));
          await expense.getByRole('button', { name: 'Cancel', exact: true }).click();
          await page.getByRole('rowgroup', { name: 'Projected expenses', exact: true })
            .getByRole('button', { name: /^View funding source / }).first().click();
          await role('region', 'Category and month worksheet').waitFor();
          await role('img', /^Monthly remaining balance for Sky Garden/).waitFor();
          await scan('Funding source overview from expense source link');
        }
      }
    },
  }));

  await visit('Help', '/help', link(/^Feedback\b/));
  await visit('About Walter', '/about', link('Documentation'));
  await visit('Own project list (empty)', '/projects/DEMO000002', page.getByText(/don't have any projects/));
  await visit('Own personnel (empty)', '/personnel', page.getByText(/don't have any personnel/));
  await visit('Report index (no report roles)', '/reports', page.getByText(/don't have access to any reports/));
  await visit('Profile', '/me', page.getByText('Hello Pat Demo!'));
  await visit('Local login chooser', '/login', button(/Pat Demo/), async () => {
    await link('Continue').waitFor();
    await scan('Local login chooser with current identity');
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: 320, height: 800 });
    await scan('Local login chooser at 320 CSS pixels');
    if (viewport) await page.setViewportSize(viewport);
  });
  await journey('Narrow screen navigation', async () => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(sky);
    await button(/Taylor Sample/).waitFor();
    await scan('Project at 320 CSS pixels');
    await button('Toggle menu').click();
    await link('Principal Investigators').waitFor();
    await scan('Mobile navigation open');
    await button('Toggle menu').click();
    await button('Project List').click();
    await role('dialog', 'Project List').getByRole('link', { name: /Rainbow Soil/ }).waitFor();
    await scan('Mobile project drawer');
  });
}
