import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

test.use({ extraHTTPHeaders: { 'X-Forwarded-For': '192.0.2.220' } });
type Seed = { email: string; readerEmail: string; tenantId: number; rackId: number; switchId: number };
let seed: Seed;
test.beforeAll(() => {
  seed = JSON.parse(readFileSync('test-results/seed.json', 'utf8'));
});
async function login(page: Page, target: string, email = seed.email) {
  await page.goto('/login?returnTo=' + encodeURIComponent(target));
  await page.getByRole('textbox', { name: 'E-Mail', exact: true }).fill(email);
  await page.locator('#login-password').fill('Review123!');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const auth = await page.request.post('/api/auth/refresh');
  expect(auth.ok()).toBe(true);
  return { Authorization: 'Bearer ' + (await auth.json()).accessToken, 'X-Tenant-Id': String(seed.tenantId) };
}

test('navigation remembers groups, opens the active area and keeps both check views reachable', async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await login(page, '/');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  const group = (label: string) => nav.getByRole('button', { name: label, exact: true });
  await expect(nav.getByRole('link', { name: 'Standorte & Räume', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'QR-Scan', exact: true })).toBeVisible();
  await expect(group('Geräte')).toHaveAttribute('aria-expanded', 'true');
  await group('Geräte').focus();
  await page.keyboard.press('Enter');
  await expect(nav.getByRole('link', { name: 'Netzwerkgeräte', exact: true })).toBeHidden();
  await page.reload();
  await expect(group('Geräte')).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: 'Abmelden', exact: true }).click();
  await expect(page).toHaveURL(/\/login/);
  await login(page, '/');
  await expect(group('Geräte')).toHaveAttribute('aria-expanded', 'false');
  await page.goto('/switches/' + seed.switchId);
  await expect(group('Geräte')).toHaveAttribute('aria-expanded', 'true');
  await group('Geräte').click();
  await expect(group('Geräte')).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: 'Export & Druck', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(group('Geräte')).toHaveAttribute('aria-expanded', 'false');
  await page.goto('/documentation');
  await expect(group('Betrieb')).toHaveAttribute('aria-expanded', 'true');
  await expect(nav.getByRole('link', { name: 'Prüfungen', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: 'Freigaben', exact: true })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Dokumentationsstand', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('tab', { name: 'Technische Konsistenz', exact: true }).click();
  await expect(page).toHaveURL(/\/consistency$/);
  await expect(page.getByRole('tab', { name: 'Technische Konsistenz', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('tab', { name: 'Dokumentationsstand', exact: true }).click();
  await expect(page).toHaveURL(/\/documentation$/);
  await page.setViewportSize({ width: 320, height: 900 });
  await page.getByRole('button', { name: 'Menü öffnen', exact: true }).click();
  await group('Geräte').click();
  await nav.getByRole('link', { name: 'Netzwerkgeräte', exact: true }).click();
  await expect(page).toHaveURL(/\/switches$/);
  await expect(page.getByRole('button', { name: 'Menü schließen', exact: true })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('navigation-320.png'), fullPage: true });
  expect(errors).toEqual([]);
});

test('grouped switch actions preserve exports, keyboard access and unsaved port guards', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const headers = await login(page, '/');
  const created = await page.request.post('/api/switches', {
    headers,
    data: { hostname: 'Menu QA ' + Date.now(), portCount: 2, rackId: seed.rackId },
  });
  expect(created.ok()).toBe(true);
  const sw = await created.json();
  await page.goto('/switches/' + sw.id);
  const open = async (label: string) => page.getByRole('button', { name: label, exact: true }).click();
  const item = (label: string) => page.getByRole('menuitem', { name: label, exact: true });
  for (const width of [2560, 1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const label of ['Export & Druck', 'Konfiguration', 'Bearbeiten', 'Portaktionen'])
      await expect(page.getByRole('button', { name: label, exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.getByRole('button', { name: 'Export & Druck', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(item('Schrankdokumentation (PDF)')).toBeVisible();
    await expect(item('Portliste exportieren')).toBeVisible();
    await expect(item('Inventardaten exportieren …')).toBeVisible();
    await expect(item('Ansicht drucken')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Export & Druck', exact: true })).toBeFocused();
    if ([1440, 320].includes(width))
      await page.screenshot({ path: testInfo.outputPath('switch-actions-' + width + '.png'), fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open('Export & Druck');
  await item('Portliste exportieren').click();
  const portsDialog = page.getByRole('dialog');
  const portDownload = page.waitForEvent('download');
  await portsDialog.getByRole('button', { name: 'CSV', exact: true }).click();
  expect((await portDownload).suggestedFilename()).toMatch(/\.csv$/);
  await expect(portsDialog).toBeHidden();
  await open('Export & Druck');
  await item('Inventardaten exportieren …').click();
  const inventory = page.getByRole('dialog', { name: 'Inventardaten exportieren', exact: true });
  await expect(inventory.getByRole('combobox', { name: 'Umfang', exact: true })).toHaveText('Dieses Objekt');
  await inventory.getByRole('combobox', { name: 'Dateiformat', exact: true }).click();
  await page.getByRole('option', { name: 'CSV', exact: true }).click();
  const inventoryDownload = page.waitForEvent('download');
  await inventory.getByRole('button', { name: 'Export herunterladen', exact: true }).click();
  expect((await inventoryDownload).suggestedFilename()).toMatch(/switches-object\.csv$/);
  await expect(inventory).toBeHidden();
  await page.evaluate(() => {
    window.print = () => {
      document.body.dataset.printRequested = 'true';
    };
  });
  await open('Export & Druck');
  await item('Ansicht drucken').click();
  await expect(page.locator('body')).toHaveAttribute('data-print-requested', 'true');
  await open('Konfiguration');
  await item('Aus Datei importieren …').click();
  const importDialog = page.getByRole('dialog', { name: 'Konfiguration importieren', exact: true });
  await expect(importDialog).toBeVisible();
  await importDialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await open('Konfiguration');
  await item('Per SSH abrufen …').click();
  const ssh = page.getByRole('dialog');
  await expect(ssh).toBeVisible();
  await expect(ssh).toContainText('SSH');
  await ssh.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await open('Portaktionen');
  await item('Ports umbenennen').click();
  const rename = page.getByRole('dialog');
  await expect(rename).toBeVisible();
  await rename.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await open('Portaktionen');
  await item('Mehrfachauswahl').click();
  await expect(page.getByRole('button', { name: 'Mehrfachauswahl beenden', exact: true })).toBeVisible();
  await open('Mehrfachauswahl beenden');
  await page.getByRole('button', { name: 'Tabelle', exact: true }).click();
  await page.getByRole('textbox', { name: 'Beschreibung Port Gi1/0/1', exact: true }).fill('Ungespeicherter Entwurf');
  await open('Konfiguration');
  await expect(page.getByRole('menuitem').filter({ hasText: 'Aus Datei importieren' })).toBeDisabled();
  await expect(page.getByRole('menuitem').filter({ hasText: 'Per SSH abrufen' })).toBeDisabled();
  await expect(page.getByRole('menu')).toContainText('Erst die Änderungen der Portliste speichern oder verwerfen.');
  await page.keyboard.press('Escape');
  await open('Export & Druck');
  await expect(page.getByRole('menuitem').filter({ hasText: 'Schrankdokumentation' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await open('Portaktionen');
  await expect(page.getByRole('menuitem').filter({ hasText: 'Ports umbenennen' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Verwerfen', exact: true }).click();
  await open('Portaktionen');
  await expect(item('Ports umbenennen')).toBeEnabled();
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('zero assigned ports are neutral and the static legend explains counting separately from live links', async ({
  page,
}) => {
  const headers = await login(page, '/');
  const response = await page.request.post('/api/switches', {
    headers,
    data: { hostname: 'Count QA ' + Date.now(), portCount: 2 },
  });
  expect(response.ok()).toBe(true);
  const sw = await response.json();
  await page.goto('/switches/' + sw.id);
  const summary = page.getByRole('list', { name: 'Dokumentierte Portbelegung', exact: true });
  const zero = summary.locator('.MuiChip-root').filter({ hasText: '0 vollständig zugeordnete Ports' });
  await expect(zero).toHaveCSS('background-color', 'rgb(97, 97, 97)');
  await expect(zero).not.toContainText('✓');
  await page.getByText('Farblegende & Erklärung', { exact: true }).focus();
  await page.keyboard.press('Enter');
  const legend = page.getByRole('list', { name: 'Farblegende', exact: true });
  await expect(legend).toBeVisible();
  await expect(legend).not.toContainText(/\d/);
  await expect(legend.locator('.MuiChip-root').filter({ hasText: 'Vollständig zugeordnet' })).toHaveCSS(
    'background-color',
    'rgb(46, 125, 50)',
  );
  await expect(page.locator('details[open]')).toContainText(
    'Telefon und PC an einer gemeinsam genutzten Dose zählen zusammen als ein Port.',
  );
  await expect(page.locator('details[open]')).toContainText('Trunks und Uplinks sind eine eigene Kategorie.');
  for (let index = 0; index < 2; index++) {
    const saved = await page.request.post('/api/devices', {
      headers,
      data: { name: 'Count PC ' + Date.now(), portId: sw.ports[index].id },
    });
    expect(saved.ok()).toBe(true);
    await page.reload();
    await expect(summary).toContainText(
      index === 0 ? '1 vollständig zugeordneter Port' : '2 vollständig zugeordnete Ports',
    );
  }
});

test('readers retain grouped export access without edit, configuration or port actions', async ({ page }) => {
  await login(page, '/switches/' + seed.switchId, seed.readerEmail);
  for (const label of ['Bearbeiten', 'Konfiguration', 'Portaktionen'])
    await expect(page.getByRole('button', { name: label, exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Export & Druck', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Portliste exportieren', exact: true })).toBeEnabled();
  await expect(page.getByRole('menuitem', { name: 'Inventardaten exportieren …', exact: true })).toBeEnabled();
});
