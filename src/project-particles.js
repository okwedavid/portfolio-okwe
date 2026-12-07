// A grainy material front and a small 2D particle field at each lip of the rail.
// Depth is measured IN from either edge: grains drift out and rise, or retrace the path to assemble.
const TILE = 160,
  BLEED = 14,
  TAIL = 520;
const clamp = (v) => Math.max(0, Math.min(1, v));
function smooth(v) {
  const t = clamp(v);
  return t * t * (3 - 2 * t);
}
const fract = (v) => v - Math.floor(v);
function front(y, side) {
  const t = (y / TILE) * Math.PI * 2 + side * 1.7;
  return 0.53 + 0.12 * Math.sin(t) + 0.09 * Math.sin(3 * t + 1) + 0.045 * Math.sin(7 * t);
}

// Make one tiny, vertically seamless alpha tile. The mask and the launch/landing sites use
// the same irregular contour, so flakes meet the actual card instead of floating over a fade.
function grainMask(random) {
  const tile = document.createElement('canvas');
  const half = 48,
    rows = TILE / 2;
  tile.width = half * 2;
  tile.height = rows;
  const g = tile.getContext('2d');
  const image = g.createImageData(tile.width, rows);
  for (let y = 0; y < rows; y++) {
    for (let side = 0; side < 2; side++) {
      const seam = front(y * 2, side);
      for (let i = 0; i < half; i++) {
        const depth = i / (half - 1);
        const coverage = smooth(0.5 + (depth - seam) * 1.85);
        const x = side ? tile.width - 1 - i : i;
        image.data[(y * tile.width + x) * 4 + 3] = coverage > random() ? 255 : 0;
      }
    }
  }
  g.putImageData(image, 0, 0);
  return `url("${tile.toDataURL()}")`;
}

