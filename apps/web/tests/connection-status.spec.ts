import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Eigener Browser-Client hinter dem Testproxy; die reale Login-Begrenzung bleibt aktiv.
test.use({ extraHTTPHeaders: { 'X-Forwarded-For': '192.0.2.215' } });

let seed: { email: string; tenantId: number; rooms: number[]; rackId: number };
test.beforeAll(() => {
  seed = JSON.parse(readFileSync('test-results/seed.json', 'utf8'));
});
async function login(page: Page) {
  await page.goto('/login');
  await page.getByRole('textbox', { name: 'E-Mail', exact: true }).fill(seed.email);
  await page.locator('#login-password').fill('Review123!');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
  const auth = await page.request.post('/api/auth/refresh');
  expect(auth.ok()).toBe(true);
  return { Authorization: 'Bearer ' + (await auth.json()).accessToken, 'X-Tenant-Id': String(seed.tenantId) };
}

test('connection colors describe the documented route, keep lifecycle separate and expose a precise reason on touch', async ({
  page,
}, testInfo) => {
  const headers = await login(page),
    prefix = 'Status-' + Date.now();
  const write = async (method: 'post' | 'patch', path: string, data: object) => {
    const result = await page.request[method]('/api' + path, { headers, data });
    expect(result.ok(), await result.text()).toBe(true);
    return result.json();
  };
  const rack = await write('post', '/racks', { name: prefix, roomId: seed.rooms[0] });
  const sw = await write('post', '/switches', { hostname: prefix, rackId: rack.id, portCount: 6 });
  const panel = await write('post', '/patchpanels', { name: prefix, rackId: rack.id, portCount: 3 });
  const outlets = [];
  for (let i = 0; i < 2; i++)
    outlets.push(await write('post', '/outlets', { label: prefix + '-' + i, roomId: seed.rooms[0] }));
  for (let i = 0; i < 3; i++) await write('patch', '/ports/' + sw.ports[i].id, { patchPanelPortId: panel.ports[i].id });
  for (let i = 0; i < 2; i++)
    await write('patch', '/patchpanels/ports/' + panel.ports[i].id + '/link', { outletId: outlets[i].id });
  const endpoint = await write('post', '/devices', {
    name: prefix + '-PC',
    outletId: outlets[0].id,
    status: 'MAINTENANCE',
  });
  await write('post', '/devices', { name: prefix + '-Server', type: 'SERVER', portId: sw.ports[4].id });
  await write('patch', '/ports/' + sw.ports[5].id, { mode: 'TRUNK' });
  await page.goto('/switches/' + sw.id);
  const port = (number: number) => page.getByRole('button', { name: new RegExp('^Port Gi1/0/' + number + ':') });
  for (const [number, color] of [
    [1, 'rgb(46, 125, 50)'],
    [2, 'rgb(249, 168, 37)'],
    [3, 'rgb(232, 117, 0)'],
    [4, 'rgb(97, 97, 97)'],
    [5, 'rgb(46, 125, 50)'],
    [6, 'rgb(25, 118, 210)'],
  ] as const)
    await expect(port(number)).toHaveCSS('background-color', color);
  const darkMode = page.getByRole('button', { name: 'Zu Dark Mode wechseln', exact: true });
  if (await darkMode.count()) await darkMode.click();
  await page.screenshot({ path: testInfo.outputPath('switch-status-dark.png'), fullPage: true });
  await page.getByRole('button', { name: 'Zu Light Mode wechseln', exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath('switch-status-light.png'), fullPage: true });
  await page.getByRole('button', { name: 'Portaktionen', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Mehrfachauswahl', exact: true }).click();
  await page.getByRole('button', { name: 'Alle mit Endgerät', exact: true }).click();
  await expect(port(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(port(5)).toHaveAttribute('aria-pressed', 'true');
  await expect(port(3)).toHaveAttribute('aria-pressed', 'false');
  await page.goto('/switches/' + sw.id);
  await page.setViewportSize({ width: 820, height: 1180 });
  await port(3).click();
  const drawer = page.getByRole('complementary', { name: 'Port Gi1/0/3', exact: true });
  await expect(drawer).toContainText('Patchfeld verbunden, aber keine Datendose');
  await expect(drawer).toContainText('Link unbekannt');
  await page.screenshot({ path: testInfo.outputPath('incomplete-route-tablet.png'), fullPage: true });
  await page.goto('/devices/' + endpoint.id);
  await expect(page.locator('main')).toContainText('In Wartung');
  await expect(page.locator('main')).toContainText('Mit Switch verbunden');
  await write('patch', '/outlets/bulk', { ids: [outlets[0].id], data: { defective: true } });
  await page.reload();
  await expect(page.locator('main')).toContainText('Anschluss gestört');
  await expect(page.locator('main')).toContainText('In Wartung');
  await page.goto('/switches/' + sw.id);
  await expect(port(1)).toHaveCSS('background-color', 'rgb(198, 40, 40)');
  await page.goto('/racks/' + rack.id);
  await expect(page.getByRole('heading', { name: 'Dokumentierte Portbelegung', exact: true })).toBeVisible();
  const faulty = page.getByLabel('Dokumentierte Portbelegung').locator('.MuiChip-root').filter({ hasText: '1 gestörter Port' });
  await expect(faulty).toBeVisible();
  await expect(faulty).toHaveCSS('background-color', 'rgb(198, 40, 40)');
  await page.screenshot({ path: testInfo.outputPath('rack-connections-tablet.png'), fullPage: true });
});

test('device wiring filters survive reload and cable expectation can be edited without changing lifecycle', async ({
  page,
}, testInfo) => {
  const headers = await login(page),
    prefix = 'Wireless-' + Date.now();
  const response = await page.request.post('/api/devices', {
    headers,
    data: { name: prefix, wiredConnectionExpected: false, status: 'MAINTENANCE' },
  });
  expect(response.ok()).toBe(true);
  const device = await response.json();
  await page.goto('/devices?connection=NOT_REQUIRED&q=' + prefix);
  await expect(page.getByRole('row').filter({ hasText: prefix })).toContainText('Kein Kabelanschluss vorgesehen');
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Anschlussstatus', exact: true })).toHaveText(
    'Kein Kabelanschluss vorgesehen',
  );
  await page.goto('/devices/' + device.id);
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('switch', { name: 'Kabelanschluss vorgesehen', exact: true })).not.toBeChecked();
  await dialog.getByRole('switch', { name: 'Kabelanschluss vorgesehen', exact: true }).check();
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('main')).toContainText('Nicht zugeordnet');
  await expect(page.locator('main')).toContainText('In Wartung');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText('Nicht zugeordnet', { exact: true })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath('device-connection-mobile.png'), fullPage: true });
  await page.goto('/devices?connection=NO_SWITCH&q=' + prefix);
  await expect(page.getByRole('row').filter({ hasText: prefix })).toContainText('Nicht zugeordnet');
});

