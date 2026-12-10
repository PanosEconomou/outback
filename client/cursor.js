// The liquid cursor. The drop's edge is 48 points, each on its own spring:
// trailing points have softer springs so the back drags into a teardrop; when the
// pointer reaches a link or pill, each point's home moves onto that element's
// outline and the ink spreads out from where it touched. The same path is drawn
// into every opaque surface ([data-ink-surface]), clipped to it, so the ink sits
// under the text everywhere.
//
// A pool: an element can ask the ink to spread into its shape (outback:pool, detail { el, from }).
// The drop pours out of `from` into `el`'s rounded rectangle and stays there as its background;
// a fresh drop forms at the pointer and is drawn in the on-accent colour wherever it is inside the
// pool. outback:pool with no detail drains it back into `from`; outback:pool-gone says it is done.

const N = 48, R = 7;           // resting drop: a 14px disc
const TARGETS = 'a[href], button, [data-jump], [data-blob]';   // [data-lure] titles attract without being wrapped (below)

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

  // one copy of the drop per opaque surface. Each copy holds the pool, the drop, and the drop again
  // in the on-accent colour clipped to the pool
  svg.innerHTML = '<defs><clipPath><path /></clipPath></defs><path class="ink-pool" /><path class="ink-drop" /><path class="ink-in" />';
  let layers = [];
  const layer = (s, host, i) => {
    const id = `ink-pool-${i}`;
    s.querySelector('clipPath').id = id;
    s.querySelector('.ink-in').setAttribute('clip-path', `url(#${id})`);
    return { svg: s, host, copy: !!host, drop: s.querySelector('.ink-drop'), pool: s.querySelector('.ink-pool'), inn: s.querySelector('.ink-in'), clip: s.querySelector('clipPath path') };
  };
  function collect() {
    for (const l of layers) if (l.copy) l.svg.remove();
    layers = [layer(svg, null, 0)];
    for (const host of document.querySelectorAll('[data-ink-surface]')) {
      const s = svg.cloneNode(true); s.removeAttribute('data-ink');
      host.prepend(s);
      layers.push(layer(s, host, layers.length));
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
  // linked titles (and anything marked data-lure) are never wrapped. Near one the drop grows and
  // turns liquid: its motion splits into the centre of mass, on a stiffer spring that keeps up with
  // the pointer, and the shape about it, on a soft, lightly damped spring. Moving, the front is
  // pulled harder than the back, so it stretches into a tail; stopping, it flows back round. It is
  // also drawn a few pixels toward the title
  const LURES = '[data-lure]', LURE_D = 70;
  function nearestLure() {
    let best = null;
    for (const el of document.querySelectorAll(LURES)) {
      const q = el.getBoundingClientRect();
      if (!q.width || q.bottom < -LURE_D || q.top > innerHeight + LURE_D) continue;
      const nx = Math.max(q.left, Math.min(px, q.right)), ny = Math.max(q.top, Math.min(py, q.bottom));
      const dx = nx - px, dy = ny - py, d = Math.hypot(dx, dy);
      if (!best || d < best.d) best = { dx, dy, d };
    }
    return best;
  }
  let lure = 0, lux = 0, luy = 0, lud = 0;   // smoothed: how runny (0..1), which way the title is, how far
  let still = 0, clock = 0;                  // how long the pointer has rested (0..1, slow up, fast down)
  const help = document.getElementById('help');

  // ---- the pool ----
  let pool = null;
  const fromCircle = (el) => { const f = el.getBoundingClientRect(); return { x: f.left + f.width / 2, y: f.top + f.height / 2, a: Math.max(f.width, f.height) / 2 + 2, f }; };
  addEventListener('outback:pool', (e) => {
    const d = e.detail;
    if (d?.el && d.from && fine) {
      const o = fromCircle(d.from);
      pool = { el: d.el, from: d.from, open: true, t: 0, radius: d.radius ?? 24,
        pts: Array.from({ length: N }, (_, i) => { const [ox, oy] = outline(i / N, o.a, o.a, o.a); return { x: o.x + ox, y: o.y + oy, vx: 0, vy: 0, s: i / N }; }) };
      setTarget(null); snapTo(px, py); size = 0;   // the drop pours in; a fresh one forms at the pointer
    } else if (pool?.open) { pool.open = false; pool.t = 0; }
  });
  function endPool(over) {
    const was = pool; pool = null;
    dispatchEvent(new CustomEvent('outback:pool-gone'));
    // drained back with the pointer on it: the pool becomes the drop, already wrapped round the button
    if (over) { pts.forEach((p, i) => { p.x = was.pts[i].x; p.y = was.pts[i].y; p.vx = p.vy = 0; }); size = 1; hit(document.elementFromPoint(px, py)); }
  }
  function stepPool(dt) {
    const o = fromCircle(pool.from);
    let cx, cy, a, b, r;
    pool.t += dt;
    if (pool.open) {
      const q = pool.el.getBoundingClientRect();
      cx = q.left + q.width / 2; cy = q.top + q.height / 2; a = q.width / 2; b = q.height / 2; r = pool.radius;
    } else {
      const over = seen && px >= o.f.left && px <= o.f.right && py >= o.f.top && py <= o.f.bottom;
      const s = over || pool.t < 0.3 ? 1 : Math.max(0, 1 - (pool.t - 0.3) / 0.22);
      cx = o.x; cy = o.y; a = b = r = Math.max(0.01, o.a * s);
      if ((over && pool.t > 0.45) || (!s && pool.t > 0.6)) { endPool(over); return; }
    }
    // overdamped, and the far side arrives later, so it spreads out of the button like poured ink
    for (const p of pool.pts) {
      const [ox, oy] = outline(p.s, a, b, r);
      p.tx = cx + ox; p.ty = cy + oy;
      p.k = 240 * (0.4 + 0.6 * Math.exp(-Math.hypot(p.tx - o.x, p.ty - o.y) / 200));
      p.c = 2.1 * Math.sqrt(p.k);
    }
    const P_ = pool.pts;
    for (let i = 0; i < N; i++) {
      const p = P_[i], l = P_[(i + N - 1) % N], n = P_[(i + 1) % N], sm = p.k * 0.3;
      p.vx += ((p.tx - p.x) * p.k - p.vx * p.c + ((l.x + n.x) / 2 - p.x) * sm) * dt;
      p.vy += ((p.ty - p.y) * p.k - p.vy * p.c + ((l.y + n.y) / 2 - p.y) * sm) * dt;
    }
    for (const p of P_) { p.x += p.vx * dt; p.y += p.vy * dt; }
  }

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
    let el = under?.closest?.(TARGETS);
    el = usable(el?.matches(LURES) ? null : el);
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
  // The arrow is hidden only once the drop knows where the pointer is (html.ink-seen): a page that
  // loads under a still mouse hears nothing until it moves, and must not leave you with neither.
  const show = (on) => document.documentElement.classList.toggle('ink-seen', on);
  const moved = (e) => {
    px = e.clientX; py = e.clientY;
    if (e.pointerType === 'mouse') {
      if (!seen) { seen = true; show(true); ppx = px; ppy = py; snapTo(px, py); }
      sizeTo = 1; kbd = false; lastHit = performance.now();
      hit(e.target);
    }
  };
  addEventListener('pointermove', moved, { passive: true });
  addEventListener('pointerover', moved, { passive: true });   // some browsers send this on load, unmoved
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

  // a click that loads another page leaves the pointer where it was, but the new page hears nothing
  // until it moves: carry the position over, so the drop is there at once
  const KEEP = 'outback:pointer';
  const keep = () => { if (seen && fine) try { sessionStorage.setItem(KEEP, JSON.stringify({ x: px, y: py, w: innerWidth, h: innerHeight, t: Date.now() })); } catch {} };
  addEventListener('pointerdown', keep);
  addEventListener('pagehide', keep);
  function carried() {
    try {
      const k = JSON.parse(sessionStorage.getItem(KEEP) || 'null');
      if (fine && !seen && k && Date.now() - k.t < 10000 && k.w === innerWidth && k.h === innerHeight) {
        px = ppx = k.x; py = ppy = k.y; seen = true; show(true); snapTo(px, py); sizeTo = 1;
        requestAnimationFrame(rehit);
      }
    } catch {}
  }
  carried();
  // back/forward restores the page as it was left, drop and all: start again from not knowing
  addEventListener('pageshow', (e) => {
    if (!e.persisted || !fine) return;
    seen = false; show(false); size = sizeTo = 0; setTarget(null);
    carried();
  });

  addEventListener('scroll', () => { if (!fine) { setTarget(null); sizeTo = 0; } }, { passive: true, capture: true });

  function step(dt) {
    if (pool) stepPool(dt);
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
      const L = fine && !kbd ? nearestLure() : null;
      const near = L && L.d < LURE_D ? 1 - L.d / LURE_D : 0, t = near * near * (3 - 2 * near);
      lure += (t - lure) * Math.min(1, dt * 5);
      if (L && L.d > 1) { lux += (L.dx / L.d - lux) * Math.min(1, dt * 8); luy += (L.dy / L.d - luy) * Math.min(1, dt * 8); }
      lud += ((L ? Math.min(L.d, 40) : 0) - lud) * Math.min(1, dt * 8);
      // a puddle: at rest it slowly spreads out, moving it gathers itself up
      const k = R * size * press * rest * (1 + lure * (0.3 + 0.45 * still)); a = b = r = Math.max(0.01, k); cx = px; cy = py;
      // the slight pull: at most ~5px, strongest a little way out, nothing once on the title
      if (lure > 0.01) { const s = 0.14 * lure * lud; cx += lux * s; cy += luy * s; }
      // drawn toward a round button when it is near: target = pointer + k (button - pointer), k = 0.3 (1 - d/120)^2
      if (fine) {
        const n = nearestPull();
        if (n && n.d < 120) { const kk = 0.3 * (1 - n.d / 120) ** 2; cx += kk * n.dx; cy += kk * n.dy; }
      }
    }
    const runny = target ? 0 : lure;
    clock += dt;
    const speed = Math.hypot(mvx, mvy), f = target ? 0 : Math.min(1, speed / (1400 - 400 * runny));
    const ux = speed ? mvx / speed : 0, uy = speed ? mvy / speed : 0;
    const zeta = 1.05 - 0.8 * P.wobble, k0 = 720 * P.speed * P.speed, drag = P.drag;
    // the liquid model: centre spring kc (fast, damping 0.75), shape spring ks (soft, damping 0.5)
    const kc = k0 * 1.5, cc = 2 * Math.sqrt(kc) * 0.75, ks = k0 * 0.42, cs = 2 * Math.sqrt(ks) * 0.5;
    const fl = Math.min(1, speed / 900);
    still += ((speed < 40 ? 1 : 0) - still) * Math.min(1, dt * (speed < 40 ? 0.9 : 7));
    // the puddle's edge is never a circle: a few slow, drifting lobes, deeper the longer it rests
    const A2 = runny * (0.08 + 0.07 * still), A3 = runny * (0.06 + 0.06 * still), A5 = runny * (0.025 + 0.03 * still);
    const f2 = clock * 0.45, f3 = -clock * 0.7 + 1.3, f5 = clock * 1.1 + 2.1;
    let Cx = 0, Cy = 0, Vx = 0, Vy = 0;
    if (runny > 0.001) { for (const p of pts) { Cx += p.x; Cy += p.y; Vx += p.vx; Vy += p.vy; } Cx /= N; Cy /= N; Vx /= N; Vy /= N; }
    for (const p of pts) {
      let [ox, oy] = outline(p.s, a, b, r);
      if (A2) { const th = p.s * 2 * Math.PI, m = 1 + A2 * Math.sin(2 * th + f2) + A3 * Math.sin(3 * th + f3) + A5 * Math.sin(5 * th + f5); ox *= m; oy *= m; }
      p.tx = cx + ox; p.ty = cy + oy; p.ox = ox; p.oy = oy;
      const ol = Math.hypot(ox, oy) || 1, cos = (ox * ux + oy * uy) / ol;
      p.cos = cos;
      let k = k0 * (1 - f * drag * (1 - cos) / 2);   // trailing points are softer: the teardrop
      if (target && !kbd) { const d = Math.hypot(p.tx - px, p.ty - py); k *= 0.35 + 0.65 * Math.exp(-d / 140); }
      const far = Math.min(1, Math.hypot(p.tx - p.x, p.ty - p.y) / (R * 3));
      p.k = k; p.c = 2 * Math.sqrt(k) * (zeta + (Math.max(1, zeta) - zeta) * far);
    }
    for (let i = 0; i < N; i++) {
      const p = pts[i], l = pts[(i + N - 1) % N], n = pts[(i + 1) % N];
      let fx = (p.tx - p.x) * p.k - p.vx * p.c, fy = (p.ty - p.y) * p.k - p.vy * p.c;
      if (runny > 0.001) {
        const w = 1 + 0.3 * fl * p.cos;   // the front feels the pull more than the back
        const kb = ks * (1 - 0.7 * fl * (1 - p.cos) / 2);   // the back holds its shape less: a tail
        const lx = kc * w * (cx - Cx) - cc * Vx + kb * (Cx + p.ox - p.x) - cs * (p.vx - Vx);
        const ly = kc * w * (cy - Cy) - cc * Vy + kb * (Cy + p.oy - p.y) - cs * (p.vy - Vy);
        fx += (lx - fx) * runny; fy += (ly - fy) * runny;
      }
      const sm = (p.k + (ks - p.k) * runny) * 0.25;
      p.vx += (fx + ((l.x + n.x) / 2 - p.x) * sm) * dt;
      p.vy += (fy + ((l.y + n.y) / 2 - p.y) * sm) * dt;
    }
    for (const p of pts) { p.x += p.vx * dt; p.y += p.vy * dt; }
  }
  function pathData(pts) {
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
    const d = size < 0.02 && !target ? '' : pathData(pts), pd = pool ? pathData(pool.pts) : '';
    for (const l of layers) {
      if (l.host) {
        if (l.host.hidden) continue;
        const r = l.host.getBoundingClientRect(), s = l.svg.getBoundingClientRect();
        // inside a transformed element (a card growing on hover) the fixed svg is laid out in that
        // element and scaled with it: a viewBox equal to its box on screen maps it back to the
        // viewport, and the clip is converted into its own, unscaled box
        const moved = Math.abs(s.left) > 0.5 || Math.abs(s.top) > 0.5 || Math.abs(s.width - innerWidth) > 0.5 || Math.abs(s.height - innerHeight) > 0.5;
        if (moved) { l.svg.setAttribute('viewBox', `${s.left} ${s.top} ${s.width} ${s.height}`); l.svg.setAttribute('preserveAspectRatio', 'none'); l.vb = true; }
        else if (l.vb) { l.svg.removeAttribute('viewBox'); l.vb = false; }
        const kx = innerWidth / (s.width || 1), ky = innerHeight / (s.height || 1);
        l.svg.style.clipPath = `inset(${Math.max(0, (r.top - s.top) * ky)}px ${Math.max(0, (s.right - r.right) * kx)}px ${Math.max(0, (s.bottom - r.bottom) * ky)}px ${Math.max(0, (r.left - s.left) * kx)}px)`;
      }
      l.drop.setAttribute('d', d);
      if (pd || l.pool.getAttribute('d')) { l.pool.setAttribute('d', pd); l.clip.setAttribute('d', pd); l.inn.setAttribute('d', pd ? d : ''); }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