export function projectParticles(rail) {
  const motion = matchMedia('screen and (prefers-reduced-motion: no-preference)');
  const contrast = matchMedia('(forced-colors: active)');
  let visible = !('IntersectionObserver' in window),
    unavailable = false;
  let layer,
    edges,
    scene,
    frame = 0,
    left = 0,
    phase = 0,
    direction = 1;
  let started = 0,
    lastMove = 0,
    lastFrame = 0;

  // Allocate only on the first eligible horizontal movement. A missing canvas/mask must
  // never hide the underlying cards or interfere with native scrolling and link activation.
  function prepare() {
    if (unavailable) return false;
    if (layer) return true;
    try {
      let seed = 73817;
      const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
      const overlay = document.createElement('div');
      overlay.className = 'project-particles';
      overlay.setAttribute('aria-hidden', 'true');
      overlay.hidden = true;
      edges = [0, 1].map(() => {
        const canvas = document.createElement('canvas');
        const g = canvas.getContext('2d');
        if (!g) throw Error('No 2D context');
        overlay.append(canvas);
        const grains = Array.from({ length: 310 }, () => ({
          row: rand(),
          start: rand(),
          rate: 0.65 + rand() * 0.85,
          offset: rand() - 0.5,
          rise: 5 + rand() * 45,
          curl: (rand() - 0.5) * 22,
          size: 1.15 + rand() ** 2 * 5.1,
          tone: rand(),
        }));
        return { g, grains };
      });
      rail.style.setProperty('--grain-tile', grainMask(rand));
      rail.style.setProperty('--grain-repeat', `${TILE}px`);
      overlay.style.setProperty('--dust-bleed', `${BLEED}px`);
      rail.before(overlay); // Zero-height sibling: no extra scroll column, tab stop or hit target.
      layer = overlay;
      return true;
    } catch {
      unavailable = true;
      return false;
    }
  }

  function measure(cards, cardWidth, stride) {
    const width = rail.clientWidth,
      height = rail.clientHeight;
    const band = Math.min(92, width * 0.21, cardWidth * 0.27);
    const strip = Math.ceil(band) + BLEED + 2,
      tall = height + 2 * BLEED;
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    layer.style.setProperty('--dust-width', `${strip}px`);
    layer.style.setProperty('--dust-height', `${tall}px`);
    const top = cards[0].offsetTop,
      cardHeight = cards[0].offsetHeight;
    for (const [side, { g, grains }] of edges.entries()) {
      for (const p of grains) {
        p.y0 = 3 + p.row * (cardHeight - 6);
        p.seam = front(top + p.y0, side) + p.offset * 0.34;
      }
      const w = Math.round(strip * dpr),
        h = Math.round(tall * dpr);
      if (g.canvas.width !== w || g.canvas.height !== h) {
        g.canvas.width = w;
        g.canvas.height = h;
      }
      g.setTransform(w / strip, 0, 0, h / tall, 0, 0);
    }
    const materials = cards.map((card) => ({
      image: card.querySelector('.project-image img'),
      accent: getComputedStyle(card).getPropertyValue('--accent').trim(),
    }));
    return {
      width,
      cardWidth,
      stride,
      strip,
      tall,
      band,
      materials,
      top,
      cardHeight,
      coverHeight: cards[0].querySelector('.project-image').offsetHeight,
    };
  }

  // Lazy-loaded covers may become ready mid-gesture. Cache the crop once per cover/size,
  // outside the particle loop, and use the card palette until the image is available.
  function updateCrops() {
    for (const m of scene.materials) {
      const { image } = m;
      if (m.texel || !image.complete || !image.naturalWidth) continue;
      m.texel = Math.min(
        image.naturalWidth / scene.cardWidth,
        image.naturalHeight / scene.coverHeight,
      );
      m.sx = (image.naturalWidth - scene.cardWidth * m.texel) / 2;
      m.sy = (image.naturalHeight - scene.coverHeight * m.texel) / 2;
    }
  }

  function drawEdge({ g, grains }, side, band, strength) {
    const { strip, tall, width, stride, cardWidth, cardHeight, coverHeight, materials, top } =
      scene;
    const inward = side ? -1 : 1;
    g.clearRect(0, 0, strip, tall);
    const count = Math.min(grains.length, Math.ceil(cardHeight * 0.94));
    for (let i = 0; i < count; i++) {
      const p = grains[i];
      const y0 = p.y0,
        root = band * p.seam;
      const trackX = left + (side ? width - root : root);
      const slot = Math.floor(trackX / stride),
        localX = trackX - slot * stride;
      if (localX >= cardWidth) continue; // No material comes from an empty inter-card gap.
      const { image, accent, texel, sx, sy } =
        materials[((slot % materials.length) + materials.length) % materials.length];
      const t = fract(p.start + inward * phase * p.rate);
      const flight = t * t;
      const depth = root - (root + BLEED + 5) * flight;
      const x = side ? strip - BLEED - depth : BLEED + depth;
      const y = BLEED + top + y0 + flight * (p.curl * Math.sin(p.start * 6 + t * 5) - p.rise);
      const size = p.size * (1 - 0.7 * t);
      const opacity = strength * Math.min(1, t * 12, (1 - t) * 6);
      // A few airborne grains leave thin wind trails; the chips at the card face stay crisp.
      if (p.tone > 0.92 && t > 0.36) {
        const trail = (2 + p.rate * 5) * flight;
        g.globalAlpha = opacity * 0.35;
        g.strokeStyle = accent;
        g.lineWidth = 0.8;
        g.beginPath();
        g.moveTo(x + direction * trail, y + direction * inward * trail * 0.55);
        g.lineTo(x, y);
        g.stroke();
      }
      g.globalAlpha = opacity;
      // Cover chips carry real pieces of the locally loaded artwork (object-fit: cover).
      // No screenshots, pixel readback, duplicate image requests or cross-origin dependencies.
      if (p.tone < 0.64 && y0 < coverHeight && texel) {
        const crop = p.size * texel;
        g.drawImage(image, sx + localX * texel, sy + y0 * texel, crop, crop, x, y, size, size);
      } else {
        g.fillStyle = p.tone > 0.91 ? '#ecf8f0' : p.tone > 0.42 ? accent : '#7b8e94';
        g.fillRect(x, y, size * (p.tone > 0.91 ? 1.5 : 1), size * 0.8);
      }
    }
    g.globalAlpha = 1;
  }

  function reset() {
    cancelAnimationFrame(frame);
    frame = 0;
    scene = null;
    rail.removeAttribute('data-edge-flow');
    rail.style.removeProperty('--grain-band');
    if (layer) layer.hidden = true;
  }
  function tick(now) {
    const remaining = lastMove + TAIL - now;
    if (
      remaining <= 0 ||
      !motion.matches ||
      contrast.matches ||
      document.hidden ||
      document.body.classList.contains('dialog-open')
    )
      return reset();
    const strength = smooth((now - started + 12) / 85) * smooth(remaining / 365);
    const band = Math.max(0.5, scene.band * strength);
    phase += direction * Math.max(0, Math.min(50, now - lastFrame)) * 0.0014;
    lastFrame = now;
    rail.style.setProperty('--grain-band', `${band.toFixed(1)}px`);
    try {
      updateCrops();
      for (let i = 0; i < edges.length; i++) drawEdge(edges[i], i, band, strength);
    } catch {
      unavailable = true; // A failed drawing surface must not leave the cards masked.
      return reset();
    }
    layer.hidden = false;
    frame = requestAnimationFrame(tick);
  }
  function move(delta, scrollLeft, cards, cardWidth, stride) {
    if (!motion.matches || contrast.matches || !visible || document.hidden || !prepare()) return;
    const now = performance.now();
    if (!scene) {
      scene = measure(cards, cardWidth, stride);
      started = lastFrame = now;
      rail.style.setProperty('--grain-band', '0.5px');
    }
    left = scrollLeft;
    direction = Math.sign(delta);
    phase += direction * Math.min(0.16, (Math.abs(delta) / cardWidth) * 0.65);
    lastMove = now;
    const flow = direction > 0 ? 'forward' : 'backward';
    if (rail.dataset.edgeFlow !== flow) rail.dataset.edgeFlow = flow;
    if (!frame) frame = requestAnimationFrame(tick);
  }
  motion.addEventListener?.('change', reset);
  contrast.addEventListener?.('change', reset);
  document.addEventListener('visibilitychange', reset);
  if ('IntersectionObserver' in window)
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (!visible) reset();
    }).observe(rail);
  return { move, reset };
}
