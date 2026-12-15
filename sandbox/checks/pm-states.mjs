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
        ['Staffing', button(/Edit allocations/).first()],
        ['Other direct costs', button('Change history window')],
        ['Plan changes', heading('No changes from captured inputs')],
      ]) {
        await nav.getByRole('button', { name, exact: true }).click();
        await ready.waitFor();
        await scan('Saved projection: ' + name);
        const dialogs = {
          Funding: [['Add funding source', 'Add funding sources'], ['Add planned source', 'Add planned funding']],
          Staffing: [[/Edit allocations/, 'Taylor Sample funding']],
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
            if (name === 'Staffing') {
              await dialog.getByRole('table', { name: 'Appointment allocations', exact: true }).waitFor();
              await dialog.getByRole('button', { name: 'Specific dates', exact: true, pressed: true }).waitFor();
              await dialog.getByText(/^Editing /).waitFor();
              await scan('Projection distribution editor: selected monthly card');
            }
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
          await button('Edit details for Sky Garden').click();
          const dialog = role('dialog', 'Edit Sky Garden');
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
          const editDistribution = button('Edit distribution for Taylor Sample');
          await editDistribution.click();
          const dialog = role('dialog', 'Taylor Sample funding');
          await dialog.getByRole('table', { name: 'Appointment allocations', exact: true }).waitFor();
          await dialog.getByRole('button', { name: 'Save changes', exact: true }).waitFor();
          await scan('Projection distribution editor: allocations');
          await dialog.getByRole('button', { name: /^Edit allocation 1 / }).click();
          const allocationForm = dialog.getByRole('form', { name: 'Edit allocation', exact: true });
          await allocationForm.getByLabel('Funding source', { exact: true }).waitFor();
          await allocationForm.getByLabel('Share %', { exact: true }).waitFor();
          await scan('Projection distribution editor: edit allocation');
          await allocationForm.getByRole('button', { name: 'Specific dates', exact: true }).click();
          await inspectDatePicker(page, 'Start date', scan, 'Projection distribution editor: start date picker');
          await inspectDatePicker(page, 'End date', scan, 'Projection distribution editor: end date picker');
          await allocationForm.getByRole('button', { name: 'Entire appointment', exact: true }).click();
          await allocationForm.getByRole('button', { name: 'Entire appointment', exact: true, pressed: true }).waitFor();
          await scan('Projection distribution editor: entire appointment');
          await allocationForm.getByRole('button', { name: 'Through appointment end', exact: true }).click();
          await allocationForm.getByRole('button', { name: 'Through appointment end', exact: true, pressed: true }).waitFor();
          await scan('Projection distribution editor: through appointment end');
          await allocationForm.getByRole('button', { name: 'Cancel allocation', exact: true }).click();
          await dialog.getByRole('button', { name: 'Add allocation', exact: true }).click();
          await dialog.getByRole('form', { name: 'Add allocation', exact: true }).getByLabel('Funding source', { exact: true }).waitFor();
          await scan('Projection distribution editor: add allocation');
          await dialog.getByRole('button', { name: 'Cancel allocation', exact: true }).click();
          await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
        }
        if (name === 'Other direct costs') {
          await button('Add new expense').first().click();
          const expense = role('dialog', 'Add expense');
          const startMonth = expense.getByRole('button', { name: /^Start month\b/ });
          await startMonth.waitFor();
          await pickMonth(page, 'Start month', await startMonth.getAttribute('value'),
            () => scan('Added expense: start month picker'));
          await expense.getByLabel('End condition', { exact: true }).selectOption('fixed');
          const endMonth = expense.getByRole('button', { name: /^End month\b/ });
          await endMonth.waitFor();
          await pickMonth(page, 'End month', await endMonth.getAttribute('value'),
            () => scan('Added expense: end month picker'));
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
