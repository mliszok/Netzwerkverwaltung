import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

test.use({ extraHTTPHeaders: { 'X-Forwarded-For': '192.0.2.217' } });

test('configuration preview, explicit mapping and apply work without losing existing port data', async ({
  page,
}, testInfo) => {
  const seed = JSON.parse(readFileSync('test-results/seed.json', 'utf8'));
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/login');
  await page.getByRole('textbox', { name: 'E-Mail', exact: true }).fill(seed.email);
  await page.locator('#login-password').fill('Review123!');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
  const auth = await page.request.post('/api/auth/refresh');
  const headers = { Authorization: 'Bearer ' + (await auth.json()).accessToken, 'X-Tenant-Id': String(seed.tenantId) };
  const created = await page.request.post('/api/switches', {
    headers,
    data: { hostname: 'Configuration QA ' + Date.now(), portCount: 2 },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const sw = await created.json();
  const detail = async () => (await page.request.get('/api/switches/' + sw.id, { headers })).json();
  await page.goto('/switches/' + sw.id);
  await expect(page.getByRole('button', { name: /^Zu (Dark|Light) Mode wechseln$/ })).toBeVisible();
  const dark = page.getByRole('button', { name: 'Zu Dark Mode wechseln', exact: true });
  if (await dark.isVisible()) await dark.click();
  await expect(page.getByRole('button', { name: 'Zu Light Mode wechseln', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Konfiguration', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Aus Datei importieren …', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Konfiguration importieren', exact: true });
  await dialog.getByRole('combobox', { name: 'Konfigurationsformat', exact: true }).click();
  for (const name of [
    'Cisco IOS / IOS-XE',
    'Aruba AOS-S / HP ProCurve',
    'Aruba AOS-CX',
    'LANCOM-Switch (LCOS SX)',
    'Sophos-Switch (CS)',
    'Sophos-Firewall (SFOS Entities.xml)',
  ])
    await expect(page.getByRole('option', { name, exact: true })).toBeVisible();
  await page.getByRole('option', { name: 'LANCOM-Switch (LCOS SX)', exact: true }).click();
  await dialog
    .getByRole('textbox', { name: 'Textkonfiguration', exact: true })
    .fill(
      'vlan 732\n name Config-QA\n exit\ninterface GigabitEthernet 1/1\n description Imported QA desk\n switchport mode access\n switchport access vlan 732\n exit',
    );
  await dialog.getByRole('button', { name: 'Vorschau erstellen', exact: true }).click();
  const apply = dialog.getByRole('button', { name: 'Änderungen übernehmen', exact: true });
  await expect(apply).toBeDisabled();
  expect((await detail()).ports[0].description).toBeNull();
  await dialog.getByRole('button', { name: 'Portnummern vorschlagen', exact: true }).click();
  await expect(dialog.getByText('Portzuordnungen geändert.', { exact: false })).toBeVisible();
  await dialog.getByRole('button', { name: 'Vorschau erstellen', exact: true }).click();
  await expect(apply).toBeEnabled();
  await expect(dialog.getByRole('table', { name: 'Portänderungen aus Konfiguration' })).toContainText('Gi1/0/1');
  await dialog.getByRole('checkbox', { name: 'Fehlende VLANs anlegen', exact: true }).uncheck();
  await expect(dialog.getByRole('button', { name: 'Vorschau erstellen', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Vorschau erstellen', exact: true }).click();
  await expect(apply).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'Fehlende VLANs anlegen', exact: true }).check();
  await dialog.getByRole('button', { name: 'Vorschau erstellen', exact: true }).click();
  await expect(apply).toBeEnabled();
  await dialog.getByRole('heading', { name: /^Vorschau:/ }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('config-preview-desktop.png'), fullPage: true });
  for (const width of [820, 390]) {
    await page.setViewportSize({ width, height: 1180 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await expect(apply).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`config-preview-${width}.png`), fullPage: true });
  }
  await apply.click();
  await expect(dialog).toBeHidden();
  expect((await detail()).ports[0]).toMatchObject({
    name: 'Gi1/0/1',
    description: 'Imported QA desk',
    vlan: { vlanId: 732 },
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: 'Zu Light Mode wechseln', exact: true }).click();
  await page.getByRole('button', { name: 'Konfiguration', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Aus Datei importieren …', exact: true }).click();
  await dialog.getByRole('combobox', { name: 'Konfigurationsformat', exact: true }).click();
  await page.getByRole('option', { name: 'Sophos-Firewall (SFOS Entities.xml)', exact: true }).click();
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'Entities.xml',
    mimeType: 'application/xml',
    buffer: Buffer.from(
      '<Configuration><VLAN><Name>SFOS QA</Name><Interface>Port2</Interface><VLANID>733</VLANID><Password>NOT_IMPORTED</Password></VLAN></Configuration>',
    ),
  });
  await dialog.getByRole('button', { name: 'Vorschau erstellen', exact: true }).click();
  await expect(apply).toBeDisabled();
  await dialog.getByRole('button', { name: 'Port Port2 zuordnen', exact: true }).click();
  const mapping = page.getByRole('dialog', { name: 'Port zuordnen: Port2', exact: true });
  await mapping.getByRole('combobox', { name: 'Zielport für Import', exact: true }).click();
  await page.getByRole('option', { name: 'Gi1/0/2', exact: true }).click();
  await mapping.getByRole('button', { name: 'Zuordnung verwenden', exact: true }).click();
  await dialog.getByRole('button', { name: 'Vorschau erstellen', exact: true }).click();
  await expect(apply).toBeEnabled();
  await dialog.getByRole('heading', { name: /^Vorschau:/ }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('sophos-preview-light.png'), fullPage: true });
  await apply.click();
  await expect(dialog).toBeHidden();
  expect((await detail()).ports[1].taggedVlans).toEqual([
    expect.objectContaining({ vlan: expect.objectContaining({ vlanId: 733 }) }),
  ]);
  await page.getByRole('button', { name: 'Konfiguration', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Aus Datei importieren …', exact: true }).click();
  await dialog
    .getByRole('textbox', { name: 'Textkonfiguration', exact: true })
    .fill('interface Gi1/0/2\n description Unsaved import');
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  const unsaved = page.getByRole('dialog', { name: 'Ungespeicherte Änderungen', exact: true });
  await expect(unsaved).toBeVisible();
  await unsaved.getByRole('button', { name: 'Verwerfen', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect((await detail()).ports[1].description).toBeNull();
  expect(errors).toEqual([]);
});
