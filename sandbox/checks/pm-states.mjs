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
  await visit('Ada portfolio', ada, heading('Internal Projects'));
  await visit('Robin portfolio', robin, heading("Professor Robin Fiction's Dashboard"));
  await visit('Moon Orchard project', robin + '/SP0DEMO103', heading('Moon Orchard Demonstration Research'));
  await visit('Rainbow Soil project', ada + '/SP0DEMO102', heading('Rainbow Soil Demonstration Study'));
  await visit('Sky Garden project', sky, button(/Taylor Sample/), async () => {
    await button('Graph View').click();
    await button('Table View').waitFor();
    await button('Show more').click();
    await button('Expand all').click();
    await button('Collapse all').waitFor();
    await scan('Project chart, personnel and award details expanded');
  });
  await visit('Internal project', internal, link(/View expenditure categories for task/), async () => {
    await link(/View expenditure categories for task/).click();
    await heading('Expenditure Category Breakdown').waitFor();
    await role('combobox', /Task/).waitFor();
    await scan('Internal task expenditure breakdown');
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
  await visit('Reconciliation', '/reports/reconciliation/SP0DEMO101', link('Details'), async () => {
    await link('Details').click();
    await heading(/^PPM Tasks \([1-9]/).waitFor();
    await scan('Reconciliation detail');
  });

  await visit('Projection investigator chooser', '/projections', piList);
  await visit('Robin projection list', '/projections/DEMO000003', button('New plan'));
  await visit('Ada projection list', '/projections/DEMO000001', button('New plan'));
  await journey('Create and inspect a projection for Ada', () => checkProjection(page, {
    checkpoint: scan,
    inspectSaved: async () => {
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
      for (const name of ['Funding', 'Staffing', 'Expenses', 'Plan changes']) {
        await nav.getByRole('button', { name, exact: true }).click();
        await nav.getByRole('button', { name, exact: true, current: 'page' }).waitFor();
        await scan('Saved projection: ' + name);
        const dialogs = {
          Funding: [['Add funding source', 'Add funding sources'], ['Add planned source', 'Add planned funding']],
          Staffing: [[/Edit allocations/, 'Taylor Sample funding']],
          Expenses: [['Change history window', 'Change spending history'], [/Edit projected amount for/, /^Edit projected amount:/]],
        };
        for (const [trigger, title] of dialogs[name] || []) {
          await button(trigger).first().click();
          const dialog = role('dialog', title);
          await dialog.waitFor();
          await scan('Projection editor: ' + await dialog.getByRole('heading').first().innerText());
          await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
        }
      }
    },
  }));

  await visit('Help', '/help', link('Open Feedback'));
  await visit('About Walter', '/about', link('Documentation'));
  await visit('Own project list (empty)', '/projects/DEMO000002', page.getByText(/don't have any projects/));
  await visit('Own personnel (empty)', '/personnel', page.getByText(/don't have any personnel/));
  await visit('Report index (no report roles)', '/reports', page.getByText(/don't have access to any reports/));
  await visit('Profile', '/me', page.getByText('Hello Pat Demo!'));
  await journey('Narrow screen navigation', async () => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(sky);
    await heading('Sky Garden Demonstration Research').waitFor();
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
