import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

test.use({ extraHTTPHeaders: { 'X-Forwarded-For': '192.0.2.216' } });
test('discovery sources stay visible and CDP long port names preselect unique documented ports', async ({ page }, testInfo) => {
  const seed = JSON.parse(readFileSync('test-results/seed.json', 'utf8'));
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const a = { id: 70001, hostname: 'CDP QA A', model: null, managementIp: '192.0.2.60', ports: [{ id: 71001, name: 'Gi1/0/1' }] };
  const b = { id: 70002, hostname: 'CDP QA B', model: null, managementIp: '192.0.2.61', ports: [{ id: 71002, name: 'Gi1/0/2' }] };
  const link = { id: 9002, source: 'CDP', localSwitchId: a.id, localSwitch: a, localPortId: null, localPortName: 'GigabitEthernet1/0/1', remotePortId: 'GigabitEthernet1/0/2', remoteSysName: b.hostname, remoteMgmtIp: b.managementIp, matchedSwitchId: b.id, matchedSwitch: b, matchState: 'MATCHED', reviewState: 'PENDING' };
  const scan = { id: 9001, startedAt: '2026-10-16T12:00:00Z', status: 'DONE', source: 'LLDP_CDP_SNMP', links: [link, { ...link, id: 9003, source: 'LLDP_CDP' }], summary: { switchesScanned: 2, linksFound: 2, errors: [] } };
  for (const [path, json] of [
    ['/topology/links', { nodes: [a, b], edges: [{ aSwitchId: a.id, aPort: 'Gi1/0/1', bSwitchId: b.id, bPort: 'Gi1/0/2', source: 'CDP' }] }],
    ['/topology/scans', [scan]], ['/topology/scan/9001', scan], ['/switches/70001', a], ['/switches/70002', b],
  ] as const) await page.route(url => url.pathname === '/api' + path, route => route.fulfill({ json }));
  await page.goto('/login');
  await page.getByRole('textbox', { name: 'E-Mail', exact: true }).fill(seed.email);
  await page.locator('#login-password').fill('Review123!');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/topology?view=table');
  await expect(page.getByRole('columnheader', { name: 'Erkennung', exact: true })).toBeVisible();
  await expect(page.getByText('LLDP + CDP', { exact: true })).toBeVisible();
  const row = page.getByRole('row').filter({ has: page.getByText('CDP', { exact: true }) }).filter({ has: page.getByRole('button', { name: /übernehmen/i }) });
  await row.getByRole('button', { name: /übernehmen/i }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('CDP meldet: GigabitEthernet1/0/1');
  await expect(dialog.getByRole('combobox', { name: /^Lokaler Port/ })).toHaveText(/Gi1\/0\/1/);
  await expect(dialog.getByRole('combobox', { name: /^Nachbar-Port/ })).toHaveText(/Gi1\/0\/2/);
  await page.screenshot({ path: testInfo.outputPath('cdp-confirmation.png'), fullPage: true });
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await page.getByRole('tab', { name: 'Graph', exact: true }).click();
  await expect(page.locator('.react-flow__edge.animated')).toHaveCount(1);
  await expect(page.getByText('Gi1/0/1 ↔ Gi1/0/2 · CDP', { exact: true })).toBeVisible();
  const dark = page.getByRole('button', { name: 'Zu Dark Mode wechseln', exact: true });
  if (await dark.isVisible()) await dark.click();
  await page.screenshot({ path: testInfo.outputPath('cdp-graph-dark.png'), fullPage: true });
  await page.getByRole('tab', { name: 'Tabelle', exact: true }).click();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole('heading', { name: 'Topologie', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`cdp-topology-${width}.png`), fullPage: true });
  }
  b.ports.push({ id: 71003, name: 'GigabitEthernet1/0/2' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await row.getByRole('button', { name: /übernehmen/i }).click();
  await expect(dialog.getByRole('combobox', { name: /^Nachbar-Port/ })).not.toHaveText(/Gi1\/0\/2/);
  await dialog.getByRole('combobox', { name: /^Nachbar-Port/ }).click();
  await page.getByRole('option', { name: 'Gi1/0/2', exact: true }).click();
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  const unsaved = page.getByRole('dialog', { name: 'Ungespeicherte Änderungen', exact: true });
  await expect(unsaved).toBeVisible();
  await unsaved.getByRole('button', { name: 'Verwerfen', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Uplink bestätigen', exact: true })).toBeHidden();
  expect(errors).toEqual([]);
});
