import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import { readFileSync } from 'node:fs';
import PDFDocument from 'pdfkit';
import { roomShape } from '../src/components/plans/roomShape';
import { roomComponentCount, snapRoomRect } from '../src/components/plans/roomGeometry';
import { systemUpdateLabel } from '../src/lib/auditText';
import { groupBySiteThenFloorThenRoom } from '../src/lib/location';
import type { Room } from '../src/types';
type Seed = { email: string; noTenantEmail: string; technicianEmail: string; readerEmail: string; tenantId: number; tenantName: string; otherTenantId: number; otherTenantName: string; rooms: number[]; rackId: number; switchId: number; panelId: number; outletId: number; newOutletId: number; externalOutletId: number; sharedOutletId: number; sharedDeviceId: number; sharedPortId: number; deviceId: number };
let seed: Seed;
// Reuse rotating refresh-cookie sessions between flows. Browser contexts stay
// isolated and the production login throttle remains enabled.
const sessions = new Map<string, Awaited<ReturnType<BrowserContext['cookies']>>>();
const accounts = new WeakMap<BrowserContext, string>();
test.beforeAll(() => { seed = JSON.parse(readFileSync('test-results/seed.json', 'utf8')); });

test('creation keeps its dialog mounted when switching types and uses readable dark mode cards', async ({ page }, testInfo) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await login(page, undefined, '/devices');
  if (await page.getByRole('button', { name: 'Zu Dark Mode wechseln', exact: true }).isVisible())
    await page.getByRole('button', { name: 'Zu Dark Mode wechseln', exact: true }).click();
  for (const [path, button, types] of [
    ['/devices', 'Neues Gerät', [/^Notebook Endgeräte$/, /^Telefon Endgeräte$/, /^PC Endgeräte$/]],
    ['/switches', 'Neues Netzwerkgerät', [/^Firewall Netzwerkgeräte$/, /^Switch Netzwerkgeräte$/]],
    ['/equipment', 'Gerät hinzufügen', [/^USV Strom, KVM & Infrastruktur$/, /^Server \/ Hypervisor Endgeräte$/, /^Switch Netzwerkgeräte$/]],
  ] as const) {
    await page.goto(path);
    await page.getByRole('button', { name: button, exact: true }).click();
    const form = page.getByRole('dialog', { name: 'Gerät hinzufügen', exact: true });
    await expect(form.getByRole('textbox', { name: 'Gerätetyp suchen', exact: true })).toBeVisible();
    const original = await form.elementHandle();
    for (const type of types) {
      const card = form.getByRole('button', { name: type });
      await card.click();
      await expect(card).toHaveClass(/MuiButton-contained/);
      expect(await original!.evaluate(element => element.isConnected)).toBe(true);
      await expect(form).toHaveCSS('opacity', '1');
    }
    await form.getByRole('button', { name: 'Weiter', exact: true }).click();
    await expect(form.getByRole('textbox', { name: path === '/devices' ? 'Name' : 'Hostname', exact: true })).toBeVisible();
    if (path === '/devices') {
      await form.getByRole('textbox', { name: 'Name', exact: true }).fill('Entwurf vor Typwechsel');
      await form.getByRole('button', { name: 'Zurück', exact: true }).click();
      await form.getByRole('button', { name: /^Notebook Endgeräte$/ }).click();
      const warning = page.getByRole('dialog', { name: 'Ungespeicherte Änderungen', exact: true });
      await expect(warning).toContainText('Gerät hinzufügen');
      await warning.getByRole('button', { name: 'Weiterbearbeiten', exact: true }).click();
      await form.getByRole('button', { name: /^Notebook Endgeräte$/ }).click();
      await warning.getByRole('button', { name: 'Verwerfen', exact: true }).click();
      expect(await original!.evaluate(element => element.isConnected)).toBe(true);
      await form.getByRole('button', { name: 'Weiter', exact: true }).click();
      await expect(form.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('');
    }
    await form.getByRole('button', { name: 'Abbrechen', exact: true }).click();
    await expect(form).toBeHidden();
  }
  await page.goto('/devices');
  await page.getByRole('button', { name: 'Neues Gerät', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Gerät hinzufügen', exact: true });
  await form.getByRole('button', { name: 'Vorhandenes Gerät aus Bestand wählen', exact: true }).click();
  const card = form.getByRole('button', { name: /^QA PC / });
  await expect(card).toBeVisible();
  // The card label must use the readable foreground, rather than a low-contrast accent.
  await expect(card.locator('.MuiTypography-root').first()).toHaveCSS('color', 'rgb(255, 255, 255)');
  const accent = await form.getByRole('button', { name: 'Neues Objekt erfassen', exact: true }).evaluate(element => getComputedStyle(element).color);
  expect(accent).toBe('rgb(144, 202, 249)');
  await page.screenshot({ path: testInfo.outputPath('readable-dark-inventory.png'), fullPage: true });
  await form.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await page.getByRole('button', { name: 'Zu Light Mode wechseln', exact: true }).click();
  await page.getByRole('button', { name: 'Neues Gerät', exact: true }).click();
  await expect(form.getByRole('button', { name: /^PC Endgeräte$/ })).toHaveCSS('background-color', 'rgb(25, 118, 210)');
  await form.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  expect(errors).toEqual([]);
});

test('dashboard stays compact on wide screens and groups hints without hiding navigation', async ({ page }, testInfo) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/dashboard', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), linkUp: 0, linkDown: 0, recentChanges: Array.from({ length: 5 }, (_, index) => ({ id: index + 1, objectType: 'Devices', objectId: String(index + 1), action: 'UPDATE', createdAt: '2026-10-15T09:00:00Z', newValue: { name: `Testgerät ${index + 1}` }, user: { name: 'QA Admin' } })) } });
  });
  await page.route('**/api/dashboard/consistency', route => route.fulfill({ json: { count: 6, issues: Array.from({ length: 6 }, (_, index) => ({ type: 'PORT_OHNE_VLAN', message: `Prüfhinweis ${index + 1}`, objectType: 'Port', objectId: index + 1, link: '/switches/' + seed.switchId })) } }));
  await login(page);
  for (const width of [2560, 1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
    const activity = page.getByRole('list', { name: 'Letzte Änderungen', exact: true });
    await expect(activity).toBeVisible();
    expect((await activity.boundingBox())!.width).toBeLessThanOrEqual(730);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`dashboard-${width}.png`), fullPage: true, animations: 'disabled' });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: 'Verbindungsliste exportieren', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Standort (Export)', exact: true })).toBeVisible();
  await expect(page.locator('nav').getByRole('link', { name: 'Netzwerkgeräte', exact: true }).last()).toBeVisible();
  await expect(page.locator('nav').getByRole('link', { name: 'Endgeräte', exact: true }).last()).toBeVisible();
  await expect(page.getByText('Keine Linkdaten vorhanden.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Port ohne VLAN 6', exact: true }).click();
  await page.getByRole('link', { name: 'Alle 6 Hinweise dieses Typs', exact: true }).click();
  await expect(page.getByText(/6 von 6 Hinweisen/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('a custom endpoint type is available in ordinary creation and the endpoint filter', async ({ page }, testInfo) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await login(page, undefined, '/devices');
  const auth = await page.request.post('/api/auth/refresh'); expect(auth.ok()).toBe(true);
  const headers = { Authorization: 'Bearer ' + (await auth.json()).accessToken, 'X-Tenant-Id': String(seed.tenantId) };
  const definitions = await (await page.request.get('/api/equipment-types', { headers })).json();
  const base = definitions.find((type: { key: string }) => type.key === 'pc');
  const response = await page.request.post('/api/equipment-types', { headers, data: { name: 'QA Laborterminal', target: 'device', icon: base.icon, color: base.color, capabilities: base.capabilities, fields: [base.fields.find((field: { key: string }) => field.key === 'name'), { key: 'custom_lab', label: 'Laborplatz', kind: 'text', section: 'Inventar', required: true }] } });
  expect(response.status()).toBe(201);
  await page.reload(); await page.getByRole('button', { name: 'Neues Gerät', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Gerät hinzufügen', exact: true });
  await form.getByRole('textbox', { name: 'Gerätetyp suchen', exact: true }).fill('Laborterminal');
  await form.getByRole('button', { name: /^QA Laborterminal Endgeräte$/ }).click();
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  await form.getByRole('textbox', { name: 'Name', exact: true }).fill('QA Laborgerät');
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('Laborplatz ist erforderlich');
  await form.getByRole('textbox', { name: 'Laborplatz', exact: true }).fill('   ');
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('Laborplatz ist erforderlich');
  await form.getByRole('textbox', { name: 'Laborplatz', exact: true }).fill('Labor 2');
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await form.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath('custom-endpoint-review-390.png'), fullPage: true });
  await form.getByRole('button', { name: 'Speichern', exact: true }).click(); await expect(form).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('combobox', { name: 'Gerätetyp', exact: true }).click();
  await page.getByRole('option', { name: 'QA Laborterminal', exact: true }).click();
  const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: 'QA Laborgerät', exact: true }) });
  await expect(row).toContainText('QA Laborterminal');
  await page.reload(); await expect(row).toBeVisible();
  expect(errors).toEqual([]);
});
test('the rack wizard creates one server, moves its existing object and creates a patch panel', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await login(page, undefined, '/racks/' + seed.rackId);
  const auth = await page.request.post('/api/auth/refresh'); expect(auth.ok()).toBe(true);
  const headers = { Authorization: 'Bearer ' + (await auth.json()).accessToken, 'X-Tenant-Id': String(seed.tenantId) };
  await page.getByRole('button', { name: 'Einbau hinzufügen', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Gerät hinzufügen', exact: true });
  await form.getByRole('button', { name: /^Server \/ Hypervisor Endgeräte$/ }).click();
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  await form.getByRole('textbox', { name: 'Name', exact: true }).fill('QA Single Server');
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  await form.getByRole('spinbutton', { name: 'Höhe (HE)', exact: true }).fill('2');
  await expect(form.getByRole('combobox', { name: 'Rack', exact: true })).toHaveValue('QA Rack');
  await expect(form.getByRole('combobox', { name: 'Position (HE)', exact: true })).toHaveText('HE 41');
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  const created = page.waitForResponse(response => response.url().endsWith('/api/devices') && response.request().method() === 'POST');
  await page.screenshot({ path: testInfo.outputPath('rack-server-review.png'), fullPage: true });
  await form.getByRole('button', { name: 'Speichern', exact: true }).click();
  const saved = await (await created).json(); expect(saved.equipmentProfile.rackId).toBe(seed.rackId);
  await expect(form).toBeHidden();
  await expect(page.getByRole('button', { name: 'Endgerät QA Single Server öffnen', exact: true })).toBeVisible();
  const target = await page.request.post('/api/racks', { headers, data: { name: 'QA Zielrack', roomId: seed.rooms[1] } }); expect(target.ok()).toBe(true);
  const targetId = (await target.json()).id;
  await page.goto('/racks/' + targetId); await page.getByRole('button', { name: 'Einbau hinzufügen', exact: true }).click();
  await form.getByRole('button', { name: 'Vorhandenes Gerät aus Bestand wählen', exact: true }).click();
  await form.getByRole('textbox', { name: 'Bestand durchsuchen', exact: true }).fill('QA Single Server');
  await form.getByRole('button', { name: /^QA Single Server Server \/ Hypervisor/ }).click();
  const placement = page.getByRole('dialog', { name: 'Vorhandenes Gerät zuordnen', exact: true });
  await expect(placement).toContainText('bereits einem anderen Rack');
  await placement.getByRole('combobox', { name: 'Position (HE)', exact: true }).click();
  await page.getByRole('option', { name: 'HE 2', exact: true }).click();
  await placement.getByRole('button', { name: 'Zuordnung speichern', exact: true }).click(); await expect(placement).toBeHidden();
  const devices = await (await page.request.get('/api/devices', { headers })).json();
  const matches = devices.filter((device: { name: string }) => device.name === 'QA Single Server');
  expect(matches).toHaveLength(1); expect(matches[0].id).toBe(saved.id); expect(matches[0].equipmentProfile.rackId).toBe(targetId);
  await page.goto('/devices/' + saved.id); await expect(page.getByRole('link', { name: 'QA Zielrack', exact: true })).toBeVisible();
  await page.goto('/racks/' + seed.rackId); await page.getByRole('button', { name: 'Einbau hinzufügen', exact: true }).click();
  await form.getByRole('button', { name: 'Patchfeld · Kupfer / Glasfaser', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Patchfeld hinzufügen', exact: true });
  await panel.getByRole('button', { name: 'Weiter', exact: true }).click();
  await panel.getByRole('textbox', { name: 'Name', exact: true }).fill('QA Assistent Panel');
  await panel.getByRole('spinbutton', { name: 'Port-Anzahl', exact: true }).fill('2');
  await panel.getByRole('button', { name: 'Weiter', exact: true }).click();
  await panel.getByRole('combobox', { name: 'Position (HE)', exact: true }).click();
  await page.getByRole('option', { name: 'HE 1', exact: true }).click();
  await panel.getByRole('button', { name: 'Weiter', exact: true }).click();
  await panel.getByRole('button', { name: 'Speichern', exact: true }).click(); await expect(panel).toBeHidden();
  await expect(page.getByRole('button', { name: 'Patchfeld QA Assistent Panel öffnen', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Einbau hinzufügen', exact: true }).click();
  await form.getByRole('textbox', { name: 'Gerätetyp suchen', exact: true }).fill('PDU');
  await form.getByRole('button', { name: /^PDU \/ Stromleiste / }).click();
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  await form.getByRole('textbox', { name: 'Bezeichnung', exact: true }).fill('QA PDU Rack draft');
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  await expect(form.getByRole('combobox', { name: 'Einbauart', exact: true })).toHaveText('Seitlich / 0U');
  await expect(form.getByRole('combobox', { name: 'Position (HE)', exact: true })).toHaveCount(0);
  await form.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await page.getByRole('button', { name: 'Verwerfen', exact: true }).click(); await expect(form).toBeHidden();
});

test('patched ports are yellow and switch unlinking preserves the outlet wiring', async ({ page }) => {
  await login(page, undefined, '/switches');
  const auth = await page.request.post('/api/auth/refresh'); expect(auth.ok()).toBe(true);
  const headers = { Authorization: 'Bearer ' + (await auth.json()).accessToken, 'X-Tenant-Id': String(seed.tenantId) };
  const node = await page.request.post('/api/switches', { headers, data: { hostname: 'QA gelber Port', rackId: seed.rackId, portCount: 2 } }); expect(node.ok()).toBe(true);
  const sw = await node.json(), pid = sw.ports[0].id;
  const panel = await page.request.post('/api/patchpanels', { headers, data: { name: 'QA gelbes Patchfeld', rackId: seed.rackId, portCount: 2 } }); expect(panel.ok()).toBe(true);
  const pp = await panel.json(), panelPortId = pp.ports[0].id;
  const outlet = await page.request.post('/api/outlets', { headers, data: { label: 'QA gelbe Dose', roomId: seed.rooms[0] } }); expect(outlet.ok()).toBe(true);
  const oid = (await outlet.json()).id;
  expect((await page.request.patch('/api/ports/' + pid, { headers, data: { patchPanelPortId: panelPortId } })).ok()).toBe(true);
  await page.goto('/switches/' + sw.id);
  const port = page.getByRole('button', { name: /^Port Gi1\/0\/1:/ });
  await expect(port).toHaveCSS('background-color', 'rgb(232, 117, 0)');
  await page.getByText('Farblegende & Erklärung', { exact: true }).click();
  await expect(page.getByRole('list', { name: 'Farblegende', exact: true })).toContainText('Strecke unvollständig');
  await page.getByRole('button', { name: 'Tabelle', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Strecke unvollständig', exact: true })).toHaveCSS('background-color', 'rgb(232, 117, 0)');
  await page.getByRole('button', { name: 'Raster', exact: true }).click();
  await port.click();
  const drawer = page.getByRole('complementary', { name: 'Port Gi1/0/1', exact: true });
  await expect(drawer.getByText('Strecke unvollständig', { exact: true }).first()).toBeVisible();
  await drawer.getByRole('combobox', { name: 'Datendose', exact: true }).fill('QA gelbe Dose');
  await page.getByRole('option', { name: 'QA gelbe Dose', exact: true }).click();
  await drawer.getByRole('button', { name: 'Verbinden', exact: true }).click();
  await expect(drawer.getByRole('link', { name: 'QA gelbe Dose', exact: true })).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Datendose trennen', exact: true })).toHaveCount(0);
  await expect(port).toHaveCSS('background-color', 'rgb(249, 168, 37)');
  const device = await page.request.post('/api/devices', { headers, data: { name: 'QA gelber Port PC', outletId: oid } }); expect(device.ok()).toBe(true);
  const did = (await device.json()).id;
  await page.reload(); await expect(port).toHaveCSS('background-color', 'rgb(46, 125, 50)');
  if (!await drawer.isVisible()) await port.click();
  await drawer.getByRole('button', { name: 'Verbindung zum Patchfeld-Port trennen', exact: true }).click();
  await expect(port).toHaveCSS('background-color', 'rgb(97, 97, 97)');
  const kept = await (await page.request.get('/api/patchpanels/' + pp.id, { headers })).json();
  expect(kept.ports[0].outletId).toBe(oid);
  expect((await (await page.request.get('/api/devices/' + did, { headers })).json()).outletId).toBe(oid);
});

test('touch selection opens without editing and enables search on the next tap', async ({ browser }, testInfo) => {
  test.setTimeout(120000);
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1024, height: 768 } });
  const page = await context.newPage(), errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  try {
    await login(page, undefined, '/switches/' + seed.switchId);
    await page.getByRole('button', { name: /^Port Gi1:/ }).tap();
    const drawer = page.getByRole('complementary', { name: 'Port Gi1', exact: true });
    const select = drawer.getByRole('combobox', { name: 'Patchfeld', exact: true });
    await select.focus(); // An already focused input must still enter browse mode.
    await select.tap();
    await expect(page.getByRole('listbox')).toBeVisible();
    await expect(select).toHaveJSProperty('readOnly', true); await expect(select).toHaveAttribute('inputmode', 'none');
    await page.screenshot({ path: testInfo.outputPath('tablet-selection-without-keyboard.png') });
    await select.tap();
    await expect(select).toHaveJSProperty('readOnly', false); await expect(select).toHaveAttribute('inputmode', 'search');
    await expect(select).toBeFocused();
    await select.fill('QA Patchfeld'); await page.getByRole('option', { name: /^QA Patchfeld/ }).tap();
    await expect(select).toHaveValue('QA Patchfeld');
    await select.tap(); await expect(select).toHaveJSProperty('readOnly', true);
    await page.getByRole('option', { name: /^QA Patchfeld/ }).tap();
    const control = drawer.locator('.MuiAutocomplete-root').filter({ has: page.getByRole('combobox', { name: 'Patchfeld', exact: true }) });
    await control.getByRole('button', { name: 'Auswahl entfernen', exact: true }).tap();
    await expect(select).toHaveValue('');
    await select.tap(); await expect(select).toHaveJSProperty('readOnly', true);
    await page.getByRole('option', { name: /^QA Patchfeld/ }).tap();
    await expect(drawer.getByRole('combobox', { name: 'Patchfeld-Port', exact: true })).toBeVisible();
    await expect(drawer.getByRole('combobox', { name: 'Patchfeld-Port', exact: true })).toHaveValue('');
    await drawer.getByRole('combobox', { name: 'Patchfeld-Port', exact: true }).tap();
    await expect(page.getByRole('listbox')).toBeVisible();
    await expect(drawer.getByRole('combobox', { name: 'Patchfeld-Port', exact: true })).toHaveJSProperty('readOnly', true);
    await page.getByRole('option', { name: /^Port 2/ }).tap();
    await drawer.locator('label').filter({ hasText: 'Patchfeld-Port' }).tap();
    const portSelect = drawer.getByRole('combobox', { name: 'Patchfeld-Port', exact: true });
    await expect(portSelect).toHaveJSProperty('readOnly', true);
    await portSelect.tap(); await expect(portSelect).toHaveJSProperty('readOnly', false);
    await portSelect.fill('Port'); await portSelect.tap();
    await expect(portSelect).toHaveJSProperty('readOnly', false); // Normal caret taps remain editing gestures.
    expect(errors).toEqual([]);
    sessions.set(seed.email, await context.cookies());
  } finally { await context.close().catch(() => undefined); }
});
test('rack photos retain versions, warn about physical changes and support mobile verification', async ({ page, browser }, testInfo) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await login(page, undefined, '/racks');
  const auth = await page.request.post('/api/auth/refresh'); expect(auth.ok()).toBe(true);
  const headers = { Authorization: 'Bearer ' + (await auth.json()).accessToken, 'X-Tenant-Id': String(seed.tenantId) };
  const created = await page.request.post('/api/racks', { headers, data: { name: 'QA Foto Historie' } }); expect(created.ok()).toBe(true);
  const rack = (await created.json()).id;
  const node = await page.request.post('/api/switches', { headers, data: { hostname: 'QA Foto Switch', rackId: rack, rackPosition: 30, portCount: 2 } }); expect(node.ok()).toBe(true);
  const sw = (await node.json()).id;
  const image = { name: 'rack.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64') };
  await page.goto('/racks/' + rack);
  await page.locator('input[aria-label="Rack-Foto auswählen"]').setInputFiles(image);
  const upload = page.getByRole('dialog', { name: 'Rack-Foto hochladen', exact: true });
  await expect(upload.getByRole('checkbox', { name: 'Foto zeigt den aktuellen Rack-Aufbau' })).not.toBeChecked();
  await upload.getByLabel('Aufgenommen am (optional)', { exact: true }).fill('2025-01-02T11:00');
  await upload.getByRole('textbox', { name: 'Kommentar (optional)' }).fill('Vor dem Umbau');
  await upload.getByRole('button', { name: 'Foto speichern', exact: true }).click(); await expect(upload).toBeHidden();
  await expect(page.getByText('Foto aktualisieren', { exact: true })).toBeVisible();
  await expect(page.getByText(/Seit dem angegebenen Aufnahmedatum/)).toBeVisible();
  await page.getByRole('button', { name: 'Foto geprüft', exact: true }).click();
  const verify = page.getByRole('dialog', { name: 'Foto prüfen', exact: true });
  await verify.getByRole('textbox', { name: 'Prüfnotiz (optional)' }).fill('Mit Rack abgeglichen');
  await verify.getByRole('button', { name: 'Als aktuell bestätigen', exact: true }).click(); await expect(verify).toBeHidden();
  await expect(page.getByText('Foto geprüft – aktueller Rack-Aufbau', { exact: true })).toBeVisible();
  expect((await page.request.patch('/api/switches/' + sw, { headers, data: { rackPosition: 31 } })).ok()).toBe(true);
  await page.reload(); await expect(page.getByText('Foto aktualisieren', { exact: true })).toBeVisible();
  await page.getByRole('heading', { name: 'Rack-Foto', exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('rack-photo-warning-desktop.png') });
  await page.getByRole('button', { name: 'Änderungen ansehen', exact: true }).click();
  const changes = page.getByRole('dialog', { name: 'Fotorelevante Rack-Änderungen', exact: true });
  await expect(changes.getByText('Position (HE): 30 → 31', { exact: true })).toBeVisible();
  await changes.getByRole('checkbox', { name: 'Gesamte Rack-Änderungshistorie anzeigen', exact: true }).check();
  await expect(changes.getByText('Netzwerkgerät „QA Foto Switch“ hinzugefügt', { exact: true })).toBeVisible();
  await changes.getByRole('button', { name: 'Schließen', exact: true }).click();
  await page.goto('/racks'); await page.getByRole('searchbox', { name: 'Racks durchsuchen', exact: true }).fill('QA Foto Historie');
  await page.getByRole('switch', { name: 'Fotos aktualisieren / prüfen', exact: true }).check();
  const expand = page.getByRole('button', { name: 'Alle ausklappen', exact: true }); if (await expand.isVisible()) await expand.click();
  await expect(page.getByRole('row').filter({ hasText: 'QA Foto Historie' })).toContainText('Foto aktualisieren');
  await page.reload(); await expect(page.getByRole('switch', { name: 'Fotos aktualisieren / prüfen', exact: true })).toBeChecked();
  await page.goto('/racks/' + rack); await page.setViewportSize({ width: 390, height: 900 });
  await expect(page.getByText('Foto aktualisieren', { exact: true })).toBeVisible();
  await page.getByRole('heading', { name: 'Rack-Foto', exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('rack-photo-warning-mobile.png') });
  await page.locator('input[aria-label="Rack-Foto auswählen"]').setInputFiles(image);
  await upload.getByRole('textbox', { name: 'Kommentar (optional)' }).fill('Nach dem Umbau');
  await upload.getByRole('checkbox', { name: 'Foto zeigt den aktuellen Rack-Aufbau' }).check();
  await upload.getByRole('button', { name: 'Foto speichern', exact: true }).click(); await expect(upload).toBeHidden();
  await expect(page.getByText('Foto geprüft – aktueller Rack-Aufbau', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Fotohistorie', exact: true }).click();
  const history = page.getByRole('dialog', { name: 'Fotohistorie', exact: true });
  await expect(history.getByText('Vor dem Umbau', { exact: true })).toBeVisible(); await expect(history.getByText('Nach dem Umbau', { exact: true })).toBeVisible();
  await expect(history.getByText(/Mit Rack abgeglichen/)).toBeVisible();
  expect(await history.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('rack-photo-history-mobile.png') });
  await history.getByRole('button', { name: 'Foto ansehen', exact: true }).last().click();
  const preview = page.getByRole('dialog', { name: 'Rack-Foto', exact: true });
  await expect(preview.getByRole('img')).toBeVisible();
  await preview.getByRole('button', { name: 'Schließen', exact: true }).click();
  await history.getByRole('button', { name: 'Schließen', exact: true }).click();
  const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
  const readerPage = await context.newPage(); await login(readerPage, seed.readerEmail, '/racks/' + rack);
  await expect(readerPage.getByRole('button', { name: 'Foto geprüft', exact: true })).toHaveCount(0);
  await expect(readerPage.getByRole('button', { name: 'Neues Foto', exact: true })).toHaveCount(0);
  await readerPage.getByRole('button', { name: 'Fotohistorie', exact: true }).click();
  await expect(readerPage.getByRole('dialog', { name: 'Fotohistorie', exact: true }).getByText('Vor dem Umbau', { exact: true })).toBeVisible();
  await context.close();
  await page.getByRole('button', { name: 'Aktuelles Foto entfernen', exact: true }).click();
  const remove = page.getByRole('dialog', { name: 'Aktuelles Foto entfernen', exact: true });
  await remove.getByRole('button', { name: 'Entfernen', exact: true }).click(); await expect(remove).toBeHidden();
  await expect(page.getByText('Kein aktuelles Foto hinterlegt.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Fotohistorie', exact: true }).click();
  await expect(history.getByRole('button', { name: 'Foto ansehen', exact: true })).toHaveCount(2);
  await history.getByRole('button', { name: 'Schließen', exact: true }).click();
  await page.locator('input[aria-label="Rack-Foto auswählen"]').setInputFiles(image);
  await upload.getByRole('button', { name: 'Foto speichern', exact: true }).click(); await expect(upload).toBeHidden();
  await expect(page.getByText('Aktualität ungeprüft.', { exact: false })).toBeVisible();
  expect((await page.request.patch('/api/switches/' + sw, { headers, data: { rackPosition: 32 } })).ok()).toBe(true);
  await page.reload(); await expect(page.getByText(/Seit dem Foto-Upload/)).toBeVisible();
  expect(errors).toEqual([]);
});
test.afterEach(async ({ page }) => {
  const account = accounts.get(page.context());
  if (account) sessions.set(account, await page.context().cookies());
});
async function login(page: Page, email?: string, target = '/') {
  const account = email ?? seed.email;
  accounts.set(page.context(), account);
  const cookies = sessions.get(account);
  if (cookies) {
    await page.context().addCookies(cookies); await page.goto(target);
  } else {
    await page.goto('/login?returnTo=' + encodeURIComponent(target));
    await page.getByRole('textbox', { name: 'E-Mail', exact: true }).fill(account);
    await page.locator('#login-password').fill('Review123!');
    await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  }
  await expect(page).not.toHaveURL(/\/login/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  sessions.set(account, await page.context().cookies());
}
test('login restores a protected link and survives reload', async ({ page }) => {
  await login(page, undefined, '/devices/' + seed.deviceId); await expect(page.getByRole('heading', { name: 'QA PC', level: 1, exact: true })).toBeVisible();
  await page.reload(); await expect(page.getByRole('heading', { name: 'QA PC', level: 1, exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('nv_access'))).toBeNull();
});

test('device creation from an outlet preserves its room and connection', async ({ page }) => {
  await login(page, undefined, '/outlets/' + seed.newOutletId);
  await page.getByRole('link', { name: 'Gerät anlegen', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Gerät hinzufügen', exact: true });
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  await form.getByRole('textbox', { name: 'Name', exact: true }).fill('QA Dose PC');
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  await expect(form.getByRole('button', { name: 'Datendose', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(form.getByRole('combobox', { name: 'Datendose', exact: true })).toHaveValue('QA freie Dose');
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  await form.getByRole('button', { name: 'Speichern', exact: true }).click(); await expect(form).toBeHidden();
  await page.goto('/outlets/' + seed.newOutletId);
  await expect(page.getByRole('link', { name: 'QA Dose PC', exact: true })).toBeVisible();
});

test('clearing a wrong outlet through X preserves the room and works across grouping modes', async ({ page }) => {
  await login(page, undefined, '/devices');
  await page.goto('/devices?roomId=' + seed.rooms[0]);
  const form = page.getByRole('dialog', { name: 'Gerät hinzufügen', exact: true });
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  await form.getByRole('textbox', { name: 'Name', exact: true }).fill('QA Dose Auswahl');
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  await form.getByRole('button', { name: 'Datendose', exact: true }).click();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const select = form.getByRole('combobox', { name: 'Datendose', exact: true });
    const toggle = form.getByRole('switch', { name: 'Freie Datendosen außerhalb des Raums anzeigen', exact: true });
    await toggle.check(); await select.click();
    await page.getByRole('option', { name: /^QA externe freie Dose/ }).click();
    await toggle.uncheck();
    await expect(select).toHaveValue('QA externe freie Dose');
    await select.focus();
    await form.getByRole('button', { name: 'Auswahl entfernen', exact: true }).click();
    await expect(select).toHaveValue('');
    await expect(form).toBeVisible();
    await expect(form.getByRole('combobox', { name: 'Gebäude', exact: true })).toContainText('Haus A');
    await toggle.check(); await select.click();
    await page.getByRole('option', { name: /^QA externe freie Dose/ }).click();
    await form.getByRole('button', { name: 'Auswahl entfernen', exact: true }).click();
    await expect(select).toHaveValue(''); await toggle.uncheck();
    await expect(page.getByText("Cannot read properties of undefined", { exact: false })).toHaveCount(0);
  }
});

test('shared outlet indicators, filter and grouped devices agree across all overview contexts', async ({ page }, testInfo) => {
  await login(page, undefined, '/outlets');
  const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: 'QA geteilte Dose', exact: true }) });
  await row.getByRole('button', { name: /^Datendose QA geteilte Dose: 2 Geräte · geteilt/ }).click();
  const popup = page.getByRole('dialog', { name: 'Geräte an Datendose QA geteilte Dose', exact: true });
  await expect(popup.getByRole('link', { name: /^QA geteilter PC/ })).toBeVisible();
  await expect(popup.getByRole('link', { name: /^QA geteiltes Telefon/ })).toBeVisible();
  await popup.press('Escape');
  const filter = page.getByRole('button', { name: 'Nur mehrfach belegte (1)', exact: true });
  await filter.click(); await expect(filter).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('link', { name: 'QA freie Dose', exact: true })).toHaveCount(0);
  await page.reload(); await expect(filter).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Aktuelle Filter als Ansicht speichern', exact: true }).click();
  const viewDialog = page.getByRole('dialog');
  await viewDialog.getByRole('textbox', { name: 'Name', exact: true }).fill('QA Mehrfachbelegung');
  await viewDialog.getByRole('button', { name: 'Speichern', exact: true }).click(); await expect(viewDialog).toBeHidden();
  await filter.click(); await expect(filter).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('combobox', { name: 'Ansicht', exact: true }).click();
  await page.getByRole('option', { name: 'QA Mehrfachbelegung', exact: true }).click();
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/devices');
  const deviceRow = page.getByRole('row').filter({ has: page.getByRole('link', { name: 'QA geteilter PC', exact: true }) });
  await expect(deviceRow.getByRole('button', { name: /^Datendose QA geteilte Dose: geteilt · 2/ })).toBeVisible();
  await page.goto('/rooms/' + seed.rooms[0]);
  await page.getByRole('region', { name: 'Datendosen', exact: true }).getByRole('button', { name: /^Datendose QA geteilte Dose: 2 Geräte · geteilt/ }).click();
  await expect(popup.getByRole('link', { name: /^QA geteiltes Telefon/ })).toBeVisible(); await popup.press('Escape');
  await page.goto('/outlets/' + seed.sharedOutletId);
  await expect(page.getByRole('button', { name: /^Datendose QA geteilte Dose: 2 Geräte · geteilt/ })).toBeVisible();
  const group = page.getByRole('list', { name: 'Gemeinsam an Datendose QA geteilte Dose', exact: true });
  await expect(group.getByRole('link')).toHaveCount(2);
  await expect(group.getByRole('link', { name: /^QA geteiltes Telefon/ })).toBeVisible();
  await page.goto('/devices/' + seed.sharedDeviceId); await expect(group.getByRole('link')).toHaveCount(2);
  await page.goto('/patchpanels/' + seed.panelId);
  await page.getByRole('button', { name: /^Port 3:.*2 Geräte, geteilte Datendose/ }).click();
  await expect(page.getByRole('button', { name: /^Datendose QA geteilte Dose: 2 Geräte · geteilt/ })).toBeVisible();
  await expect(group.getByRole('link')).toHaveCount(2);
  await page.goto('/switches/' + seed.switchId);
  const sharedTile = page.getByRole('button', { name: /^Port Gi3:.*2 Geräte, geteilte Datendose/ });
  await expect(sharedTile).toBeVisible();
  const labelBounds = (await sharedTile.locator('span[aria-hidden]').filter({ hasText: /^3$/ }).boundingBox())!;
  const countBounds = (await sharedTile.locator('span[aria-hidden]').filter({ hasText: /^2$/ }).boundingBox())!;
  expect(labelBounds.x < countBounds.x + countBounds.width && labelBounds.x + labelBounds.width > countBounds.x &&
    labelBounds.y < countBounds.y + countBounds.height && labelBounds.y + labelBounds.height > countBounds.y).toBe(false);
  await page.screenshot({ path: testInfo.outputPath('shared-port-grid.png'), fullPage: true, animations: 'disabled' });
  await sharedTile.click();
  await expect(page.getByRole('button', { name: /^Datendose QA geteilte Dose: 2 Geräte · geteilt/ })).toBeVisible();
  await expect(group.getByRole('link')).toHaveCount(2);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: /^Datendose QA geteilte Dose: 2 Geräte · geteilt/ }).click();
  await expect(popup.getByRole('link', { name: /^QA geteilter PC/ })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('shared-outlet-mobile.png'), fullPage: true, animations: 'disabled' });
});

test('external free outlet selection preserves the device room and survives editing', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, undefined, '/devices');
  await page.goto('/devices?roomId=' + seed.rooms[0]);
  const form = page.getByRole('dialog', { name: 'Gerät hinzufügen', exact: true });
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  await form.getByRole('textbox', { name: 'Name', exact: true }).fill('QA Raumübergreifender PC');
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  await form.getByRole('button', { name: 'Datendose', exact: true }).click();
  const toggle = form.getByRole('switch', { name: 'Freie Datendosen außerhalb des Raums anzeigen', exact: true });
  const select = form.getByRole('combobox', { name: 'Datendose', exact: true });
  await expect(toggle).not.toBeChecked();
  await select.click();
  await expect(page.getByRole('option', { name: /^QA externe freie Dose/ })).toHaveCount(0);
  await select.press('Escape');
  await toggle.check();
  await select.click();
  await expect(page.getByRole('option', { name: /^QA externe freie Dose/ })).toContainText('QA Site / Haus B / EG / Raum 01');
  await expect(page.getByRole('option', { name: /^QA externe belegte Dose/ })).toHaveCount(0);
  await expect(page.getByRole('option', { name: /^QA externe defekte Dose/ })).toHaveCount(0);
  await expect(page.getByRole('option', { name: /^QA mandantenfremde Dose/ })).toHaveCount(0);
  await page.getByRole('option', { name: /^QA externe freie Dose/ }).click();
  await expect(form.getByRole('combobox', { name: 'Gebäude', exact: true })).toContainText('Haus A');
  await expect(form.getByText('Das Gerät bleibt im gewählten Raum.', { exact: false })).toBeVisible();
  await toggle.uncheck(); await expect(select).toHaveValue('QA externe freie Dose');
  await page.screenshot({ path: testInfo.outputPath('device-external-outlet-mobile.png'), fullPage: true });
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  const responsePromise = page.waitForResponse(response => response.url().endsWith('/api/devices') && response.request().method() === 'POST');
  await form.getByRole('button', { name: 'Speichern', exact: true }).click();
  const response = await responsePromise; expect(response.status()).toBe(201);
  const saved = await response.json(); expect(saved.roomId).toBe(seed.rooms[0]); expect(saved.outletId).toBe(seed.externalOutletId);
  await expect(form).toBeHidden();
  await page.goto('/devices/' + saved.id);
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Gerät bearbeiten', exact: true });
  await expect(edit.getByRole('switch', { name: 'Freie Datendosen außerhalb des Raums anzeigen', exact: true })).not.toBeChecked();
  await expect(edit.getByRole('combobox', { name: 'Datendose', exact: true })).toHaveValue('QA externe freie Dose');
  await expect(edit.getByRole('combobox', { name: 'Gebäude', exact: true })).toContainText('Haus A');
  await edit.getByRole('textbox', { name: 'Name', exact: true }).fill('QA Raumübergreifender PC bearbeitet');
  const updatePromise = page.waitForResponse(response => response.url().endsWith('/api/devices/' + saved.id) && response.request().method() === 'PATCH');
  await edit.getByRole('button', { name: 'Speichern', exact: true }).click();
  const updatedResponse = await updatePromise; expect(updatedResponse.status()).toBe(200);
  const updated = await updatedResponse.json(); expect(updated.roomId).toBe(seed.rooms[0]); expect(updated.outletId).toBe(seed.externalOutletId);
  await expect(edit).toBeHidden();
});

