// The liquid cursor. The drop's edge is 48 points, each on its own spring:
// trailing points have softer springs so the back drags into a teardrop; when the
// pointer reaches a link or pill, each point's home moves onto that element's
// outline and the ink spreads out from where it touched. The same path is drawn
// into every opaque surface ([data-ink-surface]), clipped to it, so the ink sits
// under the text everywhere.

const N = 48, R = 7;           // resting drop: a 14px disc
const TARGETS = 'a[href], button, [data-jump], [data-blob]';

function outline(s, a, b, r) {   // rounded rectangle walked by arc length; a circle when a = b = r
  r = Math.min(r, a, b);
  const sx = a - r, sy = b - r, q = Math.PI * r / 2;
  const segs = [sy, q, 2 * sx, q, 2 * sy, q, 2 * sx, q, sy];
  const L = segs.reduce((x, y) => x + y, 0) || 1;
  let d = s * L, i = 0;
  while (i < segs.length - 1 && d > segs[i]) { d -= segs[i]; i++; }
  const arc = (cx, cy, t0) => { const t = t0 + (q ? d / q : 0) * Math.PI / 2; return [cx + r * Math.cos(t), cy + r * Math.sin(t)]; };
  switch (i) {
    case 0: return [a, d];
    case 1: return arc(sx, sy, 0);
    case 2: return [sx - d, b];
    case 3: return arc(-sx, sy, Math.PI / 2);
    case 4: return [-a, sy - d];
    case 5: return arc(-sx, -sy, Math.PI);
    case 6: return [-sx + d, -b];
    case 7: return arc(sx, -sy, 3 * Math.PI / 2);
    default: return [a, -sy + d];
  }
}

