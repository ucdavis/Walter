import { checkProjection } from './journeys.mjs';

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
  await visit('Ada projection list', '/projections/DEMO000001', button('New plan'));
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
      await scan('Plan details dialog');
      await editor.getByRole('button', { name: 'Delete plan' }).click();
      const confirmation = role('dialog', /^Delete /);
      await confirmation.waitFor();
      await scan('Delete plan confirmation');
      await confirmation.getByRole('button', { name: 'Cancel' }).click();
      await editor.getByRole('button', { name: 'Cancel' }).click();
      const nav = role('navigation', 'Plan sections');
      for (const [name, ready] of [
        ['Funding', button('Add funding source')],
        ['Staffing', button(/Edit allocations/).first()],
        ['Expenses', button('Change history window')],
        ['Plan changes', heading('No changes from captured inputs')],
      ]) {
        await nav.getByRole('button', { name, exact: true }).click();
        await ready.waitFor();
        await scan('Saved projection: ' + name);
        const dialogs = {
          Funding: [['Add funding source', 'Add funding sources'], ['Add planned source', 'Add planned funding']],
          Staffing: [[/Edit allocations/, 'Taylor Sample funding']],
          Expenses: [['Change history window', 'Change spending history'], [/Edit expense /, /^Edit expense:/]],
        };
        for (const [trigger, title] of dialogs[name] || []) {
          await button(trigger).first().click();
          const dialog = role('dialog', title);
          await dialog.waitFor();
          if (title === 'Add funding sources') {
            await dialog.getByRole('checkbox', { name: /Include all sources for Rainbow Soil/ }).waitFor();
            await dialog.getByLabel(/^1 person tied to Rainbow Soil/).waitFor();
          }
          if (name === 'Expenses' && trigger instanceof RegExp) {
            await dialog.getByLabel('Monthly amount', { exact: true }).waitFor();
            await dialog.getByLabel('Category', { exact: true }).waitFor();
          }
          await scan('Projection editor: ' + await dialog.getByRole('heading').first().innerText());
          if (name === 'Expenses' && trigger instanceof RegExp) {
            await dialog.getByRole('button', { name: 'Turn off estimate', exact: true }).click();
            await dialog.getByText('This estimate will stay off when the history window changes.', { exact: true }).waitFor();
            await scan('Projected expense editor: estimate turned off');
            await dialog.getByRole('button', { name: 'Use historical average', exact: true }).click();
            await dialog.getByText(/^Applying will restore the selected historical average/).waitFor();
            await scan('Projected expense editor: historical average selected');
          }
          await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
        }
        if (name === 'Staffing') {
          const editDistribution = button('Edit distribution for Taylor Sample');
          await editDistribution.click();
          const dialog = role('dialog', 'Taylor Sample funding');
          await dialog.getByRole('button', { name: 'Entire appointment', exact: true, pressed: true }).waitFor();
          await dialog.getByRole('button', { name: 'Replace entire appointment', exact: true }).waitFor();
          await scan('Projection distribution editor: entire appointment');
          await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();

          await button('Option 1').click();
          const appointments = role('group', 'Choose appointment');
          await appointments.getByRole('button', { name: /Taylor Sample/ }).click();
          await role('region', 'Taylor Sample monthly funding').waitFor();
          await role('region', 'Taylor Sample funding source balances').waitFor();
          await role('region', 'Funding source graphs').getByRole('img').first().waitFor();
          await scan('Staffing Option 1: selected appointment, alerts and source graphs');
          const distributionWarning = role('region', 'Taylor Sample monthly funding').getByRole('button', { name: /^Funding warning for / }).first();
          if (await distributionWarning.count()) {
            await distributionWarning.hover();
            await role('tooltip').waitFor();
            await scan('Staffing Option 1: distribution warning hover details');
            await page.keyboard.press('Escape');
            await role('tooltip').waitFor({ state: 'hidden' });
            await distributionWarning.focus();
            await role('tooltip').waitFor();
            await scan('Staffing Option 1: distribution warning keyboard details');
            await page.keyboard.press('Escape');
            await role('tooltip').waitFor({ state: 'hidden' });
          }
          await role('region', 'Funding source graphs').getByRole('button').first().hover();
          await role('tooltip').waitFor();
          await scan('Staffing Option 1: full funding source name');
          await page.keyboard.press('Escape');
          await role('tooltip').waitFor({ state: 'hidden' });
          const fundingTimeline = role('region', 'Taylor Sample funding timeline and balances');
          await fundingTimeline.evaluate(element => { element.scrollLeft = element.scrollWidth; });
          await scan('Staffing Option 1: horizontally scrolled funding timeline and balances');
          await fundingTimeline.evaluate(element => { element.scrollLeft = 0; });
          await appointments.getByRole('button', { name: 'All appointments', exact: true }).click();
          const allAppointments = role('region', 'All appointment funding');
          await allAppointments.getByRole('region', { name: 'Taylor Sample monthly funding', exact: true }).waitFor();
          await allAppointments.getByRole('region', { name: 'Morgan Makebelieve monthly funding', exact: true }).waitFor();
          await scan('Staffing Option 1: all appointment distributions');
          await allAppointments.getByRole('button', { name: 'Funding distribution for Taylor Sample', exact: true }).click();
          await allAppointments.getByRole('region', { name: 'Taylor Sample monthly funding', exact: true }).waitFor({ state: 'hidden' });
          await scan('Staffing Option 1: independently collapsed appointment distribution');
          await allAppointments.getByRole('button', { name: 'Expand all', exact: true }).click();
          await allAppointments.getByRole('button', { name: 'Collapse all', exact: true }).click();
          await allAppointments.getByRole('region', { name: 'Morgan Makebelieve monthly funding', exact: true }).waitFor({ state: 'hidden' });
          await scan('Staffing Option 1: all distributions collapsed');
          await allAppointments.getByRole('button', { name: 'Expand all', exact: true }).click();
          await allAppointments.getByRole('button', { name: 'Edit distribution for Morgan Makebelieve', exact: true }).click();
          const allDistribution = role('region', 'Edit distribution for Morgan Makebelieve');
          await allDistribution.getByRole('button', { name: 'Save distribution', exact: true }).waitFor();
          await scan('Staffing Option 1: inline distribution from all appointments');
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
            await scan('Staffing Option 1: expanded appointment alert');
            if (await nextAppointmentWarning.count()) {
              const firstWarningTitle = await selectedAppointmentAlerts.getByRole('heading').textContent();
              await nextAppointmentWarning.click();
              await selectedAppointmentAlerts.getByRole('heading', { name: firstWarningTitle, exact: true }).waitFor({ state: 'hidden' });
              await page.locator('[id="' + detailsId + '"]').waitFor();
              await scan('Staffing Option 1: next expanded appointment warning');
            }
            await selectedAppointmentAlerts.getByRole('button', { name: moreLabel.replace('More about ', 'Close '), exact: true }).click();
            await selectedAppointmentAlerts.getByRole('button', { name: moreLabel, exact: true }).waitFor();
            await scan('Staffing Option 1: collapsed appointment alert');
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
          await page.getByLabel('Search appointments', { exact: true }).fill('Morgan');
          await appointments.getByRole('button', { name: /Morgan Makebelieve/ }).waitFor();
          await scan('Staffing Option 1: searched appointments');
          await button('Clear appointment search').click();
          await button('Collapse appointment list').click();
          await button('Expand appointment list').waitFor();
          await scan('Staffing Option 1: collapsed appointment sidebar');
          await button('Expand appointment list').click();
          await page.getByLabel('Search appointments', { exact: true }).waitFor();
          await role('complementary', 'Appointments').getByRole('button', { name: 'Add appointment', exact: true }).click();
          const addFromSidebar = role('dialog', 'Add appointment');
          await addFromSidebar.getByLabel('Appointment name', { exact: true }).waitFor();
          await scan('Staffing Option 1: add appointment from sidebar');
          await addFromSidebar.getByRole('button', { name: 'Cancel', exact: true }).click();
          await button('Edit distribution for Taylor Sample').click();
          const optionDistribution = role('region', 'Edit distribution for Taylor Sample');
          await optionDistribution.getByLabel('Funding source 1', { exact: true }).waitFor();
          await optionDistribution.getByRole('button', { name: 'Save distribution', exact: true }).waitFor();
          await role('region', 'Taylor Sample monthly funding').waitFor({ state: 'hidden' });
          await role('region', 'Taylor Sample funding source balances').waitFor();
          await scan('Staffing Option 1: inline distribution with source graphs and alerts');
          const inheritedEnd = optionDistribution.getByRole('checkbox', { name: 'Use appointment end for allocation 1', exact: true });
          await inheritedEnd.check();
          await optionDistribution.getByRole('group', { name: 'Allocation 1', exact: true }).getByRole('button', { name: /^End date/ }).waitFor();
          await scan('Staffing Option 1: disabled appointment end date');
          const appointmentStart = optionDistribution.getByRole('checkbox', { name: 'Use appointment start for allocation 1', exact: true });
          if (await appointmentStart.isChecked()) await appointmentStart.uncheck();
          await optionDistribution.getByRole('group', { name: 'Allocation 1', exact: true }).getByRole('button', { name: /^Start date/ }).click();
          await role('spinbutton', 'Calendar year').waitFor();
          await scan('Staffing Option 1: inline distribution date picker');
          await page.keyboard.press('Escape');
          await role('spinbutton', 'Calendar year').waitFor({ state: 'hidden' });
          await optionDistribution.getByLabel('Appointment share 1 (%)', { exact: true }).fill('125');
          await optionDistribution.getByRole('alert').waitFor();
          await scan('Staffing Option 1: invalid inline distribution');
          await button('View distribution for Taylor Sample').click();
          await role('region', 'Taylor Sample monthly funding').waitFor();
          await optionDistribution.waitFor({ state: 'hidden' });
          await scan('Staffing Option 1: view distribution with pending edits');
          await button('Edit distribution for Taylor Sample').click();
          await optionDistribution.getByLabel('Appointment share 1 (%)', { exact: true }).waitFor();
          await optionDistribution.getByRole('alert').waitFor();
          await optionDistribution.getByLabel('Appointment share 1 (%)', { exact: true }).fill('50');
          await optionDistribution.getByRole('button', { name: 'Save distribution', exact: true }).waitFor();
          const distributionViewport = page.viewportSize();
          await page.setViewportSize({ width: 390, height: 844 });
          await scan('Staffing Option 1: narrow inline distribution');
          await page.setViewportSize(distributionViewport);
          await optionDistribution.getByRole('button', { name: 'Cancel', exact: true }).click();
          await optionDistribution.waitFor({ state: 'hidden' });
          await appointments.getByRole('button', { name: /Morgan Makebelieve/ }).click();
          await role('region', 'Morgan Makebelieve monthly funding').waitFor();
          await scan('Staffing Option 1: another appointment');
          await button('Edit distribution for Morgan Makebelieve').click();
          const morganDistribution = role('region', 'Edit distribution for Morgan Makebelieve');
          await morganDistribution.getByRole('button', { name: 'Save distribution', exact: true }).waitFor();
          await scan('Staffing Option 1: another appointment inline distribution');
          await morganDistribution.getByRole('button', { name: 'Cancel', exact: true }).click();

          await button('A · Guided').click();
          const change = button(/^Change funding for Taylor Sample/).first();
          await change.waitFor();
          await scan('Staffing A: guided periods');
          const guidedPlanAlertMore = button('More about plan-wide funding alert');
          if (await guidedPlanAlertMore.count()) {
            await guidedPlanAlertMore.click();
            await button('Close plan-wide funding alert').waitFor();
            await scan('Staffing A: expanded plan funding alert');
            await button('Close plan-wide funding alert').click();
          }
          const explanation = page.locator('summary').filter({ hasText: 'What does this mean?' }).first();
          if (await explanation.count()) {
            await explanation.click();
            await page.getByText(/Even a 100% split/).first().waitFor();
            await scan('Staffing A: explained budget warning');
            await explanation.click();
          }
          await change.click();
          const guide = role('dialog', 'Change funding · Taylor Sample');
          await guide.getByLabel('Start date').waitFor();
          await scan('Staffing A: choose dates');
          await button('Choose funding').click();
          await guide.getByLabel('Funding source 1').waitFor();
          await scan('Staffing A: choose shares');
          await guide.getByLabel('Share 1 (%)').fill('125');
          await guide.getByRole('alert').waitFor();
          await scan('Staffing A: invalid share');
          await guide.getByLabel('Share 1 (%)').fill('70');
          await button('Review changes').click();
          await heading('Check the new split').waitFor();
          await scan('Staffing A: review split');
          await guide.getByRole('button', { name: 'Cancel' }).click();

          await button('B · Calendar').click();
          const move = button(/^Move funding for Taylor Sample/).first();
          await move.waitFor();
          await scan('Staffing B: funding calendar');
          await move.hover();
          await page.getByRole('tooltip').filter({ hasText: 'Select these dates' }).waitFor();
          await scan('Staffing B: dates and shares tooltip');
          await move.click();
          const transfer = role('dialog', 'Move funding · Taylor Sample');
          await transfer.getByRole('combobox', { name: 'Move to', exact: true }).selectOption('outside');
          await transfer.getByText(/^After the move/).waitFor();
          await scan('Staffing B: preview transfer');
          await transfer.getByRole('button', { name: 'Cancel' }).click();

          await button('C · Worksheet').click();
          const sheet = button('Edit worksheet for Taylor Sample');
          await sheet.waitFor();
          await scan('Staffing C: appointment worksheet');
          await sheet.click();
          const grid = role('dialog', 'Edit worksheet · Taylor Sample');
          await grid.getByLabel(/^Outside this plan · /).first().fill('25');
          await grid.getByText(/^1 period changed/).waitFor();
          await scan('Staffing C: edit worksheet');
          await grid.getByRole('button', { name: 'Cancel' }).click();

          await button('D · Paint').click();
          await heading('Paint the funding timeline').waitFor();
          await scan('Staffing D: paint timeline');
          await button('Outside this plan').click();
          await button('100%').click();
          await button(/^Select .* for Taylor Sample/).first().click();
          await button('Apply to draft').waitFor();
          await scan('Staffing D: preview outside funding');
          await page.getByRole('article', { name: 'Taylor Sample schedule' })
            .locator('button[aria-expanded="false"]').first().click();
          await page.getByLabel('End date', { exact: true }).waitFor();
          await scan('Staffing D: exact dates');
          await button('Apply to draft').click();
          await page.getByRole('button', { name: 'Undo', exact: true, disabled: false }).waitFor();
          await scan('Staffing D: applied change');
          await button('Undo').click();

          await button('E · Compare').click();
          await heading('Compare funding options').waitFor();
          await button('Adjust dates').waitFor();
          await scan('Staffing E: compare source balances');
          await button('Adjust dates').click();
          await page.getByLabel('Start date', { exact: true }).waitFor();
          await button(/^Half \(/).click();
          await scan('Staffing E: split share and adjust dates');
          await button(/Outside this plan.*Assign/).click();
          await page.getByRole('button', { name: 'Undo', exact: true, disabled: false }).waitFor();
          await scan('Staffing E: updated funding');
          await button('Undo').click();

          // Stage a 125% split on this journey's disposable plan, then discard it.
          await button('C · Worksheet').click();
          await sheet.click();
          await grid.getByRole('table').getByRole('textbox').first().fill('75');
          await grid.getByLabel(/^Outside this plan · /).first().fill('50');
          await grid.getByRole('button', { name: 'Apply to draft' }).click();
          await button('E · Compare').click();
          await heading('Which share should be smaller?').waitFor();
          await scan('Staffing E: compare overlap reductions');
          await button('Move time instead').click();
          await button('Resolve overlap').waitFor();
          await scan('Staffing E: transfer with overlap');

          await button('F · Blocks').click();
          const block = button(/^Taylor Sample,/).first();
          await block.waitFor();
          await scan('Staffing F: team timeline with source balances');
          await block.hover();
          await page.getByRole('tooltip').filter({ hasText: 'Select this block' }).waitFor();
          await scan('Staffing F: block explanation');
          await block.click();
          const mixer = role('region', 'Split funding for Taylor Sample');
          await mixer.getByRole('slider').first().waitFor();
          await scan('Staffing F: split an appointment');
          await mixer.getByRole('button', { name: /Edit dates/ }).click();
          await mixer.getByLabel('Start date').waitFor();
          await mixer.getByRole('slider').first().press('ArrowRight');
          await mixer.getByText('Preview', { exact: true }).waitFor();
          await scan('Staffing F: dated share preview');
          await button('Apply to draft').click();
          await button('Undo').waitFor();
          await scan('Staffing F: changed blocks');
          await button('Undo').click();
          await button(/^Highlight /).first().click();
          await page.getByRole('button', { name: /^Highlight /, pressed: true }).waitFor();
          await scan('Staffing F: highlighted funding source');

          await button('G · Board').click();
          const outsideCard = button(/^Taylor Sample 50% Through .*Outside this plan/);
          await outsideCard.waitFor();
          await scan('Staffing G: shares by payer');
          await outsideCard.click();
          await button('Half (25%)').click();
          const sendHalf = button(/^Move 25% here/).first();
          await sendHalf.waitFor();
          await scan('Staffing G: partial move');
          await page.getByLabel('Share to move (%)').fill('80');
          await role('group', 'Move a share').getByRole('alert').waitFor();
          await scan('Staffing G: invalid amount');
          await button('Half (25%)').click();
          await sendHalf.click();
          await button('Undo').waitFor();
          await scan('Staffing G: moved share');
          await button('Undo').click();

          await button('H · What if').click();
          await role('region', 'Team funding scenario').waitFor();
          const include = role('checkbox', 'Include Taylor Sample');
          await include.waitFor();
          await scan('Staffing H: team scenario');
          await button('Current draft').click();
          await page.getByText(/Showing the current draft/).waitFor();
          await scan('Staffing H: current draft');
          await button('What if').click();
          await include.uncheck();
          await page.getByText(/No shares selected/).waitFor();
          await scan('Staffing H: excluded appointment');
          await include.check();
          await button('Swap funding sources').click();
          await role('region', 'Team funding scenario').locator('button[aria-expanded="false"]').first().click();
          await page.getByLabel('Start date', { exact: true }).waitFor();
          await scan('Staffing H: dated transfer');
          await button('Apply to 1 appointment').click();
          await button('Undo').waitFor();
          await scan('Staffing H: scenario applied to draft');
          await button('Undo').click();

          const ask = role('textbox', 'Ask Walter');
          const proposed = role('region', 'Proposed funding');
          await button('I · Timeline').click();
          await ask.waitFor();
          await scan('Staffing I: timeline with suggested questions');
          const selected = button(/^Taylor Sample · /).first();
          await selected.hover();
          await page.getByRole('tooltip').filter({ hasText: 'Select to ask about this period' }).waitFor();
          await scan('Staffing I: timeline details');
          await selected.click();
          const reduce = button(/^Remove 25% from/).first();
          await reduce.waitFor();
          await scan('Staffing I: conversation about overlap');
          await reduce.click();
          await proposed.waitFor();
          await scan('Staffing I: proposed correction');
          await button('Compare with draft').click();
          await button('Show proposal').waitFor();
          await scan('Staffing I: original split');
          await button('Show proposal').click();
          await page.locator('summary').filter({ hasText: 'Earlier messages' }).click();
          await page.getByText(/This counts some time twice/).first().waitFor();
          await scan('Staffing I: earlier conversation');
          await button('Apply to draft').click();
          await button('Undo').waitFor();
          await scan('Staffing I: applied correction');
          await button('Undo').click();
          await button('Edit manually').click();
          await heading('People and funding over time').waitFor();
          await scan('Staffing I: manual blocks');
          await button('Back to assistant').click();
          await ask.waitFor();

          await button('J · Worksheet').click();
          await button('Show all dates').waitFor();
          await scan('Staffing J: worksheet with chat');
          await button('Show all dates').click();
          await button('Show one day').waitFor();
          await scan('Staffing J: all dates');
          await ask.fill('Split Taylor 60/40 between Sky Garden and outside');
          await ask.press('Enter');
          await proposed.waitFor();
          await scan('Staffing J: typed split preview');
          await button('Discard').click();
          await button('Edit manually').click();
          await sheet.waitFor();
          await scan('Staffing J: manual worksheet');
          await button('Back to assistant').click();
          await ask.waitFor();

          await button('K · Walkthrough').click();
          await role('navigation', 'Review topics').waitFor();
          const overlap = button(/Time counted twice/);
          await overlap.click();
          await heading('Time counted twice').waitFor();
          await scan('Staffing K: review by issue');
          await role('region', 'Under review').getByRole('button').first().click();
          await reduce.waitFor();
          await scan('Staffing K: selected appointment');
          await reduce.click();
          await proposed.waitFor();
          await scan('Staffing K: proposed fix');
          await button('Discard').click();
          await button('Show the whole team').click();
          await role('region', 'Appointment worksheet').waitFor();
          await scan('Staffing K: whole team');
          await button('Edit manually').click();
          await editDistribution.waitFor();
          await scan('Staffing K: manual distribution editor');

          await button('L · Cards').click();
          await button('Examples').waitFor();
          await scan('Staffing L: quiet timeline');
          await button('Examples').click();
          await button('Who needs funding?').waitFor();
          await scan('Staffing L: suggested prompts');
          await selected.click();
          const conversation = role('region', 'Funding conversation');
          await conversation.getByText(/shares add up to more than 100%/).waitFor();
          await scan('Staffing L: selected period');
          await reduce.click();
          await conversation.getByRole('article').first().waitFor();
          await scan('Staffing L: correction card');
          await button('Show draft on timeline').click();
          await button('Show proposal on timeline').waitFor();
          await scan('Staffing L: compare with current split');
          await button('Show proposal on timeline').click();
          await button('Apply to draft').click();
          await button('Undo').waitFor();
          await scan('Staffing L: correction in draft');
          await button('Undo').click();
          const cardsPlanAlert = role('region', 'Plan-wide staffing alert');
          await cardsPlanAlert.getByRole('button', { name: 'More about plan-wide staffing alert', exact: true }).click();
          await cardsPlanAlert.getByRole('button', { name: 'Review staffing', exact: true }).click();
          const walkthrough = role('region', 'Warning walkthrough');
          await walkthrough.waitFor();
          await scan('Staffing L: walkthrough from funding warnings');
          const nextWarning = button('Next warning');
          if (await nextWarning.count()) {
            await nextWarning.click();
            await walkthrough.getByText(/^Warning 2 of/).waitFor();
            await scan('Staffing L: next warning');
          }
          await button('Leave warning walkthrough').click();
          await button('Examples').waitFor();
          await button('Edit manually').click();
          await heading('People and funding over time').waitFor();
          await scan('Staffing L: manual edit');
          await button('Current').click();
          await editDistribution.waitFor();
          await page.reload();
          await editDistribution.waitFor();
        }
        if (name === 'Expenses') {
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
