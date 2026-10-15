import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

let seed: { email: string; tenantId: number };
test.beforeAll(() => {
  seed = JSON.parse(readFileSync('test-results/seed.json', 'utf8'));
});
async function login(page: Page, email: string, password: string, target = '/settings?tab=account') {
  await page.goto('/login?returnTo=' + encodeURIComponent(target));
  await page.getByRole('textbox', { name: 'E-Mail', exact: true }).fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}
async function expectSignedOut(page: Page) {
  // Die bereits laufende Sitzungsprüfung kann die Navigation direkt zur Anmeldung umleiten.
  await page.reload({ waitUntil: 'commit' }).catch((error: unknown) => {
    if (!String(error).includes('net::ERR_ABORTED')) throw error;
  });
  await expect(page).toHaveURL(/\/login/);
}

test('account sessions revoke only the selected browser and administrator can unlock an account', async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  // Simuliert getrennte Client-Adressen am vertrauenswürdigen Test-Proxy; das produktive IP-Limit bleibt aktiv.
  const adminContext = await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-For': '192.0.2.201' } }),
    first = await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-For': '192.0.2.202' } }),
    second = await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-For': '192.0.2.203' } });
  const admin = await adminContext.newPage(),
    a = await first.newPage(),
    b = await second.newPage();
  const errors: string[] = [];
  for (const page of [admin, a, b]) page.on('pageerror', (e) => errors.push(e.message));
  try {
    await login(admin, seed.email, 'Review123!', '/settings?tab=users');
    const refresh = await admin.request.post('/api/auth/refresh');
    expect(refresh.ok()).toBe(true);
    const headers = { Authorization: 'Bearer ' + (await refresh.json()).accessToken };
    const email = `session-${Date.now()}@review.test`,
      password = 'SessionReview!123';
    const created = await admin.request.post('/api/users', {
      headers,
      data: { name: 'QA Sitzungskonto', email, password, role: 'READER', tenantIds: [seed.tenantId] },
    });
    expect(created.ok()).toBe(true);
    await login(a, email, password);
    await login(b, email, password);
    let requireConfirmation = true;
    await a.route('**/api/auth/security', async (route) => {
      const response = await route.fetch(),
        data = await response.json();
      await route.fulfill({
        response,
        json: { ...data, reauthentication: { ...data.reauthentication, required: requireConfirmation } },
      });
    });
    await a.route('**/api/auth/security/reauth', async (route) => {
      requireConfirmation = false;
      await route.continue();
    });
    await a.reload();
    await expect(a.getByText('Diese Sitzung', { exact: true })).toHaveCount(1);
    await expect(
      a
        .getByRole('region', { name: 'Sitzungsverwaltung', exact: true })
        .getByRole('button', { name: 'Abmelden', exact: true }),
    ).toHaveCount(2);
    await a.setViewportSize({ width: 390, height: 900 });
    expect(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await a.screenshot({ path: testInfo.outputPath('sessions-mobile.png'), fullPage: true });
    await a.getByRole('button', { name: 'Alle anderen Sitzungen abmelden', exact: true }).click();
    const confirm = a.getByRole('dialog', { name: 'Alle anderen Sitzungen abmelden', exact: true });
    await confirm.getByLabel(/^Aktuelles Passwort/).fill('wrong-password');
    await confirm.getByRole('button', { name: 'Abmelden', exact: true }).click();
    await expect(confirm.getByRole('alert').filter({ hasText: 'Ungültige Anmeldedaten' })).toBeVisible();
    await confirm.getByLabel(/^Aktuelles Passwort/).fill(password);
    await confirm.getByRole('button', { name: 'Abmelden', exact: true }).click();
    await expect(confirm).toBeHidden();
    await expect(
      a
        .getByRole('region', { name: 'Sitzungsverwaltung', exact: true })
        .getByRole('button', { name: 'Abmelden', exact: true }),
    ).toHaveCount(1);
    await expectSignedOut(b);
    for (let i = 0; i < 5; i++) {
      const response = await admin.request.post('/api/auth/login', { data: { email, password: 'wrong-password' } });
      expect(response.status()).toBe(i < 4 ? 401 : 429);
    }
    await b.getByRole('textbox', { name: 'E-Mail', exact: true }).fill(email);
    await b.locator('#login-password').fill(password);
    await b.getByRole('button', { name: 'Anmelden', exact: true }).click();
    await expect(b.getByRole('status')).toContainText('Erneuter Anmeldeversuch in');
    await expect(b.getByRole('button', { name: 'Anmelden', exact: true })).toBeDisabled();
    await a.reload();
    await expect(a.getByText('Diese Sitzung', { exact: true })).toBeVisible();
    await admin.reload();
    await admin
      .getByRole('row')
      .filter({ hasText: email })
      .getByRole('button', { name: 'Sitzungen und Kontoschutz für QA Sitzungskonto', exact: true })
      .click();
    const management = admin.getByRole('dialog', { name: 'Kontosicherheit – QA Sitzungskonto', exact: true });
    await expect(management).toContainText('Anmeldung vorübergehend eingeschränkt');
    await management.getByRole('button', { name: 'Anmeldepause zurücksetzen', exact: true }).click();
    const unlock = admin.getByRole('dialog', { name: 'Anmeldepause zurücksetzen', exact: true });
    await unlock.getByRole('button', { name: 'Zurücksetzen', exact: true }).click();
    await expect(unlock).toBeHidden();
    await expect(management.getByRole('button', { name: 'Anmeldepause zurücksetzen', exact: true })).toBeDisabled();
    await b.reload();
    await login(b, email, password);
    await a.getByRole('button', { name: 'Überall abmelden', exact: true }).click();
    const everywhere = a.getByRole('dialog', { name: 'Überall abmelden', exact: true });
    await everywhere.getByRole('button', { name: 'Abmelden', exact: true }).click();
    await expect(a).toHaveURL(/\/login/);
    await expectSignedOut(b);
    expect(errors).toEqual([]);
  } finally {
    await adminContext.close();
    await first.close();
    await second.close();
  }
});

test('account session expiration is announced before the absolute limit', async ({ page }) => {
  await page.route('**/api/auth/security/current', (route) =>
    route.fulfill({ json: { absoluteExpiresAt: new Date(Date.now() + 10 * 60_000).toISOString() } }),
  );
  await login(page, seed.email, 'Review123!', '/');
  await expect(page.getByRole('alert').filter({ hasText: 'maximale Sitzungsdauer endet' })).toBeVisible();
});
