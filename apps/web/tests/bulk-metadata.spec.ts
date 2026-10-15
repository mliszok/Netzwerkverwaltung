import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

let seed: { email: string; readerEmail: string; tenantId: number; tenantName: string; otherTenantName: string; rooms: number[] };
test.beforeAll(() => { seed = JSON.parse(readFileSync('test-results/seed.json', 'utf8')); });
async function login(page: Page, target: string, email = seed.email) {
  await page.goto('/login?returnTo=' + encodeURIComponent(target));
  await page.getByRole('textbox', { name: 'E-Mail', exact: true }).fill(email);
  await page.locator('#login-password').fill('Review123!');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

for (const kind of ['outlets', 'racks', 'patchpanels'] as const) {
  test(`bulk ${kind} changes only the selected filtered objects and clears descriptions`, async ({ page }, testInfo) => {
    await login(page, '/' + kind);
    const refresh = await page.request.post('/api/auth/refresh');
    expect(refresh.ok()).toBe(true);
    const headers = { Authorization: 'Bearer ' + (await refresh.json()).accessToken, 'X-Tenant-Id': String(seed.tenantId) };
    const prefix = `Bulk-${kind}-${Date.now()}`;
    const created: number[] = [];
    for (let index = 1; index <= 3; index++) {
      const response = await page.request.post('/api/' + kind, { headers, data: {
        [kind === 'outlets' ? 'label' : 'name']: prefix + '-' + index,
        ...(kind !== 'patchpanels' ? { roomId: seed.rooms[0] } : {}), description: 'Before ' + index,
      } });
      expect(response.ok()).toBe(true); created.push((await response.json()).id);
    }
    await page.reload();
    const search = page.getByRole('searchbox', { name: kind === 'outlets' ? 'Datendosen durchsuchen' : kind === 'racks' ? 'Racks durchsuchen' : 'Patchfelder durchsuchen', exact: true });
    await search.fill(prefix);
    for (const index of [1, 2]) await page.getByRole('checkbox', { name: `${prefix}-${index} auswählen`, exact: true }).check();
    // Exclude a selected object using the filter; it must not be edited.
    await search.fill(prefix + '-1');
    await page.getByRole('button', { name: 'Sammelbearbeitung (1)', exact: true }).click();
    let dialog = page.getByRole('dialog', { name: /^Sammelbearbeitung/ });
    await expect(dialog).toContainText(prefix + '-1');
    await expect(dialog).not.toContainText(prefix + '-2');
    await dialog.getByRole('checkbox', { name: 'Beschreibung setzen', exact: true }).check();
    await dialog.getByRole('textbox', { name: 'Beschreibung', exact: true }).fill('Shared description');
    if (kind === 'outlets') {
      await dialog.getByRole('combobox', { name: 'Funktionsstatus', exact: true }).click();
      await page.getByRole('option', { name: 'Defekt', exact: true }).click();
    }
    await dialog.getByRole('button', { name: 'Anwenden', exact: true }).click();
    await expect(dialog).toBeHidden();
    const first = await (await page.request.get('/api/' + kind + '/' + created[0], { headers })).json();
    expect(first.description).toBe('Shared description');
    if (kind === 'outlets') expect(first.defective).toBe(true);
    for (const index of [1, 2]) expect((await (await page.request.get('/api/' + kind + '/' + created[index], { headers })).json()).description).toBe('Before ' + (index + 1));
    await page.getByRole('checkbox', { name: `${prefix}-1 auswählen`, exact: true }).check();
    await page.setViewportSize({ width: 390, height: 900 });
    await page.getByRole('button', { name: 'Sammelbearbeitung (1)', exact: true }).click();
    dialog = page.getByRole('dialog', { name: /^Sammelbearbeitung/ });
    await dialog.getByRole('checkbox', { name: 'Beschreibung setzen', exact: true }).check();
    await expect(dialog.getByRole('textbox', { name: 'Beschreibung', exact: true })).toHaveValue('');
    await expect(dialog).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath(kind + '-bulk-mobile.png'), fullPage: true });
    await dialog.getByRole('button', { name: 'Anwenden', exact: true }).click();
    await expect(dialog).toBeHidden();
    const cleared = await (await page.request.get('/api/' + kind + '/' + created[0], { headers })).json();
    expect(cleared.description).toBeNull();
    if (kind === 'outlets') expect(cleared.defective).toBe(true);
  });
}

test('a tenant round trip clears the metadata selection', async ({ page }) => {
  await login(page, '/racks');
  const selectAll = page.getByRole('checkbox', { name: 'Alle gefilterten Racks auswählen', exact: true });
  await selectAll.check();
  await expect(page.getByRole('button', { name: /^Sammelbearbeitung \(/ })).toBeVisible();
  const tenant = page.getByRole('combobox', { name: 'Mandant', exact: true });
  await tenant.click();
  await page.getByRole('option', { name: seed.otherTenantName, exact: true }).click();
  await expect(tenant).toContainText(seed.otherTenantName);
  await expect(page.getByRole('button', { name: /^Sammelbearbeitung \(/ })).toHaveCount(0);
  await tenant.click();
  await page.getByRole('option', { name: seed.tenantName, exact: true }).click();
  await expect(tenant).toContainText(seed.tenantName);
  await expect(selectAll).not.toBeChecked();
  await expect(page.getByRole('button', { name: /^Sammelbearbeitung \(/ })).toHaveCount(0);
});

test('readers have no metadata selection controls', async ({ page }) => {
  await login(page, '/outlets', seed.readerEmail);
  for (const route of ['/outlets', '/racks', '/patchpanels']) {
    await page.goto(route);
    await expect(page.locator('main h1')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /auswählen$/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Sammelbearbeitung/ })).toHaveCount(0);
  }
});
