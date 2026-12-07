import { projectParticles } from './project-particles.js';

const mod = (value, count) => ((value % count) + count) % count;
const pad = (n) => String(n).padStart(2, '0');
const span = (first, last) => (first === last ? pad(first) : `${pad(first)}–${pad(last)}`);

// Empty grid columns give native scrolling room in both directions. No cloned cards or links.
const middleLap = 5;

export function initProjectRail(rail, cards) {
  const $ = (id) => document.getElementById(id);
  const prev = $('project-prev'),
    next = $('project-next'),
    range = $('project-range');
  const filters = [...document.querySelectorAll('[data-filter]')];
  const print = matchMedia('print');
  const particles = projectParticles(rail);
  let previousLeft = 0;
  let shown = cards,
    width = 0,
    cardWidth = 0,
    stride = 0,
    period = 0;
  let position = Math.max(
    0,
    cards.findIndex((card) => `#${card.id}` === location.hash),
  );
  let target = null; // Pending button/key destination, so repeated presses advance during smooth scrolling.
  $('project-total').textContent = pad(cards.length);

  function paint(left) {
    const count = shown.length;
    position = mod(left / stride, count);
    // Put each original in the lap nearest the viewport center. A card changes columns
    // only when BOTH its old and its new position are outside the visible window.
    const center = (left + (width - cardWidth) / 2) / stride;
    shown.forEach((card, i) => {
      const lap = Math.round((center - i) / count);
      const slot = String(1 + i + lap * count); // CSS grid lines start at 1.
      if (card.style.getPropertyValue('--loop-slot') !== slot)
        card.style.setProperty('--loop-slot', slot);
    });
    // Count visible centers, not the sliver of the next cover. Split the range at the seam.
    const firstSlot = Math.ceil((left - cardWidth / 2) / stride);
    const lastSlot = Math.max(firstSlot, Math.floor((left + width - cardWidth / 2) / stride));
    const first = 1 + mod(firstSlot, count),
      last = 1 + mod(lastSlot, count);
    const visible = first <= last ? span(first, last) : `${span(first, count)}, ${span(1, last)}`;
    const label = `${visible} / ${pad(count)}`;
    if (range.textContent !== label) range.textContent = label;
  }

  function sync(settled = false) {
    if (!period || print.matches || !rail.clientWidth) return;
    const left = rail.scrollLeft;
    const delta = left - previousLeft; // Real travel only, not the virtual lap shift below.
    if (settled || (target !== null && Math.abs(left - target) <= 1)) target = null;
    const laps = Math.trunc(left / period - middleLap);
    // Rebase by whole laps at rest, or before an unusually long gesture reaches a real edge.
    // The visible cards (including a partly scrolled card) stay at the same screen coordinates.
    if (laps && (settled || Math.abs(laps) >= middleLap - 1)) {
      const shift = laps * period;
      rail.scrollTo({ left: left - shift, behavior: 'instant' });
      if (target !== null) {
        target -= shift;
        rail.scrollTo({ left: target });
      }
    }
    previousLeft = rail.scrollLeft;
    paint(previousLeft);
    if (delta) particles.move(delta, previousLeft, shown, cardWidth, stride);
  }

  function layout(reset = false) {
    if (print.matches || (!reset && width === rail.clientWidth)) return;
    particles.reset();
    width = rail.clientWidth;
    if (!width) return; // Offline brief is open; measure again when the portfolio is visible.
    target = null;
    if (reset) position = 0;
    rail.removeAttribute('data-looping'); // Measure the unenhanced CSS column at this breakpoint.
    const count = shown.length;
    const gap = parseFloat(getComputedStyle(rail).columnGap);
    const naturalWidth = count ? parseFloat(getComputedStyle(shown[0]).width) : 0;
    const overflow = count > 1 && count * (naturalWidth + gap) - gap > width + 1;
    $('gallery-controls').hidden = $('gallery-help').hidden = !overflow;
    prev.disabled = next.disabled = !overflow;
    if (!overflow) {
      period = position = 0;
      rail.scrollTo({ left: 0, behavior: 'instant' });
      range.textContent = count ? `${span(1, count)} / ${pad(count)}` : '00 / 00';
      return;
    }
    // For a short filtered row, reserve one offscreen card for the handoff. For example,
    // a two-project phone gallery shows one card at a time rather than needing a duplicate.
    const minimumWidth = width / (count - 1) - gap;
    rail.style.setProperty('--loop-width', `${Math.max(naturalWidth, minimumWidth)}px`);
    rail.style.setProperty('--loop-end', String((middleLap * 2 + 1) * count));
    rail.setAttribute('data-looping', '');
    cardWidth = parseFloat(getComputedStyle(shown[0]).width);
    stride = cardWidth + gap;
    period = stride * count;
    rail.scrollTo({ left: middleLap * period + position * stride, behavior: 'instant' });
    previousLeft = rail.scrollLeft;
    paint(previousLeft);
  }

  function navigate(action) {
    if (!period) return;
    const x = target ?? rail.scrollLeft;
    let slot;
    if (action === 'next') slot = Math.floor((x + 1) / stride) + 1;
    else if (action === 'prev') slot = Math.ceil((x - 1) / stride) - 1;
    else {
      const i = action === 'first' ? 0 : shown.length - 1;
      slot = i + shown.length * Math.round((x / stride - i) / shown.length);
    }
    target = slot * stride;
    rail.scrollTo({ left: target }); // CSS controls smooth vs. reduced motion.
  }
  prev.addEventListener('click', () => navigate('prev'));
  next.addEventListener('click', () => navigate('next'));
  rail.addEventListener('keydown', (event) => {
    if (
      !period ||
      event.target !== rail ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    const action = { ArrowLeft: 'prev', ArrowRight: 'next', Home: 'first', End: 'last' }[event.key];
    if (!action) return;
    event.preventDefault();
    navigate(action);
  });
  filters.forEach((button) =>
    button.addEventListener('click', () => {
      const filter = button.dataset.filter;
      filters.forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
      cards.forEach((card) => {
        card.hidden = filter !== 'all' && !card.dataset.categories.split(' ').includes(filter);
      });
      shown = cards.filter((card) => !card.hidden);
      $('work-count').textContent =
        filter === 'all'
          ? `Showing all ${shown.length} projects.`
          : `Showing ${shown.length} ${shown.length === 1 ? 'project' : 'projects'}: ${button.textContent.trim()}.`;
      layout(true);
    }),
  );
  // A native gesture or tab-to-link takes over from the previous button destination. Never capture it.
  for (const type of ['wheel', 'pointerdown', 'focusin'])
    rail.addEventListener(
      type,
      () => {
        target = null;
      },
      { passive: true },
    );
  rail.addEventListener('scroll', () => sync(), { passive: true });
  rail.addEventListener('scrollend', () => sync(true));
  if ('ResizeObserver' in window) new ResizeObserver(() => layout()).observe(rail);
  else window.addEventListener('resize', () => layout());
  layout();
}
