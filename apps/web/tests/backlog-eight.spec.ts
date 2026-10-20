import { test, expect, request, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
type Seed = { email: string; technicianEmail: string; tenantId: number; deviceId: number; rackId: number };
let seed: Seed;
let clientNumber = 210;
const apiClient = () => request.newContext({ baseURL: 'http://127.0.0.1:3301/api/', extraHTTPHeaders: { 'X-Forwarded-For': `192.0.2.${clientNumber++}` } });
test.beforeAll(() => { seed = JSON.parse(readFileSync('test-results/seed.json', 'utf8')); });
async function account(page: Page, email = seed.email, password = 'Review123!') {
  const client = await apiClient();
  // Isolate simulated clients while keeping production login/refresh throttles enabled.
  await page.context().setExtraHTTPHeaders({ 'X-Forwarded-For': `192.0.2.${clientNumber}` });
  const response = await client.post('auth/login', { data: { email, password } }); expect(response.ok()).toBe(true);
  const token = (await response.json()).accessToken as string;
  await page.context().addCookies((await client.storageState()).cookies);
  const headers = { Authorization: 'Bearer ' + token, 'X-Tenant-Id': String(seed.tenantId) };
  return { client, headers };
}

test('DHCP/DNS preview, monitoring setup and update-source verification remain reviewable', async ({ page }, testInfo) => {
  const { client } = await account(page);
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/settings?tab=integrations');
  await page.getByRole('textbox', { name: 'Dateiinhalt', exact: true }).fill('ipAddress,hostname,macAddress\n192.0.2.234,qa-import,00:11:22:33:44:ed');
  await page.getByRole('button', { name: 'Vorschau prüfen', exact: true }).click();
  await expect(page.getByRole('cell', { name: '192.0.2.234', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Geprüfte Reservierungen übernehmen', exact: true })).toBeEnabled();
  await page.getByRole('textbox', { name: 'Dateiinhalt', exact: true }).fill('ipAddress,hostname,macAddress\n192.0.2.235,qa-import,00:11:22:33:44:ed');
  await expect(page.getByRole('button', { name: 'Geprüfte Reservierungen übernehmen', exact: true })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Dateiinhalt', exact: true }).fill('');
  await page.getByRole('button', { name: 'Monitoring verbinden', exact: true }).click();
  const monitoring = page.getByRole('dialog', { name: 'Monitoring-Verbindung einrichten', exact: true });
  await expect(monitoring.getByRole('checkbox', { name: 'Gerätename / Hostname', exact: true })).not.toBeChecked();
  await expect(monitoring.getByRole('checkbox', { name: 'IP-Adresse', exact: true })).not.toBeChecked();
  await expect(monitoring.getByLabel('API-Token mit Leserechten', { exact: true })).toHaveAttribute('type', 'password');
  await monitoring.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  const source = { mode: 'official', repository: 'mliszok/Netzwerkverwaltung', registry: 'ghcr.io', namespace: 'mliszok', hasToken: false, verifyAttestations: true, fingerprint: 'a'.repeat(64) };
  await page.route('**/api/system/update', route => route.fulfill({ json: { configured: true, currentVersion: '1.74.0', updaterVersion: '1.74.0', updateAvailable: false, latest: { version: '1.74.0' }, job: null, source } }));
  await page.route('**/api/system/update/source', route => route.fulfill({ json: source }));
  await page.route('**/api/system/update/source/preview', route => route.fulfill({ json: { source, latest: { version: '1.75.0' } } }));
  await page.goto('/settings?tab=updates');
  await page.getByRole('button', { name: 'Update-Quelle ändern', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Update-Quelle ändern', exact: true });
  await form.getByRole('combobox', { name: 'Quelle', exact: true }).click(); await page.getByRole('option', { name: 'Eigenes Repository', exact: true }).click();
  await form.getByRole('textbox', { name: 'GitHub-Repository (Besitzer/Name)', exact: true }).fill('example/network');
  await form.getByLabel('Aktuelles Passwort zur Bestätigung', { exact: true }).fill('Review123!');
  const save = form.getByRole('button', { name: 'Geprüfte Quelle speichern', exact: true }); await expect(save).toBeDisabled();
  await form.getByRole('button', { name: 'Quelle und Release prüfen', exact: true }).click(); await expect(save).toBeEnabled();
  await form.getByRole('textbox', { name: 'Image-Namensraum', exact: true }).fill('changed'); await expect(save).toBeDisabled();
  await page.setViewportSize({ width: 768, height: 1000 }); await page.screenshot({ path: testInfo.outputPath('update-source-768.png'), fullPage: true });
  expect(errors).toEqual([]); await client.dispose();
});

test('editing creates a proposal and an independently approved comment can be executed through the UI', async ({ page }, testInfo) => {
  const administrator = await apiClient();
  const login = await administrator.post('auth/login', { data: { email: seed.email, password: 'Review123!' } });
  const headers = { Authorization: 'Bearer ' + (await login.json()).accessToken, 'X-Tenant-Id': String(seed.tenantId) };
  const settings = await (await administrator.get('change-requests/settings', { headers })).json();
  expect((await administrator.put('change-requests/settings', { headers, data: { enabled: true, expectedRevision: settings.documentationRevision, currentPassword: 'Review123!' } })).ok()).toBe(true);
  const technician = await account(page, seed.technicianEmail);
  try {
    await page.goto(`/devices/${seed.deviceId}`);
    await page.getByRole('button', { name: 'Kommentar hinzufügen', exact: true }).click();
    const comment = page.getByRole('dialog').filter({ has: page.getByRole('textbox', { name: 'Kommentar', exact: true }) });
    await comment.getByRole('textbox', { name: 'Kommentar', exact: true }).fill('QA independently approved comment');
    await comment.getByRole('button', { name: 'Speichern', exact: true }).click();
    const proposal = page.getByRole('dialog', { name: 'Änderung zur Freigabe einreichen', exact: true });
    await expect(proposal).toBeVisible();
    await proposal.getByRole('textbox', { name: 'Begründung der Änderung', exact: true }).fill('QA browser approval');
    await proposal.getByRole('button', { name: 'Änderungsantrag erstellen', exact: true }).click(); await expect(proposal).toBeHidden();
    const list = await (await administrator.get('change-requests', { headers })).json(); const item = list.items.find((r: { reason: string }) => r.reason === 'QA browser approval'); expect(item).toBeTruthy();
    const resources = await (await administrator.get(`resources/device/${seed.deviceId}`, { headers })).json(); expect(resources.some((r: { data: { text?: string } }) => r.data.text === 'QA independently approved comment')).toBe(false);
    expect((await administrator.post(`change-requests/${item.id}/approve`, { headers, data: { expectedUpdatedAt: item.updatedAt } })).ok()).toBe(true);
    page.on('dialog', dialog => dialog.accept()); await page.goto('/change-requests');
    await page.getByRole('button', { name: 'Genehmigte Änderung ausführen', exact: true }).click();
    const confirm = page.getByRole('dialog', { name: 'Genehmigte Änderung ausführen?', exact: true });
    await confirm.getByRole('button', { name: 'Jetzt ausführen', exact: true }).click(); await expect(confirm).toBeHidden();
    await expect(page.getByText('Ausgeführt', { exact: true })).toBeVisible();
    await page.goto(`/devices/${seed.deviceId}`); await expect(page.getByText('QA independently approved comment', { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('approved-comment.png'), fullPage: true });
    const upload = await technician.client.post('change-requests/upload', { headers: technician.headers, multipart: { __changeMeta: JSON.stringify({ method: 'POST', path: `/api/racks/${seed.rackId}/photo`, reason: 'QA file review' }), file: { name: 'qa-review.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64') } } }); expect(upload.ok()).toBe(true);
    await page.context().addCookies((await administrator.storageState()).cookies);
    await page.goto('/change-requests');
    const card = page.getByText('QA file review', { exact: true }).locator('..');
    await card.getByRole('button', { name: 'Geplante Daten anzeigen', exact: true }).click();
    const file = page.waitForEvent('download'); await card.getByRole('button', { name: 'qa-review.png zur Prüfung herunterladen', exact: true }).click();
    expect((await file).suggestedFilename()).toBe('qa-review.png');
  } finally {
    const current = await (await administrator.get('change-requests/settings', { headers })).json();
    await administrator.put('change-requests/settings', { headers, data: { enabled: false, expectedRevision: current.documentationRevision, currentPassword: 'Review123!' } }); await administrator.dispose(); await technician.client.dispose();
  }
});

test('export-only users receive a focused workspace and can download permitted reports', async ({ page }, testInfo) => {
  const admin = await apiClient();
  const login = await admin.post('auth/login', { data: { email: seed.email, password: 'Review123!' } });
  const headers = { Authorization: 'Bearer ' + (await login.json()).accessToken, 'X-Tenant-Id': String(seed.tenantId) };
  const email = `export-${Date.now()}@review.test`, password = 'ExportReview2026!';
  const created = await admin.post('users', { headers, data: { email, password, name: 'QA export account', role: 'EXPORTER', tenantIds: [seed.tenantId] } }); expect(created.ok()).toBe(true);
  const exporter = await account(page, email, password);
  await page.goto('/devices'); await expect(page.getByRole('heading', { name: 'Dokumentation exportieren', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toHaveCount(0);
  const download = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export herunterladen', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('netzwerk-devices.csv');
  await page.setViewportSize({ width: 375, height: 900 }); await page.screenshot({ path: testInfo.outputPath('export-workspace-375.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await admin.dispose(); await exporter.client.dispose();
});