test('stale SNMP observations do not turn documented connections into live status claims', async ({ page }) => {
  const headers = await login(page);
  const response = await page.request.post('/api/switches', {
    headers,
    data: { hostname: 'Stale-' + Date.now(), portCount: 1 },
  });
  expect(response.ok()).toBe(true);
  const sw = await response.json(),
    portId = sw.ports[0].id;
  expect((await page.request.post('/api/devices', { headers, data: { name: sw.hostname + '-PC', portId } })).ok()).toBe(
    true,
  );
  const snapshot = await (await page.request.get('/api/switches/' + sw.id, { headers })).json();
  snapshot.ports[0].linkActive = true;
  snapshot.ports[0].linkStatusAt = new Date(Date.now() - 60 * 60_000).toISOString();
  await page.route('**/api/switches/' + sw.id, (route) => route.fulfill({ json: snapshot }));
  await page.goto('/switches/' + sw.id + '?port=' + portId);
  const drawer = page.getByRole('complementary', { name: 'Port Gi1/0/1', exact: true });
  await expect(drawer).toContainText('Link-Abfrage veraltet');
  await expect(drawer).toContainText('älter als 15 Minuten');
  await expect(drawer).toContainText('Endgerät direkt am Switch-Port dokumentiert.');
  await expect(page.getByRole('button', { name: /^Port Gi1\/0\/1:/ })).toHaveCSS(
    'background-color',
    'rgb(46, 125, 50)',
  );
});

test('untagged and tagged VLAN ports use the same documented connection status', async ({ page }) => {
  const headers = await login(page), name = 'VLAN-status-' + Date.now();
  const write = async (path: string, data: object) => {
    const result = await page.request.post('/api' + path, { headers, data }); expect(result.ok()).toBe(true); return result.json();
  };
  const vlan = await write('/vlans', { vlanId: 3990, name });
  const sw = await write('/switches', { hostname: name, portCount: 2 });
  const panel = await write('/patchpanels', { name, portCount: 2 });
  for (const index of [0, 1]) {
    const response = await page.request.patch('/api/ports/' + sw.ports[index].id, { headers, data: {
      patchPanelPortId: panel.ports[index].id, ...(index ? { taggedVlanIds: [vlan.id] } : { vlanId: vlan.id }),
    } }); expect(response.ok()).toBe(true);
  }
  await page.goto('/vlans/' + vlan.id);
  await expect(page.getByText('Strecke unvollständig', { exact: true })).toHaveCount(2);
});
