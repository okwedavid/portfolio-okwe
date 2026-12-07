import { test, expect } from '@playwright/test';

test.use({ reducedMotion: 'no-preference', viewport: { width: 390, height: 844 } });

async function openGallery(page) {
  await page.goto('/#projects');
  const rail = page.getByRole('region', { name: 'Project gallery' });
  await rail.scrollIntoViewIfNeeded();
  return rail;
}

// Inspect actual painted pixels rather than just checking that canvas elements exist.
async function sampleStrips(rail) {
  return rail.evaluate(async (el) => {
    const canvases = [...document.querySelectorAll('.project-particles canvas')];
    const read = (canvas) => {
      const rgba = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let ink = 0,
        hash = 0;
      for (let i = 3; i < rgba.length; i += 4) {
        if (rgba[i] > 10) ink++;
        hash = (Math.imul(hash, 31) + rgba[i]) | 0;
      }
      return { ink, hash };
    };
    const before = canvases.map(read);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return canvases.map((c, i) => ({
      painted: before[i].ink > 0,
      moving: read(c).hash !== before[i].hash,
      narrow: c.getBoundingClientRect().width < el.clientWidth / 3,
    }));
  });
}

test('at the wrap, both lips shed or gather moving material without blocking the real case links', async ({
  page,
}) => {
  const rail = await openGallery(page);
  const layer = page.locator('.project-particles');
  await expect(layer).toHaveCount(0);
  const box = await rail.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 80);
  await page.mouse.wheel(-160, 0); // Vision enters from the left of TerraPulse.
  await expect(rail).toHaveAttribute('data-edge-flow', 'backward');
  await expect(layer).toHaveAttribute('aria-hidden', 'true');
  await expect(layer.locator('canvas').first()).toBeVisible();
  await page.waitForFunction(
    () =>
      parseFloat(document.querySelector('#project-grid').style.getPropertyValue('--grain-band')) >
      20,
  );
  expect(await sampleStrips(rail)).toEqual(
    Array(2).fill({ painted: true, moving: true, narrow: true }),
  );
  expect(await rail.evaluate((el) => getComputedStyle(el).maskImage)).not.toBe('none');

  await page.mouse.wheel(52, 0); // Now Vision blows away on the left and TerraPulse assembles on the right.
  await expect(rail).toHaveAttribute('data-edge-flow', 'forward');
  expect(await layer.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.mouse.click(box.x + 24, box.y + 80); // Through the animated lip, not the center of the card.
  await expect(page.getByRole('dialog', { name: 'Vision', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(rail.locator('#project-vision .project-open')).toBeFocused();
});

test('a physical lap reset does not reverse the wind or keep drawing after scrolling stops', async ({
  page,
}) => {
  const rail = await openGallery(page);
  await rail.evaluate((el) => {
    const stride = el.children[1].offsetLeft - el.children[0].offsetLeft;
    window.flows = [];
    new MutationObserver(() => {
      if (el.dataset.edgeFlow) window.flows.push(el.dataset.edgeFlow);
    }).observe(el, { attributes: true, attributeFilter: ['data-edge-flow'] });
    el.scrollBy({ left: stride * (el.children.length + 0.5), behavior: 'instant' });
  });
  await expect(rail).toHaveAttribute('data-edge-flow', 'forward');
  await expect(rail).not.toHaveAttribute('data-edge-flow', /.+/);
  expect(await page.evaluate(() => [...new Set(window.flows)])).toEqual(['forward']);
  await expect(rail).toHaveCSS('mask-image', 'none');
  await expect(page.locator('.project-particles canvas').first()).toBeHidden();
  await expect(rail.getByRole('link')).toHaveCount(12);
});

test('motion preferences, print and a filter that fits remove the effect without disabling the gallery', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const rail = await openGallery(page);
  await rail.press('End');
  await expect(page.locator('#project-range')).toHaveText('06 / 06');
  await expect(page.locator('.project-particles')).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await rail.press('ArrowRight');
  await expect(rail).toHaveAttribute('data-edge-flow', 'forward');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(rail).toHaveCSS('mask-image', 'none');
  await expect(page.locator('.project-particles canvas').first()).toBeHidden();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await rail.press('End');
  await expect(rail).toHaveAttribute('data-edge-flow', /forward|backward/);
  await page.emulateMedia({ media: 'print' });
  await expect(rail).toHaveCSS('mask-image', 'none');
  await expect(page.locator('.project-particles canvas').first()).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Frontend', exact: true }).click();
  await expect(page.locator('#project-range')).toHaveText('01–02 / 02');
  await expect(rail).not.toHaveAttribute('data-edge-flow', /.+/);
  await expect(page.locator('.project-particles canvas').first()).toBeHidden();
});

test('blocked 2D surfaces leave working, unmasked projects', async ({ page }) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      if (type === '2d') return null;
      return get.call(this, type, ...args);
    };
  });
  const rail = await openGallery(page);
  await page.getByRole('button', { name: 'Previous project' }).click();
  await expect(page.locator('#project-range')).toHaveText('06 / 06');
  await expect(rail).toHaveCSS('mask-image', 'none');
  await expect(page.locator('.project-particles')).toHaveCount(0);
  await rail.locator('#project-vision .project-open').click();
  await expect(page.getByRole('dialog', { name: 'Vision', exact: true })).toBeVisible();
});
