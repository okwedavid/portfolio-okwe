import { test, expect } from '@playwright/test';

const ids = ['terrapulse', 'agentfinance', 'sage', 'visionops', 'skywatch', 'vision'];

// Assert what the visitor sees, not a particular implementation's physical scrollLeft.
function expectLeading(rail, id) {
  return expect
    .poll(
      () =>
        rail
          .locator(`#project-${id}`)
          .evaluate((card) => Math.abs(card.offsetLeft - card.parentElement.scrollLeft)),
      { intervals: [16, 50, 100] },
    )
    .toBeLessThanOrEqual(1);
}
function expectSeam(rail) {
  return expect
    .poll(() =>
      rail.evaluate((el) => {
        const view = el.getBoundingClientRect();
        const last = el.querySelector('#project-vision').getBoundingClientRect();
        const first = el.querySelector('#project-terrapulse').getBoundingClientRect();
        return (
          last.left < view.left &&
          last.right > view.left &&
          first.left < view.right &&
          Math.abs(first.left - last.right - parseFloat(getComputedStyle(el).columnGap)) < 1
        );
      }),
    )
    .toBe(true);
}

for (const [device, width, height, initialRange, lastRange] of [
  ['desktop', 1280, 800, '01–03 / 06', '06, 01–02 / 06'],
  ['tablet', 820, 1024, '01–02 / 06', '06, 01 / 06'],
  ['phone', 390, 844, '01 / 06', '06 / 06'],
]) {
  test(`${device}: buttons and keys loop the same six cards; filters reset to their own first project`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/#projects');
    const rail = page.getByRole('region', { name: 'Project gallery' });
    const prev = page.getByRole('button', { name: 'Previous project' });
    const next = page.getByRole('button', { name: 'Next project' });
    const range = page.locator('#project-range');
    await expect(rail.locator('.project-card')).toHaveCount(6);
    await expect(rail.getByRole('link')).toHaveCount(12); // One case and one source per project.
    const layout = await rail.evaluate((el) => ({
      overflows: el.scrollWidth > el.clientWidth,
      cardRows: new Set([...el.children].map((card) => card.offsetTop)).size,
      pageFits: document.documentElement.scrollWidth <= innerWidth,
    }));
    expect(layout).toEqual({ overflows: true, cardRows: 1, pageFits: true });
    await expect(range).toHaveText(initialRange);
    await expect(prev).toBeEnabled();
    await prev.click();
    await expectLeading(rail, 'vision');
    await expect(range).toHaveText(lastRange);
    await expect(next).toBeEnabled();
    await next.click();
    await expectLeading(rail, 'terrapulse');
    await rail.press('End');
    await expectLeading(rail, 'vision');
    await rail.press('ArrowRight');
    await expectLeading(rail, 'terrapulse');
    await rail.press('ArrowLeft');
    await expectLeading(rail, 'vision');
    await rail.press('Home');
    await expectLeading(rail, 'terrapulse');

    await page.getByRole('button', { name: 'Frontend', exact: true }).click();
    await expectLeading(rail, 'skywatch');
    await expect(rail.locator('.project-card:visible')).toHaveCount(2);
    await expect(rail.locator('#project-terrapulse')).toBeHidden();
    await expect(page.locator('#work-count')).toHaveText('Showing 2 projects: Frontend.');
    if (device === 'phone') {
      await prev.click();
      await expectLeading(rail, 'vision');
      await next.click();
      await expectLeading(rail, 'skywatch');
      await expect(range).toHaveText('01 / 02');
    } else {
      await expect(page.locator('#gallery-controls')).toBeHidden();
      await expect(range).toHaveText('01–02 / 02');
      expect(await rail.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    await page.getByRole('button', { name: 'All work', exact: true }).click();
    await expect(range).toHaveText(initialRange);
    await expectLeading(rail, 'terrapulse');
  });
}

test('native horizontal wheel passes through the seam in either direction, for multiple laps; vertical wheel still scrolls the page', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#projects');
  const rail = page.locator('#project-grid');
  const stride = await rail.evaluate((el) => el.children[1].offsetLeft - el.children[0].offsetLeft);
  const box = await rail.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 60);
  const y = await page.evaluate(() => scrollY);
  await page.mouse.wheel(-stride / 2, 0); // Dragging back from the first reveals the outgoing last card.
  await expectSeam(rail);
  await page.mouse.wheel(-stride / 2, 0);
  await expectLeading(rail, 'vision');
  await page.mouse.wheel(stride / 2, 0);
  await expectSeam(rail); // No blank gutter and no rewind between the outgoing Vision and incoming TerraPulse.
  await page.mouse.wheel(stride / 2, 0);
  await expectLeading(rail, 'terrapulse');
  let index = 0;
  for (const step of [5, -5]) {
    for (let i = 0; i < 8; i++) {
      await page.mouse.wheel(step * stride, 0);
      index = (index + step + ids.length) % ids.length;
      await expectLeading(rail, ids[index]);
    }
  }
  expect(await page.evaluate(() => scrollY)).toBe(y);
  await page.mouse.wheel(0, 280);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y + 10);
});