export function startInk(svg) {
  if (!svg) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(pointer: fine)').matches;
  // off on touch screens and for reduced motion: the native cursor and the wash selection take over
  if (!fine || reduce) { svg.remove(); return; }
  const P = { wobble: +svg.dataset.wobble || 0.75, drag: +svg.dataset.drag || 0.55, speed: +svg.dataset.speed || 2 };
  if (fine) document.documentElement.classList.add('ink-cursor');

  // one copy of the drop per opaque surface
  let layers = [];
  function collect() {
    for (const l of layers) if (l.copy) l.svg.remove();
    layers = [{ svg, path: svg.querySelector('path'), host: null }];
    for (const host of document.querySelectorAll('[data-ink-surface]')) {
      const s = svg.cloneNode(true); s.removeAttribute('data-ink');
      host.prepend(s);
      layers.push({ svg: s, path: s.querySelector('path'), host, copy: true });
    }
  }
  collect();
  addEventListener('outback:surface', () => { setTarget(null); });

  const pts = Array.from({ length: N }, (_, i) => ({ x: innerWidth / 2, y: innerHeight / 2, vx: 0, vy: 0, s: i / N, tx: 0, ty: 0, k: 0, c: 0 }));
  let px = innerWidth / 2, py = innerHeight / 2, ppx = px, ppy = py, mvx = 0, mvy = 0;
  let target = null, seen = !fine, size = 0, sizeTo = 0, press = 1, pressTo = 1;
  let rest = 1, restTo = 1;       // 1 = 14px drop, ~0.57 = 8px dot over prose, 0 = gone over text inputs
  let kbd = false;                // the blob is following the keyboard selection, not the pointer
  // round buttons pull the drop in and merge with it: the Notebook's disc, or anything marked data-pull
  const PULLS = '[data-disc], [data-pull]';
  const round = (el) => !!el?.matches?.(PULLS);
  function nearestPull() {
    let best = null;
    for (const el of document.querySelectorAll(PULLS)) {
      if (el.offsetWidth < 30) continue;   // the thin phone tab doesn't pull
      const q = el.getBoundingClientRect(), dx = q.left + q.width / 2 - px, dy = q.top + q.height / 2 - py, d = Math.hypot(dx, dy);
      if (!best || d < best.d) best = { el, q, dx, dy, d };
    }
    return best;
  }
  const help = document.getElementById('help');

  const usable = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    // ordinary targets are small (links, rows); data-blob="wide" lets a big title be wrapped too
    const wide = el.dataset?.blob === 'wide';
    return r.width > 0 && r.width < (wide ? 1100 : 760) && r.height < (wide ? 180 : 90) ? el : null;
  };
  function setTarget(el) {
    if (target === el) return;
    target?.classList.remove('blob-on');
    if (round(target)) target.classList.remove('merged');
    target = el;
    if (round(el)) el.classList.add('merged');
    else if (el) setTimeout(() => { if (target === el) el.classList.add('blob-on'); }, 80);
  }
  function restFor(el) {
    if (!el?.closest) return 1;
    if (el.closest('input, textarea, select, [contenteditable]')) return 0;
    if (el.closest('.note') && !el.closest(TARGETS)) return 0.57;
    return 1;
  }
  const snapTo = (x, y) => { for (const p of pts) { p.x = x; p.y = y; p.vx = p.vy = 0; } };

  // what is under the pointer decides the blob's size and target
  function hit(under) {
    restTo = restFor(under);
    let el = usable(under?.closest?.(TARGETS));
    // a round button pulls: once the drop's edge is within 12px of it, they merge
    if (!el && fine) {
      const n = nearestPull();
      if (n && n.d - n.q.width / 2 - R < 12) el = n.el;
    }
    setTarget(el);
  }
  // the page can move under a still pointer (scrolling, search filtering the lists): look again
  let lastHit = 0;
  function rehit() {
    if (!seen || kbd) return;
    lastHit = performance.now();
    hit(document.elementFromPoint(px, py));
  }
  addEventListener('pointermove', (e) => {
    px = e.clientX; py = e.clientY;
    if (e.pointerType === 'mouse') {
      if (!seen) { seen = true; ppx = px; ppy = py; snapTo(px, py); }
      sizeTo = 1; kbd = false; lastHit = performance.now();
      hit(e.target);
    }
  }, { passive: true });
  addEventListener('scroll', () => requestAnimationFrame(rehit), { passive: true, capture: true });
  addEventListener('input', () => requestAnimationFrame(rehit), { capture: true });
  addEventListener('outback:select', (e) => {
    if (!fine) return;
    kbd = !!e.detail; setTarget(e.detail ? usable(e.detail) : null);
  });
  addEventListener('pointerdown', (e) => {
    px = e.clientX; py = e.clientY; pressTo = 0.9; setTimeout(() => { pressTo = 1; }, 120);
    if (e.pointerType !== 'mouse') { ppx = px; ppy = py; snapTo(px, py); size = 0.2; sizeTo = 1; setTarget(usable(e.target.closest?.(TARGETS))); }
  });
  addEventListener('pointerup', (e) => {
    pressTo = 1;
    if (e.pointerType !== 'mouse') setTimeout(() => { setTarget(null); sizeTo = 0; }, 450);
  });
  document.addEventListener('pointerleave', () => { sizeTo = 0; setTarget(null); });

  addEventListener('scroll', () => { if (!fine) { setTarget(null); sizeTo = 0; } }, { passive: true, capture: true });

  function step(dt) {
    if (performance.now() - lastHit > 150) rehit();
    mvx += ((px - ppx) / dt - mvx) * Math.min(1, dt * 14);
    mvy += ((py - ppy) / dt - mvy) * Math.min(1, dt * 14);
    ppx = px; ppy = py;
    const helpOpen = help && !help.hidden;
    size += ((helpOpen ? 0 : sizeTo) - size) * Math.min(1, dt * 10);
    rest += (restTo - rest) * Math.min(1, dt * 12);
    press += (pressTo - press) * Math.min(1, dt * 18);
    let cx, cy, a, b, r;
    if (target && target.isConnected && target.getClientRects().length) {
      const q = target.getBoundingClientRect(), isRound = round(target);
      // breathing room that grows with the target: a little for a row of text, more for a big title
      const padX = isRound ? 2 : Math.min(18, Math.max(8, q.height * 0.45)), padY = isRound ? 2 : Math.min(10, Math.max(3, q.height * 0.18));
      a = q.width / 2 + padX; b = q.height / 2 + padY; r = isRound ? b : Math.min(b, 28);   // tall targets get rounded corners, not a stadium
      const lean = kbd ? 0 : 1;
      cx = q.left + q.width / 2 + (px - (q.left + q.width / 2)) * 0.04 * lean;
      cy = q.top + q.height / 2 + (py - (q.top + q.height / 2)) * 0.1 * lean;
    } else {
      if (target) setTarget(null);
      const k = R * size * press * rest; a = b = r = Math.max(0.01, k); cx = px; cy = py;
      // drawn toward a round button when it is near: target = pointer + k (button - pointer), k = 0.3 (1 - d/120)^2
      if (fine) {
        const n = nearestPull();
        if (n && n.d < 120) { const kk = 0.3 * (1 - n.d / 120) ** 2; cx += kk * n.dx; cy += kk * n.dy; }
      }
    }
    const speed = Math.hypot(mvx, mvy), f = target ? 0 : Math.min(1, speed / 1400);
    const ux = speed ? mvx / speed : 0, uy = speed ? mvy / speed : 0;
    const k0 = 720 * P.speed * P.speed, zeta = 1.05 - 0.8 * P.wobble;
    for (const p of pts) {
      const [ox, oy] = outline(p.s, a, b, r);
      p.tx = cx + ox; p.ty = cy + oy;
      const ol = Math.hypot(ox, oy) || 1, cos = (ox * ux + oy * uy) / ol;
      let k = k0 * (1 - f * P.drag * (1 - cos) / 2);
      if (target && !kbd) { const d = Math.hypot(p.tx - px, p.ty - py); k *= 0.35 + 0.65 * Math.exp(-d / 140); }
      const far = Math.min(1, Math.hypot(p.tx - p.x, p.ty - p.y) / (R * 3));
      p.k = k; p.c = 2 * Math.sqrt(k) * (zeta + (Math.max(1, zeta) - zeta) * far);
    }
    for (let i = 0; i < N; i++) {
      const p = pts[i], l = pts[(i + N - 1) % N], n = pts[(i + 1) % N], sm = p.k * 0.25;
      p.vx += ((p.tx - p.x) * p.k - p.vx * p.c + ((l.x + n.x) / 2 - p.x) * sm) * dt;
      p.vy += ((p.ty - p.y) * p.k - p.vy * p.c + ((l.y + n.y) / 2 - p.y) * sm) * dt;
    }
    for (const p of pts) { p.x += p.vx * dt; p.y += p.vy * dt; }
  }
  function pathData() {
    let d = '';
    for (let i = 0; i < N; i++) {
      const p0 = pts[(i + N - 1) % N], p1 = pts[i], p2 = pts[(i + 1) % N], p3 = pts[(i + 2) % N];
      if (!i) d = `M${p1.x.toFixed(1)},${p1.y.toFixed(1)}`;
      d += `C${(p1.x + (p2.x - p0.x) / 6).toFixed(1)},${(p1.y + (p2.y - p0.y) / 6).toFixed(1)} ${(p2.x - (p3.x - p1.x) / 6).toFixed(1)},${(p2.y - (p3.y - p1.y) / 6).toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
    }
    return d + 'Z';
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.033, (now - last) / 1000); last = now;
    const sub = 3;
    if (reduce) { step(1 / 60); for (const p of pts) { p.x = p.tx; p.y = p.ty; p.vx = p.vy = 0; } }
    else for (let i = 0; i < sub; i++) step(dt / sub);
    const d = size < 0.02 && !target ? '' : pathData();
    for (const l of layers) {
      if (l.host) {
        if (l.host.hidden) continue;
        const r = l.host.getBoundingClientRect();
        l.svg.style.clipPath = `inset(${Math.max(0, r.top)}px ${Math.max(0, innerWidth - r.right)}px ${Math.max(0, innerHeight - r.bottom)}px ${Math.max(0, r.left)}px)`;
      }
      l.path.setAttribute('d', d);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
