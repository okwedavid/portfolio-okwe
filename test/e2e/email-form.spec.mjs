import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

// Use the deployment policy, not just the unrestricted preview server. All provider traffic is mocked.
const csp = readFileSync(new URL('../../netlify.toml', import.meta.url), 'utf8').match(
  /Content-Security-Policy = "([^"]+)"/,
)[1];
const routeFile = '**/email-route.json';
const publicId = 'testform';

async function openDesk(page) {
  await page.goto('/');
  await page.getByRole('link', { name: 'Let’s talk' }).click();
  return page.getByRole('dialog', { name: 'Contact desk.' });
}

test('email-only form validates, then posts to the fixed form under the deployment CSP without any agent call', async ({
  page,
}) => {
  const agentCalls = [],
    submissions = [];
  await page.route('**/api/**', (route) => {
    agentCalls.push(route.request().url());
    return route.fulfill({ status: 503 });
  });
  await page.route(routeFile, (route) => route.fulfill({ json: { formId: publicId } }));
  await page.route('http://127.0.0.1:3000/', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'Content-Security-Policy': csp },
    });
  });
  await page.route('https://formspree.io/**', (route) => {
    const req = route.request();
    submissions.push([
      req.method(),
      req.url(),
      Object.fromEntries(new URLSearchParams(req.postData())),
    ]);
    return route.fulfill({ contentType: 'text/html', body: '<h1>Mock form confirmation</h1>' });
  });
  const desk = await openDesk(page);
  const send = desk.getByRole('button', { name: 'Send message' });
  await expect(send).toBeVisible();
  await expect(desk.getByText(/WhatsApp/)).toBeHidden();
  await expect(desk.getByRole('button', { name: 'Use an example' })).toHaveCount(0);
  await desk.getByLabel('Your email').fill('not-an-email');
  await send.click();
  await expect(desk.getByLabel('Your email')).toBeFocused();
  await desk.getByLabel('Your email').fill('visitor@example.invalid');
  await desk.getByLabel('Message', { exact: true }).fill('              ');
  await send.click();
  await expect(desk.getByLabel('Message', { exact: true })).toBeFocused();
  expect(submissions).toEqual([]);
  const brief = 'Can we discuss a dashboard project?';
  await desk.getByLabel('Message', { exact: true }).fill(brief);
  await send.click();
  await expect(page.getByRole('heading', { name: 'Mock form confirmation' })).toBeVisible();
  expect(submissions).toEqual([
    [
      'POST',
      `https://formspree.io/f/${publicId}`,
      {
        email: 'visitor@example.invalid',
        message: brief,
        _gotcha: '',
      },
    ],
  ]);
  expect(agentCalls).toEqual([]);
});

test('switching to phone cannot post an email, and closing clears the unsent email draft', async ({
  page,
}) => {
  const posts = [];
  await page.route('https://formspree.io/**', (route) => {
    posts.push(route.request().url());
    return route.abort();
  });
  await page.route(routeFile, (route) => route.fulfill({ json: { formId: publicId } }));
  const desk = await openDesk(page);
  const email = desk.getByLabel('Your email');
  await email.fill('visitor@example.invalid');
  await desk.getByRole('button', { name: 'Phone intake' }).click();
  await expect(desk.getByRole('button', { name: 'Send message' })).toHaveCount(0);
  await expect(desk.locator('#email-form')).not.toHaveAttribute('action', /.+/);
  await desk.getByRole('button', { name: 'Use an example' }).click();
  await desk.getByRole('button', { name: 'Preview WhatsApp handoff' }).click();
  await expect(desk.getByText('HANDOFF PREVIEW · NOT SENT')).toBeVisible();
  await desk.getByRole('button', { name: 'Email intake' }).click();
  await expect(email).toBeVisible();
  await expect(email).toHaveValue('visitor@example.invalid');
  await desk.getByRole('button', { name: 'Close contact desk' }).click();
  await page.getByRole('link', { name: 'Let’s talk' }).click();
  await expect(email).toBeVisible();
  await expect(email).toHaveValue('');
  expect(posts).toEqual([]);
});

for (const [scenario, response] of [
  ['missing config file', { status: 404 }],
  ['URL instead of a form ID', { json: { formId: 'https://external.example.invalid/f/test' } }],
]) {
  test(`${scenario} keeps the desk in no-send mode`, async ({ page }) => {
    await page.route(routeFile, (route) => route.fulfill(response));
    const desk = await openDesk(page);
    await expect(desk.getByRole('button', { name: 'Preview email' })).toBeVisible();
    await expect(desk.getByRole('button', { name: 'Send message' })).toHaveCount(0);
    await expect(desk.locator('#email-form')).not.toHaveAttribute('action', /.+/);
  });
}