test.describe('touch input', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test('mid-swipe, Vision is still leaving as TerraPulse enters; no case opens', async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Uses Chromium native touch input');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/#projects');
    const rail = page.locator('#project-grid');
    await rail.press('End');
    await expectLeading(rail, 'vision');
    const box = await rail.boundingBox();
    const start = box.x + box.width - 35,
      y = box.y + 90;
    const pageY = await page.evaluate(() => scrollY);
    const cdp = await context.newCDPSession(page);
    const touch = (type, x) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x == null ? [] : [{ x, y }] });
    await touch('touchStart', start);
    for (const dx of [25, 50, 80, 115, 150]) await touch('touchMove', start - dx);
    await expectSeam(rail); // Before lifting the finger, not a jump after touchend.
    await expect(rail).toHaveAttribute('data-edge-flow', 'forward');
    await touch('touchEnd');
    expect(await page.evaluate(() => scrollY)).toBe(pageY);
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  });
});

test('smooth navigation wraps and keeps rapid key presses and dialog focus on the original links', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/#projects');
  const rail = page.locator('#project-grid');
  await expect(rail).toHaveCSS('scroll-behavior', 'smooth');
  await rail.press('ArrowLeft');
  await expectLeading(rail, 'vision');
  for (let i = 0; i < 3; i++) await rail.press('ArrowRight');
  await expectLeading(rail, 'sage');
  await rail.press('Home');
  await expectLeading(rail, 'terrapulse');
  await page.keyboard.press('Tab');
  const opener = rail.getByRole('link', { name: 'Explore TerraPulse case study' });
  await expect(opener).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'TerraPulse', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
});

test('resizing preserves a wrapped position and enables or removes looping when the filtered set changes fit', async ({
  page,
}) => {
  await page.goto('/#project-vision');
  const rail = page.locator('#project-grid');
  await expectLeading(rail, 'vision');
  await page.setViewportSize({ width: 390, height: 844 });
  await expectLeading(rail, 'vision');
  await expect(page.locator('#project-range')).toHaveText('06 / 06');
  await page.getByRole('button', { name: 'Frontend', exact: true }).click();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('#gallery-controls')).toBeHidden();
  await expect(page.locator('#project-range')).toHaveText('01–02 / 02');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Previous project' }).click();
  await expectLeading(rail, 'vision');
  await expect(page.locator('#project-range')).toHaveText('02 / 02');
});

test('printing a wrapped gallery puts the six original cards back in reading order', async ({
  page,
}) => {
  await page.goto('/#projects');
  const rail = page.locator('#project-grid');
  await rail.press('End');
  await expectLeading(rail, 'vision');
  await page.emulateMedia({ media: 'print' });
  const printed = await rail.evaluate((el) => ({
    fits: el.scrollWidth === el.clientWidth,
    order: [...el.children]
      .sort((a, b) => a.offsetTop - b.offsetTop || a.offsetLeft - b.offsetLeft)
      .map((card) => card.id),
  }));
  expect(printed).toEqual({ fits: true, order: ids.map((id) => `project-${id}`) });
});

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