test('patch panel switch selection contains only nodes from its own rack', async ({ page }) => {
  await login(page, undefined, '/patchpanels/' + seed.panelId);
  await page.getByRole('button', { name: /^Port 2:/ }).click();
  await page.getByRole('combobox', { name: 'Switch', exact: true }).click();
  await expect(page.getByRole('option', { name: /^QA Switch anderes Rack/ })).toHaveCount(0);
  await page.getByRole('option', { name: /^QA Switch(?! anderes)/ }).click();
  await page.getByRole('combobox', { name: 'Freier Switch-Port', exact: true }).click();
  await page.getByRole('option', { name: /^Gi2/ }).click();
  await page.getByRole('button', { name: 'Verbinden', exact: true }).first().click();
  await expect(page.getByRole('link', { name: 'QA Switch Gi2', exact: true })).toBeVisible();
});

test('a temporary refresh failure allows retry without losing the browser session', async ({ page }) => {
  await page.context().addCookies(sessions.get(seed.email)!); accounts.set(page.context(), seed.email);
  await page.route('**/api/auth/refresh', route => route.fulfill({ status: 503, json: { message: 'Temporary test failure' } }), { times: 1 });
  await page.goto('/devices');
  await expect(page.getByText('Die Sitzung konnte wegen eines Verbindungs- oder Serverfehlers nicht geladen werden.', { exact: false })).toBeVisible();
  await expect(page).toHaveURL(/\/devices(?:\?|$)/);
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Endgeräte', level: 1, exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/devices(?:\?|$)/);
});

