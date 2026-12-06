// The cards are ordinary links in a native overflow container, even without JavaScript.
// Enhance scrolling, but leave vertical wheel/touch gestures and link activation to the browser.
export function initProjectRail(rail, cards) {
  const $ = (id) => document.getElementById(id);
  const prev = $('project-prev'),
    next = $('project-next'),
    controls = $('gallery-controls'),
    range = $('project-range');
  const filters = [...document.querySelectorAll('[data-filter]')];
  const pad = (n) => String(n).padStart(2, '0');
  let shown = cards;
  $('project-total').textContent = pad(cards.length);

  function sync() {
    if (!rail.clientWidth) return; // The offline brief temporarily hides the entire portfolio.
    const left = rail.scrollLeft,
      right = left + rail.clientWidth;
    const end = rail.scrollWidth - rail.clientWidth;
    controls.hidden = end <= 1;
    $('gallery-help').hidden = controls.hidden;
    prev.disabled = left <= 1;
    next.disabled = left >= end - 1;
    // A sliver of the next cover is a scroll cue, not a whole additional project in the count.
    const inView = shown.filter((card) => {
      const middle = card.offsetLeft + card.offsetWidth / 2;
      return middle >= left && middle <= right;
    });
    if (inView.length) {
      const first = pad(shown.indexOf(inView[0]) + 1),
        last = pad(shown.indexOf(inView[inView.length - 1]) + 1);
      const label = `${first === last ? first : `${first}–${last}`} / ${pad(shown.length)}`;
      if (range.textContent !== label) range.textContent = label;
    }
  }
  function step(forward) {
    const x = rail.scrollLeft;
    const target = forward
      ? shown.find((card) => card.offsetLeft > x + 1)
      : [...shown].reverse().find((card) => card.offsetLeft < x - 1);
    rail.scrollTo({ left: target?.offsetLeft ?? (forward ? rail.scrollWidth : 0) });
  }
  prev.addEventListener('click', () => step(false));
  next.addEventListener('click', () => step(true));
  rail.addEventListener('keydown', (event) => {
    if (event.target !== rail || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    switch (event.key) {
      case 'ArrowLeft':
        step(false);
        break;
      case 'ArrowRight':
        step(true);
        break;
      case 'Home':
        rail.scrollTo({ left: 0 });
        break;
      case 'End':
        rail.scrollTo({ left: rail.scrollWidth });
        break;
      default:
        return;
    }
    event.preventDefault();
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
      rail.scrollTo({ left: 0, behavior: 'instant' });
      sync();
    }),
  );
  rail.addEventListener('scroll', sync, { passive: true });
  if ('ResizeObserver' in window) new ResizeObserver(sync).observe(rail);
  else window.addEventListener('resize', sync);
  sync();
}
