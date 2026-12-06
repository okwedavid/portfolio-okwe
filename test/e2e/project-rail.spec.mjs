import { test, expect } from '@playwright/test';

for (const [device, width, height, initialRange] of [
  ['desktop', 1280, 800, '01–03 / 06'],
  ['tablet', 820, 1024, '01–02 / 06'],
  ['phone', 390, 844, '01 / 06'],
]) {
  test(`${device}: the six cards share one scrollable row; controls, keyboard and filters stay in sync`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/#projects');
    const rail = page.getByRole('region', { name: 'Project gallery' });
    const offset = () => rail.evaluate((el) => el.scrollLeft);
    const prev = page.getByRole('button', { name: 'Previous project' });
    const next = page.getByRole('button', { name: 'Next project' });
    await expect(rail.locator('.project-card')).toHaveCount(6);
    const layout = await rail.evaluate((el) => ({
      overflows: el.scrollWidth > el.clientWidth,
      cardRows: new Set([...el.children].map((card) => card.offsetTop)).size,
      pageFits: document.documentElement.scrollWidth <= innerWidth,
    }));
    expect(layout).toEqual({ overflows: true, cardRows: 1, pageFits: true });
    await expect(page.locator('#project-range')).toHaveText(initialRange);
    await expect(prev).toBeDisabled();
    await next.click();
    await expect.poll(offset).toBeGreaterThan(0);
    await prev.click();
    await expect.poll(offset).toBe(0);
    await rail.focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(offset).toBeGreaterThan(0);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(offset).toBe(0);
    await page.keyboard.press('End');
    await expect(next).toBeDisabled();
    await expect(rail.locator('#project-vision')).toBeInViewport({ ratio: 0.95 });
    await page.keyboard.press('Home');
    await expect.poll(offset).toBe(0);
    await page.keyboard.press('End');
    await expect(next).toBeDisabled();

    await page.getByRole('button', { name: 'Frontend', exact: true }).click();
    await expect.poll(offset).toBe(0);
    await expect(rail.locator('.project-card:visible')).toHaveCount(2);
    await expect(rail.locator('#project-terrapulse')).toBeHidden();
    await expect(page.locator('#work-count')).toHaveText('Showing 2 projects: Frontend.');
    if (device !== 'phone') await expect(page.locator('#gallery-controls')).toBeHidden();
    await page.getByRole('button', { name: 'All work', exact: true }).click();
    await expect(page.locator('#project-range')).toHaveText(initialRange);
    await expect(rail.locator('#project-terrapulse')).toBeInViewport({ ratio: 0.95 });
  });
}

test('without JavaScript the gallery accepts horizontal wheel input and leaves vertical scrolling to the page', async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:3000/#projects');
  const rail = page.locator('#project-grid');
  await expect(page.locator('#gallery-controls')).toBeHidden();
  const bounds = await rail.boundingBox();
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 60);
  await page.mouse.wheel(520, 0);
  await expect.poll(() => rail.evaluate((el) => el.scrollLeft)).toBeGreaterThan(10);
  const y = await page.evaluate(() => scrollY);
  await page.mouse.wheel(0, 280);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y + 10);
  await context.close();
});