test('system update labels show version changes and preserve truthful legacy fallbacks', async ({page}) => {
  const entries = [
    {id:9001,objectType:'SystemUpdate',objectId:'qa-update-job',action:'UPDATE',createdAt:'2026-10-14T08:00:00Z',newValue:{fromVersion:'1.60.0',toVersion:'1.60.1'},user:{name:'QA Admin'}},
    {id:9002,objectType:'SystemUpdate',objectId:'qa-old-job',action:'UPDATE',createdAt:'2026-10-14T07:00:00Z',newValue:{version:'1.59.1'},user:{name:'QA Admin'}},
  ];
  expect(systemUpdateLabel({objectType:'SystemUpdate',newValue:{job:{fromVersion:'v1.60.1',toVersion:'1.61.0'}}})).toBe('Update von Version 1.60.1 → Version 1.61.0');
  expect(systemUpdateLabel({objectType:'SystemUpdate',newValue:{version:17}})).toBe('Systemupdate');
  expect(systemUpdateLabel({objectType:'Devices',newValue:{version:'1.60.1'}})).toBeUndefined();
  await page.route('**/api/dashboard',async route=> {
    const response = await route.fetch();
    await route.fulfill({response,json:{...await response.json(),recentChanges:entries}});
  });
  await page.route('**/api/audit?*',route=>route.fulfill({json:entries}));
  await login(page);
  await expect(page.getByRole('list',{name:'Letzte Änderungen'})).toContainText('Update von Version 1.60.0 → Version 1.60.1');
  await expect(page.getByRole('list',{name:'Letzte Änderungen'})).toContainText('Update auf Version 1.59.1');
  await expect(page.getByText(/SystemUpdate #qa-/)).toHaveCount(0);
  await page.goto('/changes');
  await expect(page.getByText('Update von Version 1.60.0 → Version 1.60.1',{exact:true})).toBeVisible();
  await expect(page.getByText('Update auf Version 1.59.1',{exact:true})).toBeVisible();
});

test('room grouping keeps duplicate names separate and preserves sorting inside rooms', () => {
  const room = (id:number,name:string) => ({id,name,floor:{id:7,name:'EG',level:0,building:{name:'Haus',site:{id:3,name:'Standort',sortOrder:0}}}}) as Room;
  const first = room(1,'Raum 10'), second=room(2,'Raum 2'), duplicate=room(3,'Raum 2');
  const groups=groupBySiteThenFloorThenRoom([{id:4,room:first},{id:3,room:second},{id:2,room:duplicate},{id:1,room:second},{id:0,room:null}],item=>item.room);
  expect(groups[0].floors[0].rooms.map(r=>r.label)).toEqual(['Raum 2','Raum 2','Raum 10']);
  expect(new Set(groups[0].floors[0].rooms.map(r=>r.key)).size).toBe(3);
  expect(groups[0].floors[0].rooms[0].items.map(item=>item.id)).toEqual([3,1]);
  expect(groups[1].floors[0].rooms[0].label).toBe('Nicht zugeordnet');
  expect(groupBySiteThenFloorThenRoom([{room:first},{room:second}],item=>item.room,'desc')[0].floors[0].rooms.map(r=>r.label)).toEqual(['Raum 10','Raum 2']);
});

test('outlets collapse by room, preserve collapsed rooms and reopen every level', async ({page},testInfo) => {
  await page.setViewportSize({width:1440,height:1000});
  await login(page,undefined,'/outlets');
  const second = page.getByRole('button',{name:/^Raum Raum 02, 1 Einträge,/});
  const outlet = page.getByRole('link',{name:'QA Raum 02 Dose',exact:true});
  await expect(second).toHaveAttribute('aria-expanded','true');
  await expect(outlet).toBeVisible();
  await second.focus(); await page.keyboard.press('Enter');
  await expect(second).toHaveAttribute('aria-expanded','false');
  await expect(outlet).toHaveCount(0);
  await expect(page.getByRole('link',{name:'QA Dose',exact:true})).toBeVisible();
  await page.reload(); await expect(second).toHaveAttribute('aria-expanded','false');
  const floor=page.getByRole('button',{name:/^Etage Haus A · EG,/});
  await floor.click(); await expect(second).toHaveCount(0); await floor.click();
  await expect(second).toHaveAttribute('aria-expanded','false');
  await page.getByRole('button',{name:'Alle ausklappen',exact:true}).click(); await expect(outlet).toBeVisible();
  await page.getByRole('button',{name:'Alle einklappen',exact:true}).click(); await expect(second).toHaveCount(0);
  await page.getByRole('button',{name:'Alle ausklappen',exact:true}).click(); await expect(outlet).toBeVisible();
  await page.getByRole('searchbox',{name:'Datendosen durchsuchen',exact:true}).fill('QA Raum 02 Dose');
  await expect(page.getByRole('button',{name:/^Raum Raum 01,/})).toHaveCount(0);
  await expect(second).toHaveAttribute('aria-expanded','true');
  await page.getByRole('searchbox',{name:'Datendosen durchsuchen',exact:true}).fill('');
  await page.getByRole('button',{name:'Raum aufsteigend sortieren',exact:true}).click();
  await page.getByRole('button',{name:'Raum absteigend sortieren',exact:true}).click();
  await expect(page.getByRole('button',{name:/^Raum Raum 0[12],/}).first()).toContainText('Raum 02');
  await page.screenshot({path:testInfo.outputPath('outlets-room-groups.png'),fullPage:true});
  await page.getByRole('button',{name:'Zu Dark Mode wechseln',exact:true}).click();
  await page.setViewportSize({width:375,height:900});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
  await expect(second).toBeVisible();
});

test('floor plans render PDF pages, save room areas, protect drafts and return from rooms', async ({ page }, testInfo) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await login(page, undefined, '/rooms/' + seed.rooms[0]);
  await page.getByRole('link', { name: 'Im Etagenplan anzeigen', exact: true }).click();
  await expect(page.getByText('Noch kein Etagenplan für EG', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Plan hochladen', exact: true }).first().click();
  const pdf = await new Promise<Buffer>(resolve => {
    const doc = new PDFDocument({ size: [600, 400] }), parts: Buffer[] = [];
    doc.on('data', b => parts.push(b)); doc.on('end', () => resolve(Buffer.concat(parts)));
    doc.fontSize(24).text('Ground floor', 40, 30); doc.rect(40, 80, 200, 200).stroke();
    doc.addPage(); doc.text('Second plan page', 40, 30); doc.rect(40, 80, 240, 160).stroke(); doc.end();
  });
  const dialog = page.getByRole('dialog', { name: 'Gebäudeplan hochladen', exact: true });
  await dialog.locator('input[type=file]').setInputFiles({ name: 'Building.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(dialog.getByRole('img', { name: 'Vorschau, Seite 1', exact: true })).toBeVisible();
  await dialog.getByRole('spinbutton', { name: 'PDF-Seite', exact: true }).fill('2');
  await expect(dialog.getByRole('img', { name: 'Vorschau, Seite 2', exact: true })).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Planbezeichnung', exact: true }).fill('QA Gebäudeplan');
  await dialog.getByRole('button', { name: 'Plan speichern & Räume zuordnen', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Fläche hinzufügen', exact: true })).toBeVisible();
  const image = page.getByRole('img', { name: 'Etagenplan QA Gebäudeplan', exact: true });
  await expect(image).toBeVisible();
  const bounds = (await image.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width * .1, bounds.y + bounds.height * .2); await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * .45, bounds.y + bounds.height * .6, { steps: 8 }); await page.mouse.up();
  await page.getByRole('button', { name: 'Fläche hinzufügen', exact: true }).click();
  await page.getByRole('button', { name: 'Bearbeitung beenden', exact: true }).click();
  const warning = page.getByRole('dialog', { name: 'Ungespeicherte Änderungen' });
  await expect(warning).toContainText('Raumflächen'); await warning.getByRole('button', { name: 'Weiterbearbeiten', exact: true }).click();
  await page.getByRole('button', { name: 'Zuordnungen speichern', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Fertig', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Raum dieser Etage', exact: true }).click();
  await expect(page.getByRole('option', { name: /Raum 01 · zugeordnet \(1 Teilflächen\)/ })).toBeVisible();
  await page.keyboard.press('Escape');
  // Selecting an existing area with the mouse must still work in drawing mode.
  await page.getByRole('button', { name: 'Raum Raum 01 auswählen', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Teilfläche bearbeiten', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Teilflächen bearbeiten', exact: true }).click();
  await page.getByRole('button', { name: 'Raum Raum 01 auswählen', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Teilfläche aktualisieren', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Teilfläche entfernen', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Raum dieser Etage', exact: true })).toContainText('noch nicht zugeordnet');
  await page.getByRole('button', { name: 'Letzte Änderung zurück', exact: true }).click();
  await page.getByRole('button', { name: 'Raumfläche erweitern', exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Links (%)', exact: true }).fill('10');
  await page.getByRole('spinbutton', { name: 'Oben (%)', exact: true }).fill('50');
  await page.getByRole('spinbutton', { name: 'Breite (%)', exact: true }).fill('60');
  await page.getByRole('spinbutton', { name: 'Höhe (%)', exact: true }).fill('20');
  await expect(page.getByRole('button', { name: 'Raum Raum 01 auswählen', exact: true })).toHaveCount(1);
  await expect(page.getByText('Raum 01', { exact: true })).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('floor-plan-live-extension.png'), fullPage: true });
  await page.getByRole('button', { name: 'Erweiterung übernehmen', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Raum dieser Etage', exact: true })).toContainText('2 Teilflächen');
  await image.scrollIntoViewIfNeeded();
  const currentBounds = (await image.boundingBox())!;
  await page.mouse.move(currentBounds.x + currentBounds.width * .45 + 4, currentBounds.y + currentBounds.height * .3); await page.mouse.down();
  await page.mouse.move(currentBounds.x + currentBounds.width * .65, currentBounds.y + currentBounds.height * .45, { steps: 8 }); await page.mouse.up();
  await expect(page.getByRole('spinbutton', { name: 'Links (%)', exact: true })).toHaveValue('45');
  await expect(page.getByText('Getrennte Bereiche bei', { exact: false })).toHaveCount(0);
  await page.getByRole('button', { name: 'Flächenentwurf verwerfen', exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Links (%)', exact: true }).fill('80');
  await page.getByRole('spinbutton', { name: 'Oben (%)', exact: true }).fill('10');
  await page.getByRole('spinbutton', { name: 'Breite (%)', exact: true }).fill('10');
  await page.getByRole('spinbutton', { name: 'Höhe (%)', exact: true }).fill('10');
  await expect(page.getByText('Getrennte Bereiche bei', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Flächenentwurf verwerfen', exact: true }).click();
  await page.getByRole('button', { name: 'Fertig', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Räume zuordnen', exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Raum Raum 01 auswählen', exact: true }).focus(); await page.keyboard.press('Enter');
  expect(await page.getByRole('button', { name: 'Raum Raum 01 auswählen', exact: true }).evaluate(el => getComputedStyle(el).stroke)).toBe('none');
  await page.getByRole('link', { name: 'Raumübersicht öffnen', exact: true }).click();
  await expect(page).toHaveURL(/\/rooms\/\d+\?planId=\d+/);
  await page.getByRole('link', { name: 'Zurück zum Etagenplan', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Raum Raum 01 auswählen', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const mappedPlanUrl = page.url();
  const mappedPlanParams = new URL(mappedPlanUrl).searchParams;
  const expectMappedPlan = async () => {
    await expect(page).toHaveURL(url => url.pathname === new URL(mappedPlanUrl).pathname && ['floorId', 'planId', 'roomId'].every(key => url.searchParams.get(key) === mappedPlanParams.get(key)));
  };
  await page.goto('/outlets/' + seed.outletId);
  await expect(page.getByRole('img', { name: /Raum Raum 01 hervorgehoben/ })).toBeVisible();
  await page.getByRole('link', { name: 'Raum im Etagenplan öffnen', exact: true }).click();
  await expectMappedPlan();
  const download = page.waitForEvent('download'); await page.getByRole('button', { name: 'Original herunterladen', exact: true }).click();
  const file = await download; expect(file.suggestedFilename()).toBe('Building.pdf'); expect(readFileSync((await file.path())!)).toEqual(pdf);
  await page.getByRole('button', { name: 'Plan vergrößern', exact: true }).click();
  await expect(page.getByText('125%', { exact: true })).toBeVisible();
  const shrink = page.getByRole('button', { name: 'Plan verkleinern', exact: true });
  await shrink.click(); await shrink.click();
  await expect(page.getByText('75%', { exact: true })).toBeVisible();
  await page.reload(); await expect(page.getByText('75%', { exact: true })).toBeVisible();
  const firstPlanUrl = page.url();
  await page.getByRole('button', { name: 'Plan hochladen', exact: true }).first().click();
  await dialog.locator('input[type=file]').setInputFiles({ name: 'Second-plan.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(dialog.getByRole('img', { name: 'Vorschau, Seite 1', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Plan speichern & Räume zuordnen', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('100%', { exact: true })).toBeVisible();
  await shrink.click(); await shrink.click(); await shrink.click();
  await expect(page.getByText('25%', { exact: true })).toBeVisible(); await expect(shrink).toBeDisabled();
  const secondPlanUrl = page.url();
  await page.goto('/outlets/' + seed.outletId);
  await expect(page.getByText('Älterer Planstand:', { exact: false })).toBeVisible();
  await page.getByRole('link', { name: 'Raum im Etagenplan öffnen', exact: true }).click();
  await expectMappedPlan();
  await page.goto(firstPlanUrl); await expect(page.getByText('75%', { exact: true })).toBeVisible();
  await page.goto(secondPlanUrl); await expect(page.getByText('25%', { exact: true })).toBeVisible();
  // A fresh login resets session filters but must keep each plan's zoom.
  await page.getByRole('button', { name: 'Abmelden', exact: true }).click();
  await expect(page).toHaveURL(/\/login/);
  sessions.delete(seed.email); await login(page, undefined, firstPlanUrl);
  await page.goto(firstPlanUrl);
  await expect(page.getByText('75%', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Einpassen', exact: true }).click();
  await page.reload(); await expect(page.getByText('100%', { exact: true })).toBeVisible();
  for (const width of [320, 375, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    if (width === 375 || width === 1440) await page.screenshot({ path: testInfo.outputPath('floor-plan-' + width + '.png'), fullPage: true });
  }
  expect(errors).toEqual([]);
});

test('merged room shapes preserve L corners and courtyard holes without inner walls', async ({ page }) => {
  const shape = roomShape([{ x: .1, y: .1, width: .2, height: .5 }, { x: .1, y: .4, width: .5, height: .2 }]);
  const ring = roomShape([{ x: .1, y: .1, width: .8, height: .2 }, { x: .1, y: .7, width: .8, height: .2 }, { x: .1, y: .1, width: .2, height: .8 }, { x: .7, y: .1, width: .2, height: .8 }]);
  const result = await page.evaluate(({ shape, ring }) => {
    const context = document.createElement('canvas').getContext('2d')!;
    const l = new Path2D(shape.fill), edge = new Path2D(shape.outline), hole = new Path2D(ring.fill);
    context.lineWidth = 2;
    return { leg: context.isPointInPath(l, 200, 200), foot: context.isPointInPath(l, 500, 500), absent: context.isPointInPath(l, 500, 200), internal: context.isPointInStroke(edge, 300, 500), external: context.isPointInStroke(edge, 300, 200), hole: context.isPointInPath(hole, 500, 500), rim: context.isPointInPath(hole, 200, 500) };
  }, { shape, ring });
  expect(result).toEqual({ leg: true, foot: true, absent: false, internal: false, external: true, hole: false, rim: true });
});
test('room extensions snap nearby edges without bridging gaps or collapsing thin areas', () => {
  const base = { x: .1, y: .1, width: .3, height: .3 };
  const near = { x: .405, y: .2, width: .2, height: .1 };
  const snapped = snapRoomRect(near, [base], { x: .01, y: .01 });
  expect(snapped.x).toBeCloseTo(.4);
  expect(snapped.width).toBeCloseTo(.205);
  expect(roomComponentCount([base, near])).toBe(2);
  expect(roomComponentCount([base, snapped])).toBe(1);
  const remote = { ...near, y: .8 };
  expect(snapRoomRect(remote, [base], { x: .01, y: .01 })).toEqual(remote);
  expect(roomComponentCount([base, { x: .4, y: .4, width: .1, height: .1 }])).toBe(2);
  const thin = { x: .399, y: .2, width: .002, height: .1 };
  const preserved = snapRoomRect(thin, [base], { x: .01, y: .01 });
  expect(preserved.width).toBeCloseTo(.002);
  expect(preserved.x).toBeCloseTo(.399);
  expect(roomComponentCount([])).toBe(0);
});

test('two tabs keep separate tenant headers and lists', async ({ page, context }) => {
  await login(page, undefined, '/devices');
  const second = await context.newPage(); await second.goto('/devices'); await expect(second.getByRole('heading', { name: 'Endgeräte', exact: true })).toBeVisible();
  await second.getByRole('combobox', { name: 'Mandant', exact: true }).click(); await second.getByRole('option', { name: seed.otherTenantName, exact: true }).click();
  await expect(second.getByText('Other tenant device', { exact: true })).toBeVisible();
  await second.reload(); await expect(second.getByText('Other tenant device', { exact: true })).toBeVisible();
  const headers: string[] = []; page.on('request', req => { if (req.url().includes('/api/devices')) headers.push(req.headers()['x-tenant-id']); });
  await page.reload(); await expect(page.getByText('QA PC', { exact: true }).first()).toBeVisible();
  expect(headers).toContain(String(seed.tenantId)); expect(headers).not.toContain(String(seed.otherTenantId));
});
test('nested dialog cancellation protects only its owner and keeps the outer draft', async ({ page }) => {
  await login(page, undefined, '/devices/' + seed.deviceId); await page.getByRole('button', { name: 'Bearbeiten', exact: true }).first().click();
  const outer = page.getByRole('dialog', { name: 'Gerät bearbeiten', exact: true }); await outer.getByRole('textbox', { name: 'Name', exact: true }).fill('Outer draft');
  await outer.getByRole('button', { name: 'Raum anlegen', exact: true }).click();
  const inner = page.getByRole('dialog', { name: 'Raum anlegen', exact: true }); await inner.getByRole('textbox', { name: 'Raumname', exact: true }).fill('Inner draft'); await inner.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  const warning = page.getByRole('dialog', { name: 'Ungespeicherte Änderungen' }); await expect(warning).toContainText('Raum anlegen'); await expect(warning).not.toContainText('Gerät bearbeiten'); await warning.getByRole('button', { name: 'Verwerfen', exact: true }).click();
  await expect(outer.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Outer draft'); await outer.getByRole('button', { name: 'Abbrechen', exact: true }).click(); await warning.getByRole('button', { name: 'Weiterbearbeiten', exact: true }).click(); await expect(outer).toBeVisible();
  await outer.getByRole('button', { name: 'Abbrechen', exact: true }).click(); await warning.getByRole('button', { name: 'Verwerfen', exact: true }).click();
});
test('storage failures preserve filter input and table configuration', async ({ page }) => {
  await page.addInitScript(() => { Storage.prototype.getItem = () => { throw new Error('storage blocked'); }; Storage.prototype.setItem = () => { throw new Error('storage blocked'); }; });
  await login(page, undefined, '/devices');
  const search = page.getByRole('searchbox', { name: /Suchen|Suche|Suchtext/i }).first(); await search.fill('no-such-device'); await expect(search).toHaveValue('no-such-device'); await search.fill('');
  await page.getByRole('button', { name: 'Spalten und Ansicht', exact: true }).click(); const dialog = page.getByRole('dialog', { name: 'Spalten und Ansicht' }); await expect(dialog.getByRole('checkbox', { name: /Name anzeigen/ })).toBeDisabled(); await dialog.getByRole('checkbox', { name: 'Typ anzeigen', exact: true }).uncheck(); await dialog.getByRole('button', { name: 'Schließen', exact: true }).click(); await expect(page.getByRole('columnheader', { name: 'Typ', exact: true })).toHaveCount(0);
});
test('walkthrough saves progress when editing a position and resumes it', async ({ page }) => {
  await login(page, undefined, '/rooms/' + seed.rooms[0]); await page.getByRole('button', { name: 'Begehung starten', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Datendose QA Dose', exact: true }).check(); await page.getByLabel('Notiz zu Datendose QA Dose', { exact: true }).fill('Checked label');
  await page.getByRole('button', { name: 'Zwischenstand sichern', exact: true }).click();
  await page.getByRole('link', { name: 'Anschluss / Gerät bearbeiten', exact: true }).first().click(); await expect(page).toHaveURL(/\/outlets\//);
  await page.getByRole('link', { name: /Zurück zum Arbeitsablauf/ }).click();
  await expect(page.getByRole('checkbox', { name: 'Datendose QA Dose', exact: true })).toBeChecked(); await expect(page.getByLabel('Notiz zu Datendose QA Dose', { exact: true })).toHaveValue('Checked label');
});
test('prepared offline view loads without a network and keeps local notes', async ({ page, context }) => {
  await login(page, undefined, '/rooms/' + seed.rooms[0]); await page.getByRole('button', { name: 'Für Offline-Begehung vorbereiten', exact: true }).click(); await expect(page.getByText('Offline-Kopie auf diesem Gerät vorbereitet.', { exact: false })).toBeVisible();
  await page.getByRole('link', { name: 'Offline-Ansicht öffnen', exact: true }).click(); await expect(page.getByRole('heading', { name: 'Offline-Raumbegehung', exact: true })).toBeVisible();
  await context.setOffline(true); await page.reload(); await expect(page.getByRole('heading', { name: 'Offline-Raumbegehung', exact: true })).toBeVisible(); await page.getByLabel('Notiz zu Datendose QA Dose', { exact: true }).fill('Offline note'); await page.reload(); await expect(page.getByLabel('Notiz zu Datendose QA Dose', { exact: true })).toHaveValue('Offline note'); await context.setOffline(false);
});
test('all major menus render at the requested screen widths; export remains accessible', async ({ page }, testInfo) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await login(page, undefined, '/racks/' + seed.rackId);
  for (const width of [320, 375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 }); await expect(page.getByRole('heading', { name: 'QA Rack', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    if (width < 900) { await page.getByRole('button', { name: 'Weitere Aktionen', exact: true }).click(); await expect(page.getByRole('menuitem', { name: 'Inventardaten exportieren …', exact: true })).toBeVisible(); await page.keyboard.press('Escape'); }
    if (width === 375 || width === 1440) await page.screenshot({ path: testInfo.outputPath('rack-' + width + '.png'), fullPage: true });
  }
  await page.getByRole('button', { name: 'Inventardaten exportieren …', exact: true }).click(); const exportDialog = page.getByRole('dialog', { name: 'Inventardaten exportieren', exact: true }); await exportDialog.getByRole('combobox', { name: 'Dateiformat', exact: true }).click(); await page.getByRole('option', { name: 'CSV', exact: true }).click(); const downloaded = page.waitForEvent('download'); await exportDialog.getByRole('button', { name: 'Export herunterladen', exact: true }).click(); expect((await downloaded).suggestedFilename()).toContain('.csv');
  const routes = ['/sites', '/racks', '/switches', '/switches/' + seed.switchId, '/patchpanels', '/patchpanels/' + seed.panelId, '/patchplans', '/outlets', '/outlets/' + seed.outletId, '/devices', '/vlans', '/ipam', '/topology?view=graph', '/documentation', '/consistency', '/changes', '/search', '/scan', '/release-notes', '/settings', ...['users', 'tenants', 'snmp', 'integrations', 'backup', 'audit', 'operations', 'updates'].map(tab => '/settings?tab=' + tab)];
  for (const path of routes) {
    await page.goto(path); await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('main .MuiSkeleton-root')).toHaveCount(0);
    await expect(page.getByText('Ein unerwarteter Fehler ist aufgetreten', { exact: false })).toHaveCount(0);
    if (path === '/switches/' + seed.switchId) {
      const title = await page.getByRole('heading', { level: 1 }).boundingBox();
      expect(title?.width).toBeGreaterThan(100); expect(title?.height).toBeLessThan(60);
      await page.screenshot({ path: testInfo.outputPath('switch-1440.png'), fullPage: true });
    }
  }
  expect(errors).toEqual([]);
});
test('reader without any tenant gets a clear account state', async ({ page }) => {
  await login(page, seed.noTenantEmail); await expect(page.getByText('Noch kein Mandant zugewiesen.', { exact: false })).toBeVisible(); await page.getByRole('link', { name: 'Mein Konto öffnen', exact: true }).click(); await expect(page.getByRole('heading', { name: 'Einstellungen', exact: true })).toBeVisible(); await expect(page.getByRole('tab', { name: 'Benutzer', exact: true })).toHaveCount(0);
});

test('technician consumes an IP reservation through the device form', async ({ page }) => {
  await login(page, seed.technicianEmail, '/ipam');
  await page.getByRole('button', { name: 'Neue Reservierung', exact: true }).first().click();
  const reservation = page.getByRole('dialog', { name: 'Neue Reservierung', exact: true });
  await reservation.getByRole('textbox', { name: 'IP-Adresse', exact: true }).fill('10.97.0.80');
  await reservation.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(reservation).toBeHidden();
  await page.getByRole('button', { name: 'Gerät aus Reservierung 10.97.0.80 anlegen', exact: true }).click();
  const device = page.getByRole('dialog', { name: 'Gerät hinzufügen', exact: true });
  await device.getByRole('button', { name: 'Weiter', exact: true }).click();
  await device.getByRole('textbox', { name: 'Name', exact: true }).fill('QA Reserved PC');
  await device.getByRole('button', { name: 'Weiter', exact: true }).click();
  await device.getByRole('button', { name: 'Weiter', exact: true }).click();
  await device.getByRole('button', { name: 'Speichern', exact: true }).click(); await expect(device).toBeHidden();
  await expect(page.getByRole('button', { name: 'Gerät aus Reservierung 10.97.0.80 anlegen', exact: true })).toHaveCount(0);
  await page.goto('/devices'); await page.getByRole('searchbox', { name: 'Geräte durchsuchen', exact: true }).fill('QA Reserved PC');
  await expect(page.getByText('QA Reserved PC', { exact: true }).first()).toBeVisible();
});

test('reader sees detail information and has no editing or import actions', async ({ page }) => {
  await login(page, seed.readerEmail, '/devices/' + seed.deviceId);
  await expect(page.getByRole('button', { name: 'Bearbeiten', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Anhang hinzufügen', exact: true })).toHaveCount(0);
  await page.goto('/devices'); await expect(page.getByRole('button', { name: 'Gerät hinzufügen', exact: true })).toHaveCount(0);
  await page.goto('/settings'); await expect(page.getByRole('tab', { name: 'Sicherung', exact: true })).toHaveCount(0);
});

test('concurrent device edits offer comparison and preserve both users changes', async ({ page, browser }) => {
  await login(page, undefined, '/devices/' + seed.deviceId);
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).first().click();
  const draft = page.getByRole('dialog', { name: 'Gerät bearbeiten', exact: true });
  await draft.getByRole('textbox', { name: 'Name', exact: true }).fill('QA PC updated');
  const secondContext = await browser.newContext();
  try {
    const second = await secondContext.newPage(); await login(second, seed.technicianEmail, '/devices/' + seed.deviceId);
    await second.getByRole('button', { name: 'Bearbeiten', exact: true }).first().click();
    const other = second.getByRole('dialog', { name: 'Gerät bearbeiten', exact: true });
    await other.getByRole('button', { name: 'Lebenszyklus / Inventar', exact: true }).click();
    await other.getByRole('textbox', { name: 'Seriennummer', exact: true }).fill('Saved by colleague');
    await other.getByRole('button', { name: 'Speichern', exact: true }).click(); await expect(other).toBeHidden();
    await draft.getByRole('button', { name: 'Speichern', exact: true }).click();
    await expect(draft).toContainText('Saved by colleague');
    await draft.getByRole('button', { name: 'Meine geänderten Felder nach Vergleich übernehmen', exact: true }).click();
    await draft.getByRole('button', { name: 'Lebenszyklus / Inventar', exact: true }).click();
    await expect(draft.getByRole('textbox', { name: 'Seriennummer', exact: true })).toHaveValue('Saved by colleague');
    await draft.getByRole('button', { name: 'Speichern', exact: true }).click(); await expect(draft).toBeHidden();
    await expect(page.getByRole('heading', { name: 'QA PC updated', level: 1, exact: true })).toBeVisible();
  } finally { await secondContext.close(); }
});

test('rack context preselects a free height unit and browser back restores the working position', async ({ page }) => {
  await login(page, undefined, '/racks/' + seed.rackId);
  await page.getByRole('button', { name: 'Einbau hinzufügen', exact: true }).click();
  const form = page.getByRole('dialog');
  await form.getByRole('button', { name: /^Switch Netzwerkgeräte$/ }).click();
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  await form.getByRole('textbox', { name: 'Bezeichnung', exact: true }).fill('QA rack context draft');
  await form.getByRole('button', { name: 'Weiter', exact: true }).click();
  await expect(form.getByRole('combobox', { name: 'Rack', exact: true })).toHaveValue('QA Rack');
  await expect(form.getByRole('combobox', { name: 'Position (HE)', exact: true })).toHaveText('HE 42');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Verwerfen', exact: true }).click(); await expect(form).toBeHidden();
  await page.evaluate(() => window.scrollTo(0, 700)); await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(650);
  await page.locator('nav').getByRole('link', { name: 'Endgeräte', exact: true }).last().click();
  await expect(page.getByRole('heading', { name: 'Endgeräte', exact: true })).toBeVisible(); await page.goBack();
  await expect(page.getByRole('heading', { name: 'QA Rack', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(650);
});

test('a saved view restores the filter and stable table columns after reload', async ({ page }) => {
  await login(page, undefined, '/devices');
  const search = page.getByRole('searchbox', { name: 'Geräte durchsuchen', exact: true });
  await search.fill('QA');
  await page.getByRole('button', { name: 'Spalten und Ansicht', exact: true }).click();
  const columns = page.getByRole('dialog', { name: 'Spalten und Ansicht' });
  await columns.getByRole('checkbox', { name: 'Typ anzeigen', exact: true }).uncheck();
  await columns.getByRole('button', { name: 'Schließen', exact: true }).click();
  await page.getByRole('button', { name: 'Aktuelle Filter als Ansicht speichern', exact: true }).click();
  const dialog = page.getByRole('dialog'); await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('QA working view');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click(); await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Spalten und Ansicht', exact: true }).click();
  await columns.getByRole('checkbox', { name: 'Typ anzeigen', exact: true }).check();
  await columns.getByRole('button', { name: 'Schließen', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'Typ', exact: true })).toBeVisible();
  await search.fill('missing device');
  await page.reload(); await page.getByRole('combobox', { name: 'Ansicht', exact: true }).click();
  await page.getByRole('option', { name: 'QA working view', exact: true }).click();
  await expect(search).toHaveValue('QA'); await expect(page.getByRole('columnheader', { name: 'Typ', exact: true })).toHaveCount(0);
  await expect(page.getByRole('columnheader', { name: 'Name', exact: true })).toBeVisible();
});

test('dark mode and the narrow screen keep all major workflows reachable', async ({ page }, testInfo) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await login(page); await page.getByRole('button', { name: 'Zu Dark Mode wechseln', exact: true }).click();
  await page.setViewportSize({ width: 320, height: 740 });
  for (const path of ['/sites', '/devices', '/outlets', '/ipam', '/documentation', '/consistency', '/changes', '/rooms/' + seed.rooms[0], '/settings?tab=backup']) {
    await page.goto(path); await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText('Ein unerwarteter Fehler ist aufgetreten', { exact: false })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), path).toBe(true);
  }
  await page.screenshot({ path: testInfo.outputPath('backup-dark-320.png'), fullPage: true });
  expect(errors).toEqual([]);
});

test.describe.serial('equipment template workflows', () => {
let equipmentUpsPath: string;
test('administrators compose and preview a reusable UPS template', async ({ page }, testInfo) => {
  await page.setViewportSize({width:1440,height:1000});
  await login(page,undefined,'/settings?tab=equipment-types');
  await page.getByRole('button',{name:'Gerätetyp anlegen',exact:true}).click();
  const form = page.getByRole('dialog',{name:'Neuer Gerätetyp',exact:true});
  const presetSelection = form.getByRole('combobox',{name:'Mit Vorlage beginnen',exact:true});
  await presetSelection.click();
  await page.getByRole('option',{name:'KVM-Switch',exact:true}).click();
  await expect(presetSelection).toHaveText('KVM-Switch');
  await expect(form.getByRole('textbox',{name:'Typbezeichnung',exact:true})).toHaveValue('KVM-Switch (eigene Vorlage)');
  await form.getByRole('textbox',{name:'Ausgewählte Felder durchsuchen',exact:true}).fill('Computerkanäle');
  await form.getByRole('combobox',{name:'Mit Vorlage beginnen',exact:true}).click();
  await page.getByRole('option',{name:'USV',exact:true}).click();
  await expect(presetSelection).toHaveText('USV');
  await expect(form.getByRole('textbox',{name:'Typbezeichnung',exact:true})).toHaveValue('USV (eigene Vorlage)');
  await expect(form.getByRole('textbox',{name:'Ausgewählte Felder durchsuchen',exact:true})).toHaveValue('');
  await form.getByRole('textbox',{name:'Typbezeichnung',exact:true}).fill('QA USV mit Vertrag');
  await expect(presetSelection).toHaveText('USV');
  await form.getByRole('button',{name:'Eigenes Feld hinzufügen',exact:true}).click();
  await form.getByRole('textbox',{name:'Feldkennung',exact:true}).fill('custom_contract');
  await form.getByRole('textbox',{name:'Beschriftung',exact:true}).fill('Wartungsvertrag');
  await form.getByRole('textbox',{name:'Standardwert',exact:true}).fill('Service A');
  await form.getByRole('checkbox',{name:'Pflichtfeld',exact:true}).check();
  await form.getByRole('button',{name:'Wartungsvertrag nach oben',exact:true}).click();
  await form.getByRole('tab',{name:'Formularvorschau',exact:true}).click();
  await expect(form.getByRole('textbox',{name:'Wartungsvertrag',exact:true})).toHaveValue('Service A');
  await page.screenshot({path:testInfo.outputPath('equipment-template-preview.png'),fullPage:true});
  await form.getByRole('button',{name:'Speichern',exact:true}).click(); await expect(form).toBeHidden();
  await page.getByRole('textbox',{name:'Gerätetypen durchsuchen',exact:true}).fill('QA USV mit Vertrag');
  await expect(page.getByText('QA USV mit Vertrag',{exact:true})).toBeVisible();
  await page.reload(); await expect(page.getByText('QA USV mit Vertrag',{exact:true})).toBeVisible();
});

test('equipment forms preserve rack context, measurements and counted power relationships', async ({ page }, testInfo) => {
  await page.setViewportSize({width:1440,height:1000});
  await login(page,undefined,'/racks/'+seed.rackId);
  await page.getByRole('button',{name:'Einbau hinzufügen',exact:true}).click();
  const form = page.getByRole('dialog',{name:'Gerät hinzufügen',exact:true});
  await form.getByRole('button',{name:/^QA USV mit Vertrag /}).click();
  await form.getByRole('button',{name:'Weiter',exact:true}).click();
  await form.getByRole('button',{name:/^Weitere Angaben · Technik/}).click();
  await expect(form.getByRole('textbox',{name:'Wartungsvertrag',exact:true})).toHaveValue('Service A');
  await form.getByRole('textbox',{name:'Bezeichnung',exact:true}).fill('QA UPS template');
  await form.getByRole('spinbutton',{name:'Nennscheinleistung (VA)',exact:true}).fill('1500');
  await form.getByRole('spinbutton',{name:'Nennwirkleistung (W)',exact:true}).fill('900');
  await form.getByRole('spinbutton',{name:'Stromeingänge / Netzteile',exact:true}).fill('1');
  await form.getByRole('spinbutton',{name:'Stromausgänge',exact:true}).fill('2');
  await form.getByRole('spinbutton',{name:'Restlaufzeit (min): Wert',exact:true}).fill('35');
  await form.getByRole('textbox',{name:'Restlaufzeit: Quelle',exact:true}).fill('Frontpanel');
  await form.getByLabel('Restlaufzeit: Zeitpunkt',{exact:true}).fill('2026-10-13T12:00');
  await form.getByRole('button',{name:'Weiter',exact:true}).click();
  await expect(form.getByRole('combobox',{name:'Rack',exact:true})).toHaveValue('QA Rack');
  await form.getByRole('button',{name:'Weiter',exact:true}).click();
  await form.getByRole('button',{name:'Speichern',exact:true}).click(); await expect(form).toBeHidden();
  await page.goto('/equipment'); await page.getByRole('link',{name:'QA UPS template',exact:true}).click();
  equipmentUpsPath = new URL(page.url()).pathname;
  await expect(page.getByText('1500 VA',{exact:true})).toBeVisible();
  await expect(page.getByText('Stromausgang 2',{exact:true})).toBeVisible();
  await expect(page.getByText(/35 min · Frontpanel/)).toBeVisible();
  await page.reload(); await expect(page.getByText('Service A',{exact:true})).toBeVisible();
  await page.goto('/equipment'); await page.getByRole('button',{name:'Gerät hinzufügen',exact:true}).click();
  await form.getByRole('textbox',{name:'Gerätetyp suchen',exact:true}).fill('PDU');
  await form.getByRole('button',{name:/^PDU \/ Stromleiste /}).click();
  await form.getByRole('button',{name:'Weiter',exact:true}).click();
  await form.getByRole('button',{name:/^Weitere Angaben · Technik/}).click();
  await form.getByRole('textbox',{name:'Bezeichnung',exact:true}).fill('QA PDU template');
  await form.getByRole('spinbutton',{name:'Stromeingänge / Netzteile',exact:true}).fill('1');
  await form.getByRole('button',{name:'Weiter',exact:true}).click();
  await expect(form.getByRole('combobox',{name:'Einbauart',exact:true})).toHaveText('Seitlich / 0U');
  await expect(form.getByRole('spinbutton',{name:'Bauhöhe (HE)',exact:true})).toHaveCount(0);
  await form.getByRole('button',{name:'Weiter',exact:true}).click();
  await form.getByRole('button',{name:'Speichern',exact:true}).click(); await expect(form).toBeHidden();
  await expect(page.getByRole('heading',{name:'QA PDU template',exact:true})).toBeVisible();
  await page.goto(equipmentUpsPath);
  const output = page.locator('.MuiPaper-root').filter({has:page.getByText('Stromausgang 1',{exact:true})}).last();
  await output.getByRole('button',{name:'Verbinden',exact:true}).click();
  const connection = page.getByRole('dialog',{name:'Stromausgang 1 verbinden',exact:true});
  await connection.getByRole('combobox',{name:'Gegenanschluss',exact:true}).fill('QA PDU template');
  await page.getByRole('option',{name:/^QA PDU template · Stromeingang 1 · C14/}).click();
  await connection.getByRole('textbox',{name:'Kabelkennung',exact:true}).fill('QA power cable');
  await connection.getByRole('button',{name:'Verbinden',exact:true}).click(); await expect(connection).toBeHidden();
  await expect(page.getByRole('link',{name:'QA PDU template · Stromeingang 1',exact:true})).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('equipment-ups-connected.png'),fullPage:true});
});

test('custom network types generate native ports and virtual devices clear rack placement', async ({ page }) => {
  await page.setViewportSize({width:1440,height:1000});
  await login(page,undefined,'/equipment');
  await page.getByRole('button',{name:'Gerät hinzufügen',exact:true}).click();
  const form = page.getByRole('dialog',{name:'Gerät hinzufügen',exact:true});
  await form.getByRole('textbox',{name:'Gerätetyp suchen',exact:true}).fill('Firewall');
  await form.getByRole('button',{name:/^Firewall Netzwerkgeräte$/}).click();
  await form.getByRole('button',{name:'Weiter',exact:true}).click();
  await form.getByRole('textbox',{name:'Bezeichnung',exact:true}).fill('QA Template Firewall');
  await form.getByRole('textbox',{name:'Hostname',exact:true}).fill('QA-FW-01');
  await form.getByRole('spinbutton',{name:'Netzwerkport-Anzahl',exact:true}).fill('3');
  await form.getByRole('textbox',{name:'Port-Namensschema',exact:true}).fill('Port{n}');
  await form.getByRole('button',{name:'Weiter',exact:true}).click();
  await form.getByRole('button',{name:'Weiter',exact:true}).click();
  await form.getByRole('button',{name:'Speichern',exact:true}).click(); await expect(form).toBeHidden();
  await expect(page.getByRole('heading',{name:'QA Template Firewall',exact:true})).toBeVisible();
  await page.getByRole('link',{name:'Netzwerkports / SNMP öffnen',exact:true}).click();
  await expect(page.getByRole('button',{name:/^Port Port1: Laut Dokumentation frei/})).toBeVisible();
  await expect(page.getByRole('button',{name:/^Port Port3: Laut Dokumentation frei/})).toBeVisible();
  await page.goto('/equipment'); await page.getByRole('button',{name:'Gerät hinzufügen',exact:true}).click();
  await form.getByRole('textbox',{name:'Gerätetyp suchen',exact:true}).fill('Virtuelle Maschine');
  await form.getByRole('button',{name:/^Virtuelle Maschine \/ Appliance Endgeräte$/}).click();
  await form.getByRole('button',{name:'Weiter',exact:true}).click();
  await form.getByRole('textbox',{name:'Name',exact:true}).fill('QA VM template');
  await form.getByRole('button',{name:'Weiter',exact:true}).click();
  await expect(form.getByRole('combobox',{name:'Rack',exact:true})).toHaveCount(0);
  await expect(form.getByRole('spinbutton',{name:'Bauhöhe (HE)',exact:true})).toHaveCount(0);
  await form.getByRole('button',{name:'Weiter',exact:true}).click();
  await form.getByRole('button',{name:'Speichern',exact:true}).click(); await expect(form).toBeHidden();
  await expect(page.getByRole('heading',{name:'QA VM template',exact:true})).toBeVisible();
});

test('equipment administration and detail views remain usable across screen widths and reader roles', async ({ page }, testInfo) => {
  const errors:string[]=[]; page.on('pageerror',e=>errors.push(e.message));
  await login(page,undefined,'/equipment');
  for (const width of [320,375,768,1440]) {
    await page.setViewportSize({width,height:900});
    for (const path of ['/equipment','/settings?tab=equipment-types',equipmentUpsPath]) {
      await page.goto(path); await expect(page.getByRole('heading',{level:1})).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),`${width} ${path}`).toBe(true);
    }
  }
  await page.getByRole('button',{name:'Zu Dark Mode wechseln',exact:true}).click();
  await page.setViewportSize({width:375,height:900}); await page.screenshot({path:testInfo.outputPath('equipment-dark-375.png'),fullPage:true});
  await page.getByRole('button',{name:'Bearbeiten',exact:true}).first().click();
  const form = page.getByRole('dialog',{name:'Gerät bearbeiten',exact:true});
  await form.getByRole('button',{name:/^Weitere Angaben · Technik/}).click();
  await expect(form.getByRole('textbox',{name:'Wartungsvertrag',exact:true})).toHaveValue('Service A');
  expect(await form.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await page.screenshot({path:testInfo.outputPath('equipment-form-dark-375.png'),fullPage:true});
  await form.getByRole('button',{name:'Abbrechen',exact:true}).click(); await expect(form).toBeHidden();
  expect(errors).toEqual([]);
});

test('readers can inspect infrastructure but cannot manage templates or connections', async ({ page }) => {
  await page.setViewportSize({width:1440,height:1000});
  await login(page,seed.readerEmail,'/equipment');
  await expect(page.getByRole('button',{name:'Gerät hinzufügen',exact:true})).toHaveCount(0);
  await page.goto(equipmentUpsPath);
  await expect(page.getByRole('heading',{name:'QA UPS template',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Bearbeiten',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Anschluss hinzufügen',exact:true})).toHaveCount(0);
  await page.goto('/settings?tab=equipment-types');
  await expect(page.getByRole('tab',{name:'Gerätetypen',exact:true})).toHaveCount(0);
});
});
