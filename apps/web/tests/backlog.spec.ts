import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

let seed: { email: string; rooms: number[]; switchId: number };
test.beforeAll(() => { seed = JSON.parse(readFileSync('test-results/seed.json', 'utf8')); });
async function login(page: Page, target: string) {
  await page.goto('/login?returnTo=' + encodeURIComponent(target));
  await page.getByRole('textbox', { name: 'E-Mail', exact: true }).fill(seed.email);
  await page.locator('#login-password').fill('Review123!');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test('URL filters survive reload, Back and a conflicting browser preference', async ({ page, browser }, testInfo) => {
  await login(page, '/devices?filters=1&q=QA&status=PLANNED');
  const search = page.getByRole('searchbox', { name: 'Geräte durchsuchen', exact: true });
  await expect(search).toHaveValue('QA');
  await expect(page.getByRole('combobox', { name: 'Betriebsstatus', exact: true })).toHaveText('Geplant');
  await page.getByRole('combobox', { name: 'Betriebsstatus', exact: true }).click();
  await page.getByRole('option', { name: 'Aktiv', exact: true }).click();
  await expect(page).toHaveURL(/status=ACTIVE/);
  await page.reload();
  await expect(search).toHaveValue('QA');
  await expect(page.getByRole('combobox', { name: 'Betriebsstatus', exact: true })).toHaveText('Aktiv');
  await page.goBack();
  await expect(page.getByRole('combobox', { name: 'Betriebsstatus', exact: true })).toHaveText('Geplant');
  const context = await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-For': '192.0.2.211' } });
  try {
    const other = await context.newPage();
    await login(other, '/devices?filters=1&status=ACTIVE');
    await other.goto(page.url());
    await expect(other.getByRole('combobox', { name: 'Betriebsstatus', exact: true })).toHaveText('Geplant');
    await expect(other.getByRole('searchbox', { name: 'Geräte durchsuchen', exact: true })).toHaveValue('QA');
  } finally { await context.close(); }
  await page.goto('/outlets?filters=1&shared=1&q=QA');
  await expect(page.getByRole('button', { name: /^Nur mehrfach belegte/ })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.getByRole('button', { name: /^Nur mehrfach belegte/ })).toHaveAttribute('aria-pressed', 'true');
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('columnheader', { name: 'Aktionen', exact: true })).toBeHidden();
  await expect(page.getByRole('link', { name: 'QA geteilte Dose', exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('outlets-print.png'), fullPage: true });
});

test('room print view keeps inventory and removes navigation in dark mode', async ({ page }, testInfo) => {
  await login(page, '/rooms/' + seed.rooms[0]);
  await page.getByRole('button', { name: 'Zu Dark Mode wechseln', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Raum 01', exact: true })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.MuiAppBar-root')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Drucken', exact: true })).toBeHidden();
  await expect(page.getByRole('link', { name: /^QA PC / })).toBeVisible();
  await expect(page.locator('main')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.getByRole('heading', { name: 'Raum 01', exact: true })).toHaveCSS('color', 'rgb(17, 17, 17)');
  await page.screenshot({ path: testInfo.outputPath('room-print.png'), fullPage: true });
  await page.pdf({ path: testInfo.outputPath('room-print.pdf'), format: 'A4' });
});

test('topology uses dark controls and the focused node follows browser history', async ({ page }, testInfo) => {
  await login(page, '/topology?view=graph');
  const focus = page.getByRole('combobox', { name: 'Knoten und direkte Nachbarn fokussieren' });
  await expect(focus).toBeVisible();
  await focus.click();
  await page.getByRole('option', { name: 'QA Switch', exact: true }).click();
  await expect(page).toHaveURL(new RegExp('focus=' + seed.switchId));
  await page.reload();
  await expect(focus).toHaveText('QA Switch');
  await page.goBack();
  await expect(focus).toHaveText('Gesamte Topologie');
  await page.getByRole('button', { name: 'Zu Dark Mode wechseln', exact: true }).click();
  await expect(page.locator('.react-flow.dark')).toBeVisible();
  const panel = page.locator('.react-flow__controls-button').first();
  await expect(panel).not.toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await page.screenshot({ path: testInfo.outputPath('topology-dark.png'), fullPage: true });
});
