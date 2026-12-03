import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

// Use the deployment policy, not just the unrestricted preview server. All provider traffic is mocked.
const csp = readFileSync(new URL('../../netlify.toml', import.meta.url), 'utf8').match(
  /Content-Security-Policy = "([^"]+)"/,
)[1];
const routeFile = '**/email-route.json';
const publicId = 'testform';

async function openDesk(page, path = '/') {
  await page.goto(path);
  await page.getByRole('link', { name: 'Let’s talk' }).click();
  return page.getByRole('dialog', { name: 'Contact desk.' });
}

test('email validates, submits once in the background under the deployment CSP, and returns to Overview', async ({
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
  const receipt = Promise.withResolvers();
  await page.route('https://formspree.io/**', async (route) => {
    const req = route.request();
    submissions.push([
      req.method(),
      req.url(),
      req.isNavigationRequest(),
      req.headers().accept,
      Object.fromEntries(new URLSearchParams(req.postData())),
    ]);
    await receipt.promise;
    return route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: { next: 'https://formspree.io/thanks' },
    });
  });
  const desk = await openDesk(page, '/#contact');
  const send = desk.getByRole('button', { name: 'Send message' });
  await expect(send).toBeVisible();
  await expect(desk.locator('#channel-description')).toBeHidden();
  await expect(desk.getByText(/Formspree/i)).toHaveCount(0);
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
  await expect(send).toBeDisabled();
  await expect(desk.getByText('Sending…')).toBeVisible();
  await desk.locator('#email-form').evaluate((form) => form.requestSubmit());
  receipt.resolve();
  await expect(page).toHaveURL('http://127.0.0.1:3000/#overview');
  await expect(desk).not.toBeVisible();
  await expect(page.locator('#overview')).toBeInViewport();
  await expect(page.getByText('Thank you. Your message was submitted.')).toBeFocused();
  expect(submissions).toEqual([
    [
      'POST',
      `https://formspree.io/f/${publicId}`,
      false,
      'application/json',
      {
        email: 'visitor@example.invalid',
        message: brief,
        _gotcha: '',
      },
    ],
  ]);
  expect(agentCalls).toEqual([]);
});

for (const [scenario, response] of [
  ['rejected submission', { status: 422, json: { error: 'Formspree rejected this request.' } }],
  [
    'unexpected HTML response',
    { contentType: 'text/html', body: '<h1>Formspree verification</h1>' },
  ],
  ['hosted redirect', { status: 303, headers: { Location: 'https://formspree.io/thanks' } }],
  ['network error', null],
]) {
  test(`${scenario} keeps the visitor and their draft on the portfolio`, async ({ page }) => {
    await page.route(routeFile, (route) => route.fulfill({ json: { formId: publicId } }));
    const requests = [];
    await page.route('https://formspree.io/**', (route) => {
      requests.push(route.request().url());
      return response
        ? route.fulfill({
            ...response,
            headers: { 'Access-Control-Allow-Origin': '*', ...response.headers },
          })
        : route.abort();
    });
    const desk = await openDesk(page, '/#contact');
    await desk.getByLabel('Your email').fill('visitor@example.invalid');
    const message = desk.getByLabel('Message', { exact: true });
    await message.fill('Please tell me about the project.');
    const send = desk.getByRole('button', { name: 'Send message' });
    await send.click();
    await expect(desk.locator('#email-feedback')).toContainText(
      'Your submission could not be confirmed.',
    );
    await expect(desk.getByText(/Formspree/i)).toHaveCount(0);
    await expect(message).toHaveValue('Please tell me about the project.');
    await expect(desk.getByLabel('Your email')).toHaveValue('visitor@example.invalid');
    await expect(send).toBeEnabled();
    await expect(page).toHaveURL('http://127.0.0.1:3000/#contact');
    await expect(page.locator('#email-confirmation')).toBeHidden();
    expect(requests).toEqual([`https://formspree.io/f/${publicId}`]);
  });
}

test('a late receipt cannot close a newly opened draft or redirect the visitor', async ({
  page,
}) => {
  await page.route(routeFile, (route) => route.fulfill({ json: { formId: publicId } }));
  const receipt = Promise.withResolvers();
  await page.route('https://formspree.io/**', async (route) => {
    await receipt.promise;
    await route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: { ok: true } });
  });
  const desk = await openDesk(page, '/#contact');
  await desk.getByLabel('Your email').fill('visitor@example.invalid');
  await desk.getByLabel('Message', { exact: true }).fill('The first project inquiry.');
  await desk.getByRole('button', { name: 'Send message' }).click();
  await expect(desk.getByText('Sending…')).toBeVisible();
  await desk.getByRole('button', { name: 'Close contact desk' }).click();
  await page.getByRole('link', { name: 'Let’s talk' }).click();
  const message = desk.getByLabel('Message', { exact: true });
  await message.fill('A separate, new draft.');
  const finished = page.waitForEvent(
    'requestfinished',
    (r) => r.url() === `https://formspree.io/f/${publicId}`,
  );
  receipt.resolve();
  await finished;
  await expect(message).toBeVisible();
  await expect(message).toHaveValue('A separate, new draft.');
  await expect(page).toHaveURL('http://127.0.0.1:3000/#contact');
  await expect(page.locator('#email-confirmation')).toBeHidden();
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
