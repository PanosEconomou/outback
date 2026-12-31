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

import { respace, renumber, seed, area } from './fluid.js';
import { sessileStep } from './sessile.js';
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
      const l = layer(s, host, layers.length);
      // a see-through surface inside another one adds nothing (the outer copy shows through it), and
      // every copy repaints its stacking context: so it is left blank (the Notebook's book in its sheet)
      const bg = getComputedStyle(host), clear = /rgba\(.*,\s*0\)|transparent/.test(bg.backgroundColor) && bg.backgroundImage === 'none';
      l.idle = clear && !!host.parentElement?.closest('[data-ink-surface]');
      layers.push(l);
    }
  }
  collect();
  // the drop as a button (over a [data-go] card) floats above the page, over the text, with its arrow:
  // a second drawing of the drop on top, faded in as it swells
  const top = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  top.setAttribute('class', 'ink ink-top'); top.setAttribute('aria-hidden', 'true');
  top.innerHTML = '<path class="ink-drop" /><path class="ink-arrow" d="M-7 0h14M1-6l6 6-6 6" />';
  document.body.append(top);
  const topDrop = top.firstChild, topArrow = top.lastChild;
  let topOn = false, art = 0, artTo = 0;   // art: over a picture (opaque, it would hide the ink under it), the drop is drawn above it
  addEventListener('outback:surface', () => { setTarget(null); });

  const pts = Array.from({ length: N }, (_, i) => ({ x: innerWidth / 2, y: innerHeight / 2, vx: 0, vy: 0, s: i / N, tx: 0, ty: 0, k: 0, c: 0 }));
  let px = innerWidth / 2, py = innerHeight / 2, ppx = px, ppy = py, mvx = 0, mvy = 0, fvx = 0, fvy = 0, FVR = 60;
  let target = null, seen = !fine, size = 0, sizeTo = 0, press = 1, pressTo = 1, pressV = 0, pressAt = 0;
  let go = 0, goTo = 0, goV = 0, goX = 0, goY = 0;
  let beam = 0, beamKeep = false, lean = 0, beamT = 0, beamNow = false, bm = 0, bmV = 0, bmH = 14;   // over selectable text: an ink I-beam this tall (px), kept while selecting; its lean   // the drop as a button over a [data-go] card (0…1), and where
  let rest = 1, restTo = 1;       // 1 = 14px drop, ~0.57 = 8px dot over prose, 0 = gone over text inputs
  let kbd = false;                // the blob is following the keyboard selection, not the pointer
  // round buttons pull the drop in and merge with it: the Notebook's disc, or anything marked data-pull
  const PULLS = '[data-disc], [data-pull]';
  const round = (el) => !!el?.matches?.(PULLS);
  // (the page's round buttons and titles, looked up at most every half second: a search of a long
  // page on every pointer move was most of the cost of moving on the Notebook's home page)
  const found = {};
  const all = (sel) => { const c = found[sel], now = performance.now(); if (c && now - c.t < 500) return c.els; const els = [...document.querySelectorAll(sel)]; found[sel] = { t: now, els }; return els; };
  function nearestPull() {
    let best = null;
    for (const el of all(PULLS)) {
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
  const LURES = '[data-lure]';
  // Every number of the liquid, in one place. A site sets its own through the component's `liquid`
  // prop (data-liquid); a tuner can change them live with outback:tune { …some of them }.
  // With align, reach and hug at 0 it is the ink puddle; raised, it behaves more like a ferrofluid.
  const LQ = {
    range: 70,        // px from a title where the liquid starts
    pull: 0.14,       // how far the centre is drawn toward the title (fraction of the distance, up to 40px)
    align: 0,         // stretched along the line to the title, like a ferrofluid in a field
    reach: 0,         // the near side drawn out toward the title (rounded, never a spike)
    hug: 0,           // on the title, it spreads along the line of text
    grow: 0.3,        // bigger near a title
    spread: 0.45,     // and bigger still, resting
    settle: 0.9,      // how quickly it spreads once resting (1/s)
    tension: 0.25,    // surface tension: smooths the outline
    lobes: 1,         // how uneven the edge is
    lobeSpeed: 1,     // how fast the lobes drift
    follow: 1.5,      // stiffness of the centre's spring (×): higher keeps up better
    followDamp: 0.75, // its damping ratio: under 1 it overshoots a little
    shape: 0.42,      // stiffness of the shape about the centre (×): lower deforms more
    viscosity: 0.5,   // the shape's damping ratio: lower sloshes longer
    tail: 0.7,        // moving, the back holds its shape less: a tail
    front: 0.3,       // moving, the front is pulled harder than the back
    // The fluid (client/sessile.js): a drop of water on glass, seen from above. What you see is
    // where it touches the glass; its edge moves by the angle the water meets the glass at. The
    // pointer carries it; faster than its back can let go, it draws out a tail, which surface
    // tension takes back in. 'off' keeps the shape-holding drop above; 'titles' turns it fluid near
    // titles; 'everywhere' always.
    fluid: 'off',
    fMobility: 600,   // how fast the edge moves for a given angle: higher is runnier, tails only at high speed
    fHysteresis: 0.2, // the gap between the angles where the edge advances and recedes: higher is stickier glass
    fHold: 35,        // how firmly the pointer holds the drop (1/s): lower lets it lag and catch up
    fSmooth: 0.2,     // smooths the edge's small ripples
    fLine: 1600,      // line tension: sharp tips (a tail's) pull back and round off; the drop's own outline is untouched
    fWet: 0.67,       // titles are glass that wets better (lower angles): the drop spreads onto them
    fGrow: 1.35,      // bigger near a title
    fThick: 0.75,     // moving fast (off the titles), it may swell sideways to at most this × its resting width
    fTail: 3.8,       // and its tail reach at most this many resting radii behind it
    fSize: 1,         // the fluid drop's size (×)
    goRadius: 26,     // over a [data-go] card the drop swells to this radius (px) round an arrow
  };
  try { Object.assign(LQ, JSON.parse(svg.dataset.liquid || '{}')); } catch {}
  addEventListener('outback:tune', (e) => Object.assign(LQ, e.detail || {}));
  let lures = [];   // every title in range, for the fluid: { q, d, el }
  // the boxes of a title's lines of text (a heading's own box spans the column; its text does not),
  // measured once a frame
  const lineCache = new WeakMap();
  let lineFrame = 0;
  function lineBoxes(el) {
    const c = lineCache.get(el);
    if (c && c.f === lineFrame) return c.r;
    const range = document.createRange();
    range.selectNodeContents(el);
    const r = [...range.getClientRects()].filter((q) => q.width > 1 && q.height > 1).map((q) => ({ l: q.left, t: q.top, r: q.right, b: q.bottom }));
    lineCache.set(el, { f: lineFrame, r });
    return r;
  }
  let lureEls = [], lureFrame = -1, lureBest = null;
  function nearestLure() {
    if (lureFrame === lineFrame) return lureBest;   // (once a frame: the substeps share it)
    lureFrame = lineFrame;
    let best = null; lures = [];
    for (const el of lureEls) {
      const q = el.getBoundingClientRect();
      if (!q.width || q.bottom < -LQ.range || q.top > innerHeight + LQ.range) continue;
      const nx = Math.max(q.left, Math.min(px, q.right)), ny = Math.max(q.top, Math.min(py, q.bottom));
      const dx = nx - px, dy = ny - py, d = Math.hypot(dx, dy);
      if (!best || d < best.d) best = { dx, dy, d, q };
      if (d < LQ.range) lures.push({ q, d, el });
    }
    return (lureBest = best);
  }
  let lastL = null, fluidNow = false;        // the nearest title last step; whether the drop is fluid now
  // A fluid drop smaller than FMIN (appearing, over prose, fading out) is simulated at FMIN and drawn
  // scaled down about the pointer: a tiny drop's edge is too stiff to step stably, and growing one
  // from a speck tangles it
  const FMIN = 5;
  let fScale = 1, fcx = 0, fcy = 0, fluidT = null;   // fluidT: where the pointer's target was last frame
  // The fluid drop has its own, coarser outline (FN points: its field solve costs FN³), taken from
  // the shape-holding drop's when it takes over and handed back when it lets go
  const FN = 32, fpts = Array.from({ length: FN }, () => ({ x: 0, y: 0, vx: 0, vy: 0 }));
  const scaleAbout = (s, x, y) => { for (const p of fpts) { p.x = x + (p.x - x) * s; p.y = y + (p.y - y) * s; } };
  // the outline src, resampled evenly along its length into dst
  function resample(src, dst) {
    const n = src.length, cum = [0];
    for (let i = 0; i < n; i++) { const a = src[i], b = src[(i + 1) % n]; cum.push(cum[i] + Math.hypot(b.x - a.x, b.y - a.y)); }
    const L = cum[n] || 1;
    let j = 0;
    for (let k = 0; k < dst.length; k++) {
      const s = (L * k) / dst.length;
      while (j < n - 1 && cum[j + 1] < s) j++;
      const a = src[j], b = src[(j + 1) % n], seg = cum[j + 1] - cum[j], u = seg > 1e-9 ? (s - cum[j]) / seg : 0;
      const q = dst[k];
      q.x = a.x + (b.x - a.x) * u; q.y = a.y + (b.y - a.y) * u; q.vx = (a.vx || 0) + ((b.vx || 0) - (a.vx || 0)) * u; q.vy = (a.vy || 0) + ((b.vy || 0) - (a.vy || 0)) * u;
    }
  }
  let lure = 0, lux = 0, luy = 0, lud = 0;   // smoothed: how runny (0..1), which way the title is, how far
  let still = 0, clock = 0;                  // how long the pointer has rested (0..1, slow up, fast down)
  let onT = 0;                               // on the title itself (0..1)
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
    // (by its long and short sides, so a link set sideways, like a credit up a picture's edge, counts too)
    const long = Math.max(r.width, r.height), short = Math.min(r.width, r.height);
    return r.width > 0 && long < (wide ? 1100 : 760) && short < (wide ? 180 : 90) ? el : null;
  };
  function setTarget(el) {
    if (target === el) return;
    target?.classList.remove('blob-on');
    target?.classList.remove('merged');   // (even if it has stopped being round meanwhile: the menu's mark does)
    target = el;
    if (round(el)) el.classList.add('merged');
    else if (el) setTimeout(() => { if (target === el) el.classList.add('blob-on'); }, 80);
  }
  // the height of the character under (x, y), if it is selectable text (not a link, title or field)
  const NOBEAM = 'input, textarea, select, [contenteditable], svg, mjx-container, .ink, [data-go], .book';   // (the book is lists of links: no caret to look for, and the lookup is slow on a long page)
  function textAt(x, y, under) {
    if (!under?.closest || under.closest(TARGETS) || under.closest(LURES) || under.closest(NOBEAM)) return 0;
    let node, off;
    if (document.caretPositionFromPoint) { const c = document.caretPositionFromPoint(x, y); node = c?.offsetNode; off = c?.offset; }
    else if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); node = r?.startContainer; off = r?.startOffset; }
    if (!node || node.nodeType !== 3 || !node.length) return 0;
    if (getComputedStyle(node.parentElement).userSelect === 'none') return 0;
    const rg = document.createRange();
    for (const o of [off, off - 1]) {
      if (o < 0 || o >= node.length) continue;
      rg.setStart(node, o); rg.setEnd(node, o + 1);
      const q = rg.getBoundingClientRect();
      if (q.width && x >= q.left - 3 && x <= q.right + 3 && y >= q.top - 1 && y <= q.bottom + 1) return q.height;
    }
    return 0;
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
    artTo = under?.closest?.('.cover-box, img, picture, video, canvas, figure, .cover') ? 1 : 0;
    let el = under?.closest?.(TARGETS);
    // [data-go]: a whole card that is one link, too big to wrap: the drop becomes a button instead,
    // swelling round an arrow (as big as the hero's own arrow button)
    goTo = under?.closest?.('[data-go]') ? 1 : 0;
    if (goTo) restTo = 1;
    el = usable(el?.matches(LURES) ? null : el);
    // over a character of selectable text, the drop draws in to an I-beam as tall as the line
    const bh = fine && !el && !goTo ? textAt(px, py, under) : 0;
    // (the gap between two lines is no reason to flicker back to a drop: it waits a moment first)
    if (bh) { beam = Math.max(12, Math.min(44, bh * 0.92)); beamT = performance.now(); }
    else if (!beamKeep && (el || goTo || !under?.closest?.('p, li, blockquote, dd, td, figcaption') || performance.now() - beamT > 160)) beam = 0;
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
    lureEls = all(LURES);   // (the titles there are now, for nearestLure)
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
      else if (out) { const [ox, oy] = beyond(px, py); ppx = ox; ppy = oy; snapTo(ox, oy); size = 0.85; }   // back in: it slides in from that edge
      out = false; clearTimeout(outT);
      sizeTo = 1; if (kbd) document.documentElement.classList.remove('ink-kbd'); kbd = false; lastHit = performance.now();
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
  // Tabbing (or any keyboard focus): the ink wraps the focused link or button, as if you had pointed at it
  document.addEventListener('focusin', (e) => {
    const el = e.target;
    if (!fine || !el?.matches?.(TARGETS) || !el.matches(':focus-visible')) return;
    kbd = true; setTarget(usable(el)); document.documentElement.classList.toggle('ink-kbd', !!target);
    if (!target) { goTo = 0; beam = 0; beamKeep = false; sizeTo = 0; }   // too big to wrap (a whole post): the drop steps aside until the mouse moves
  });
  document.addEventListener('focusout', (e) => {
    if (kbd && !e.relatedTarget) { setTarget(null); document.documentElement.classList.remove('ink-kbd'); }
  });
  addEventListener('pointerdown', (e) => {
    px = e.clientX; py = e.clientY; pressTo = 0.8; pressAt = performance.now();   // squeezed while held (and at least a moment)
    beamKeep = beam > 0 && e.pointerType === 'mouse';   // pressed on text: selecting, the beam stays to the end
    if (e.pointerType !== 'mouse') { ppx = px; ppy = py; snapTo(px, py); size = 0.2; sizeTo = 1; setTarget(usable(e.target.closest?.(TARGETS))); }
  });
  addEventListener('pointerup', (e) => {
    if (beamKeep) { beamKeep = false; requestAnimationFrame(rehit); }
    setTimeout(() => { pressTo = 1; wake(); }, Math.max(0, 90 - (performance.now() - pressAt)));   // and let go it springs back past round
    if (e.pointerType !== 'mouse') setTimeout(() => { setTarget(null); sizeTo = 0; wake(); }, 450);
  });
  // Off the window, the drop slips over the edge it left by (just past it, so the edge cuts it),
  // and dries up there if you stay away; back in, it slides in from wherever you come back.
  let out = false, outT = 0;
  const beyond = (x, y) => {
    const W = innerWidth, H = innerHeight, m = Math.min(x, W - x, y, H - y), o = R * 2.4;
    return m === x ? [-o, y] : m === W - x ? [W + o, y] : m === y ? [x, -o] : [x, H + o];
  };
  document.addEventListener('pointerleave', () => {
    setTarget(null); beam = 0; beamKeep = false;
    if (!seen || kbd) { sizeTo = 0; return; }
    out = true; [px, py] = beyond(px, py);
    clearTimeout(outT); outT = setTimeout(() => { if (out) { sizeTo = 0; wake(); } }, 260);
  });
  // Copying: the selection soaks into the page (a darker wash that sinks and fades) and the drop gives a pulse.
  addEventListener('copy', () => {
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || document.activeElement?.matches?.('input, textarea')) return;
    const lines = [];
    for (const q of sel.getRangeAt(0).getClientRects()) {
      if (q.width < 2 || q.height < 2) continue;
      const l = lines.find((l) => Math.abs(l.top - q.top) < 3 && Math.abs(l.bottom - q.bottom) < 3);
      if (l) { l.left = Math.min(l.left, q.left); l.right = Math.max(l.right, q.right); } else lines.push({ left: q.left, right: q.right, top: q.top, bottom: q.bottom });
    }
    for (const l of lines.slice(0, 80)) {
      const d = document.createElement('div');
      d.className = 'ink-soak';
      d.style.cssText = `left:${l.left - 1}px;top:${l.top}px;width:${l.right - l.left + 2}px;height:${l.bottom - l.top}px`;
      d.addEventListener('animationend', () => d.remove());
      document.body.append(d);
    }
    pressV -= 7;
  });
  addEventListener('dragend', (e) => { if (e.clientX || e.clientY) { px = e.clientX; py = e.clientY; } pressTo = 1; requestAnimationFrame(rehit); });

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
    // the fluid's feed-forward wants the pointer's velocity now: a slow average keeps pushing the drop
    // on after the pointer stops, past it, and it creeps back
    fvx += ((px - ppx) / dt - fvx) * Math.min(1, dt * FVR); fvy += ((py - ppy) / dt - fvy) * Math.min(1, dt * FVR);
    if (!Number.isFinite(mvx + mvy + fvx + fvy + lean + bm + bmV)) { mvx = mvy = fvx = fvy = lean = bm = bmV = 0; }   // a bad step never sticks
    ppx = px; ppy = py;
    const helpOpen = help && !help.hidden;
    size += ((helpOpen ? 0 : sizeTo) - size) * Math.min(1, dt * 10);
    rest += (restTo - rest) * Math.min(1, dt * 12);
    // a click: a soft, lightly damped spring (ζ ≈ 0.3), so letting go bounces out past its size and back
    pressV += ((pressTo - press) * 1900 - pressV * 26) * dt; press += pressV * dt;
    // swelling into a button and back: a spring too (ζ ≈ 0.55), so it pops a little past its size
    const gt = target ? 0 : goTo;
    goV += ((gt - go) * 700 - goV * 29) * dt; go += goV * dt;
    const swell = 1 + Math.max(0, go) * (LQ.goRadius / R - 1);
    let cx, cy, a, b, r;
    if (target && target.isConnected && target.getClientRects().length) {
      const q = target.getBoundingClientRect(), isRound = round(target);
      // breathing room that grows with the target: a little for a row of text, more for a big title
      // (measured across the line of text, so a sideways link gets a slim upright pill, not a fat one)
      const up = !isRound && q.height > q.width * 1.6, thin = up ? q.width : q.height;
      const padL = isRound ? 2 : Math.min(18, Math.max(8, thin * 0.45)), padT = isRound ? 2 : Math.min(10, Math.max(3, thin * 0.18));
      const padX = up ? padT : padL, padY = up ? padL : padT;
      a = q.width / 2 + padX; b = q.height / 2 + padY; r = isRound ? b : Math.min(up ? a : b, 28);   // tall targets get rounded corners, not a stadium
      // a click squeezes and bounces it too: a round one in proportion, a pill by a few pixels all round
      if (isRound) { const s = 1 + (press - 1) * 0.6; a *= s; b *= s; r *= s; } else { const k = (press - 1) * 16; a += up ? k * 0.6 : k; b += up ? k : k * 0.6; r = Math.max(2, r + k * 0.6); }
      const lean = kbd ? 0 : 1;
      cx = q.left + q.width / 2 + (px - (q.left + q.width / 2)) * 0.04 * lean;
      cy = q.top + q.height / 2 + (py - (q.top + q.height / 2)) * 0.1 * lean;
    } else {
      if (target) setTarget(null);
      const L = fine && !kbd ? nearestLure() : null;
      lastL = L;
      const near = L && L.d < LQ.range ? 1 - L.d / LQ.range : 0, t = near * near * (3 - 2 * near);
      onT += ((L && L.d < 4 ? 1 : 0) - onT) * Math.min(1, dt * 6);
      lure += (t - lure) * Math.min(1, dt * 5);
      if (L && L.d > 1) { lux += (L.dx / L.d - lux) * Math.min(1, dt * 8); luy += (L.dy / L.d - luy) * Math.min(1, dt * 8); }
      lud += ((L ? Math.min(L.d, 40) : 0) - lud) * Math.min(1, dt * 8);
      // a puddle: at rest it slowly spreads out, moving it gathers itself up
      const k = R * size * press * rest * swell * (1 + lure * (1 - Math.min(1, go)) * (LQ.grow + LQ.spread * still)); a = b = r = Math.max(0.01, k); cx = px; cy = py;
      // the pull: strongest a little way out, nothing once on the title
      if (lure > 0.01 && LQ.fluid === 'off') { const s = LQ.pull * lure * lud; cx += lux * s; cy += luy * s; }
      // drawn toward a round button when it is near: target = pointer + k (button - pointer), k = 0.3 (1 - d/120)^2
      if (fine) {
        const n = nearestPull();
        if (n && n.d < 120) { const kk = 0.3 * (1 - n.d / 120) ** 2; cx += kk * n.dx; cy += kk * n.dy; }
      }
    }
    // the I-beam: a thin capsule on the pointer, leaning a little the way it moves, like a nib
    // it morphs on a quick spring (≈90 ms, a touch of overshoot) from the drop's own size, and back
    const wantBeam = !target && !kbd && beam > 0;
    if (beam > 0) bmH = beam;
    bmV += (((wantBeam ? 1 : 0) - bm) * 1500 - bmV * 62) * dt; bm += bmV * dt;
    if (target || kbd) { bm = 0; bmV = 0; }
    const isBeam = bm > 0.02 || wantBeam, m = Math.max(0, Math.min(1.08, bm));
    beamNow = isBeam;
    lean += ((wantBeam ? Math.max(-0.3, Math.min(0.3, fvx / 1600)) : 0) - lean) * Math.min(1, dt * 28);
    if (isBeam) {
      const w = 1.1 * press, h = bmH / 2 * (0.85 + 0.15 * press), d = a;
      a = Math.max(0.6, d + (w - d) * m); b = Math.max(0.6, d + (h - d) * m); r = Math.min(a, b); cx = px; cy = py;
    }
    // the fluid drop (client/sessile.js): free of targets, and turned on here
    // (it becomes fluid only once it is drop-sized again: handed a whole row's outline, it would keep
    // that row's area and swell into a blob before the next row took it; racing between rows, the
    // shape-holding model carries it from one to the next)
    if (!target && !isBeam && !kbd && !reduce && (LQ.fluid === 'everywhere' || (LQ.fluid === 'titles' && lure > 0.02)) && (fluidNow || compact(pts, cx, cy))) {
      // near titles only, the size eases in with nearness (a sudden jump would have to inflate at once)
      const sz = LQ.fluid === 'titles' ? 1 + (LQ.fSize - 1) * lure : LQ.fSize;
      const gw = 1 - Math.min(1, Math.max(0, go));   // as a button it neither grows near titles nor spreads onto them
      const rr = R * sz * size * press * rest * swell * (1 + lure * gw * LQ.fGrow), rs = Math.max(rr, FMIN);
      fScale = rr / rs; fcx = cx; fcy = cy;
      if (!fluidNow) { fluidNow = true; resample(pts, fpts); fpts.e = fpts.va = fpts.still = fpts.age = fpts.I0 = undefined; if (fScale > 0.05) scaleAbout(1 / fScale, cx, cy); respace(fpts); }
      // a jump (back into the window, a new page) starts a new drop where the pointer is
      let gx = 0, gy = 0;
      for (const p of fpts) { gx += p.x / FN; gy += p.y / FN; }
      if (Math.abs(area(fpts)) < 0.3 * rs * rs || Math.hypot(gx - cx, gy - cy) > 12 * rs + 40) { seed(fpts, cx, cy, rs); fluidT = null; }
      // every title in range is better-wetting glass, weighted by how near the pointer is: moving
      // between rows, one fades as the next comes in
      const titles = lures.map(({ d, el }) => {
        const u = 1 - d / LQ.range;
        return { rects: lineBoxes(el), w: u * u * (3 - 2 * u) * gw };
      });
      // its volume is the one whose angle is 1 at radius rr; the edge's law is stiff, so small steps
      const F = { V: Math.PI * rs ** 3 / 4, px: cx, py: cy, pvx: fvx, pvy: fvy, k: LQ.fMobility, hyst: LQ.fHysteresis,
        follow: LQ.fHold, smooth: LQ.fSmooth, line: LQ.fLine, wet: LQ.fWet, thick: LQ.fThick, tail: LQ.fTail, titles, reuse: 3 };
      // its time keeps up with the clock down to 20 frames a second (a longer frame takes more small
      // steps, not a slower drop)
      const fdt = fluidFrame === lineFrame ? 0 : Math.min(0.05, frameDt);   // (once a frame)
      fluidFrame = lineFrame;
      const n = fdt ? Math.max(1, Math.ceil(fdt * 960 * Math.max(1, LQ.fMobility / 1200))) : 0;   // runnier is stiffer
      // the pointer moved once this frame; inside it, its target slides there evenly, as the drop's own
      // small steps would see it (a target that jumps at once makes the drop overshoot it)
      if (!fluidT) fluidT = { x: cx, y: cy };
      const ax = fluidT.x, ay = fluidT.y;
      for (let i = 0; i < n; i++) { F.px = ax + (cx - ax) * (i + 1) / n; F.py = ay + (cy - ay) * (i + 1) / n; sessileStep(fpts, fdt / n, F); }
      fluidT.x = cx; fluidT.y = cy;
      return;
    }
    if (fluidNow) { scaleAbout(fScale, fcx, fcy); fScale = 1; fluidT = null; resample(fpts, pts); renumber(pts); fluidNow = false; }   // the shape-holding model takes over again
    const runny = target || isBeam ? 0 : lure;
    clock += dt;
    const speed = Math.hypot(mvx, mvy), f = target || isBeam ? 0 : Math.min(1, speed / (1400 - 400 * runny));
    const ux = speed ? mvx / speed : 0, uy = speed ? mvy / speed : 0;
    const zeta = 1.05 - 0.8 * P.wobble, k0 = 720 * P.speed * P.speed, drag = P.drag;
    // the liquid model: centre spring kc (fast, damping 0.75), shape spring ks (soft, damping 0.5)
    const kc = k0 * LQ.follow, cc = 2 * Math.sqrt(kc) * LQ.followDamp, ks = k0 * LQ.shape, cs = 2 * Math.sqrt(ks) * LQ.viscosity;
    const fl = Math.min(1, speed / 900);
    still += ((speed < 40 ? 1 : 0) - still) * Math.min(1, dt * (speed < 40 ? LQ.settle : 7));
    // the puddle's edge is never a circle: a few slow, drifting lobes, deeper the longer it rests
    const A2 = runny * LQ.lobes * (0.08 + 0.07 * still), A3 = runny * LQ.lobes * (0.06 + 0.06 * still), A5 = runny * LQ.lobes * (0.025 + 0.03 * still);
    const ph = clock * LQ.lobeSpeed, f2 = ph * 0.45, f3 = -ph * 0.7 + 1.3, f5 = ph * 1.1 + 2.1;
    // toward the title: u is the direction to it; off the title it aligns and reaches, on it it hugs
    const un = Math.hypot(lux, luy) || 1, ux_ = lux / un, uy_ = luy / un;
    const eA = runny * LQ.align * (1 - onT), eR = runny * LQ.reach * (1 - onT), eH = runny * LQ.hug * onT;
    let Cx = 0, Cy = 0, Vx = 0, Vy = 0;
    if (runny > 0.001) { for (const p of pts) { Cx += p.x; Cy += p.y; Vx += p.vx; Vy += p.vy; } Cx /= N; Cy /= N; Vx /= N; Vy /= N; }
    for (const p of pts) {
      let [ox, oy] = outline(p.s, a, b, r);
      if (A2) { const th = p.s * 2 * Math.PI, m = 1 + A2 * Math.sin(2 * th + f2) + A3 * Math.sin(3 * th + f3) + A5 * Math.sin(5 * th + f5); ox *= m; oy *= m; }
      if (eA || eR) {   // in the title's frame: stretch along (area kept), and draw the near side out
        const par = ox * ux_ + oy * uy_, per = -ox * uy_ + oy * ux_, c = par / (Math.hypot(ox, oy) || 1);
        const p2 = par * (1 + eA) + (c > 0 ? eR * a * c * c : 0), q2 = per / Math.sqrt(1 + eA);
        ox = p2 * ux_ - q2 * uy_; oy = p2 * uy_ + q2 * ux_;
      }
      if (eH) { ox *= 1 + eH; oy /= Math.sqrt(1 + eH); }   // lines of text run sideways
      if (isBeam && lean) { const c = Math.cos(lean), s = Math.sin(lean), x0 = ox; ox = x0 * c - oy * s; oy = x0 * s + oy * c; }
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
        const w = 1 + LQ.front * fl * p.cos;   // the front feels the pull more than the back
        const kb = ks * (1 - LQ.tail * fl * (1 - p.cos) / 2);   // the back holds its shape less: a tail
        const lx = kc * w * (cx - Cx) - cc * Vx + kb * (Cx + p.ox - p.x) - cs * (p.vx - Vx);
        const ly = kc * w * (cy - Cy) - cc * Vy + kb * (Cy + p.oy - p.y) - cs * (p.vy - Vy);
        fx += (lx - fx) * runny; fy += (ly - fy) * runny;
      }
      const sm = (p.k + (ks - p.k) * runny) * (0.25 + (LQ.tension - 0.25) * runny);
      p.vx += (fx + ((l.x + n.x) / 2 - p.x) * sm) * dt;
      p.vy += (fy + ((l.y + n.y) / 2 - p.y) * sm) * dt;
    }
    for (const p of pts) { p.x += p.vx * dt; p.y += p.vy * dt; }
  }
  function compact(pts, cx, cy) {
    let far = 0;
    for (const p of pts) far = Math.max(far, Math.hypot(p.x - cx, p.y - cy));
    return far < R * 2.6 * Math.max(1, size * rest * LQ.fSize * (1 + LQ.fGrow));
  }
  function pathData(pts) {
    let d = '';
    const N = pts.length;
    for (let i = 0; i < N; i++) {
      const p0 = pts[(i + N - 1) % N], p1 = pts[i], p2 = pts[(i + 1) % N], p3 = pts[(i + 2) % N];
      if (!i) d = `M${p1.x.toFixed(1)},${p1.y.toFixed(1)}`;
      d += `C${(p1.x + (p2.x - p0.x) / 6).toFixed(1)},${(p1.y + (p2.y - p0.y) / 6).toFixed(1)} ${(p2.x - (p3.x - p1.x) / 6).toFixed(1)},${(p2.y - (p3.y - p1.y) / 6).toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
    }
    return d + 'Z';
  }

  // Statements and asides rest on a light ground; when the drop enters one, a deeper ground spreads
  // out from it like ink soaking into the paper, and drains back towards where it left.
  // (the circle's centre, radius: CSS --ink-x, --ink-y, --ink-r on the element; styles/base.css)
  const GROUND = '.note .stmt, .note .aside';
  const grounds = new Map();
  let groundsBusy = false;
  function soak(x, y, on, dt) {
    groundsBusy = false;
    if (!fine) return;
    const grow = reduce ? 1 : 1 - Math.exp(-dt * 8), drain = reduce ? 1 : 1 - Math.exp(-dt * 11);
    for (const el of all(GROUND)) {
      let g = grounds.get(el);
      if (!g && !on) continue;
      const r = el.getBoundingClientRect();
      if (!g) { if (r.bottom < 0 || r.top > innerHeight) continue; g = { r: 0, x: 0, y: 0, w: '' }; grounds.set(el, g); }
      const lx = x - r.left, ly = y - r.top;
      const hit = on && lx >= 0 && ly >= 0 && lx <= r.width && ly <= r.height;
      const to = hit ? Math.hypot(Math.max(lx, r.width - lx), Math.max(ly, r.height - ly)) + 4 : 0;
      if (hit || g.r > 0) { g.x = Math.min(Math.max(lx, 0), r.width); g.y = Math.min(Math.max(ly, 0), r.height); }
      g.r += (to - g.r) * (to > g.r ? grow : drain);
      if (Math.abs(to - g.r) < 0.4) g.r = to; else groundsBusy = true;
      const w = `${g.r.toFixed(1)}|${g.x.toFixed(1)}|${g.y.toFixed(1)}`;
      if (w !== g.w) {
        g.w = w;
        el.style.setProperty('--ink-r', `${g.r.toFixed(1)}px`);
        el.style.setProperty('--ink-x', `${g.x.toFixed(1)}px`); el.style.setProperty('--ink-y', `${g.y.toFixed(1)}px`);
      }
      if (!g.r && !hit) grounds.delete(el);
    }
  }

  let last = performance.now(), frameDt = 1 / 60, fluidFrame = -1;
  function frame(now) {
    frameDt = Math.max(0.001, Math.min(0.1, (now - last) / 1000));   // (a frame can be stamped before `last`: never zero or back in time)
    const dt = Math.min(0.033, frameDt); last = now;
    lineFrame++;
    const sub = fluidNow ? 1 : 3;   // the fluid takes its own small steps
    if (reduce) { step(1 / 60); for (const p of pts) { p.x = p.tx; p.y = p.ty; p.vx = p.vy = 0; } }
    else for (let i = 0; i < sub; i++) step(dt / sub);
    { const q = fluidNow ? fpts[0] : pts[0]; if (!q || !Number.isFinite(q.x + q.y)) { fluidNow = false; snapTo(px, py); } }   // never draw (or keep) a broken shape
    const shown = !fluidNow ? pts : fScale < 0.999 ? fpts.map((p) => ({ x: fcx + (p.x - fcx) * fScale, y: fcy + (p.y - fcy) * fScale })) : fpts;
    const ga = target || size < 0.02 ? 0 : Math.max(0, go) * press;   // the arrow, scaled in with the swell (and the click)
    // (the I-beam is drawn on top too, over the letters, as a text cursor is)
    art += ((target || kbd || size < 0.02 ? 0 : artTo) - art) * Math.min(1, dt * 25);
    if (ga > 0.02 || beamNow || art > 0.02 || topOn) {
      topOn = ga > 0.02 || beamNow || art > 0.02;
      put(top.style, 'opacity', !topOn ? '0' : Math.max(beamNow ? Math.min(1, Math.max(0, bm) * 1.5) : 0, Math.min(1, Math.max(0, go) * 1.6), art).toFixed(3));
      attr(topDrop, 'd', topOn ? pathData(shown) : ''); put(top.style, 'display', topOn ? '' : 'none');
      attr(topArrow, 'transform', topOn ? `translate(${px.toFixed(1)} ${py.toFixed(1)}) scale(${ga.toFixed(3)})` : 'scale(0)');
    }
    const d = size < 0.02 && !target ? '' : pathData(shown), pd = pool ? pathData(pool.pts) : '';
    // the drop's box this frame (a copy whose surface it doesn't touch is left blank, not redrawn)
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    if (d) for (const p of shown) { if (p.x < bx0) bx0 = p.x; if (p.x > bx1) bx1 = p.x; if (p.y < by0) by0 = p.y; if (p.y > by1) by1 = p.y; }
    soak((bx0 + bx1) / 2, (by0 + by1) / 2, !!d && !kbd && seen && !out && size > 0.3, dt);
    for (const l of layers) {
      if (l.host) {
        if (l.host.hidden) continue;
        if (l.idle) { attr(l.drop, 'd', ''); blank(l, true); continue; }
        const r = l.host.getBoundingClientRect();
        if (!pd && (!d || bx1 < r.left - 4 || bx0 > r.right + 4 || by1 < r.top - 4 || by0 > r.bottom + 4)) { attr(l.drop, 'd', ''); blank(l, true); continue; }
        const s = l.svg.getBoundingClientRect();
        // inside a transformed element (a card growing on hover) the fixed svg is laid out in that
        // element and scaled with it: a viewBox equal to its box on screen maps it back to the
        // viewport, and the clip is converted into its own, unscaled box
        const moved = Math.abs(s.left) > 0.5 || Math.abs(s.top) > 0.5 || Math.abs(s.width - innerWidth) > 0.5 || Math.abs(s.height - innerHeight) > 0.5;
        if (moved) { attr(l.svg, 'viewBox', `${s.left} ${s.top} ${s.width} ${s.height}`); attr(l.svg, 'preserveAspectRatio', 'none'); l.vb = true; }
        else if (l.vb) { l.svg.removeAttribute('viewBox'); l.svg.removeAttribute('preserveAspectRatio'); delete l.svg._a; l.vb = false; }
        const kx = innerWidth / (s.width || 1), ky = innerHeight / (s.height || 1);
        // (a pixel past the surface's edge: where the drop crosses it, the surface's antialiased edge
        // and the clip's would otherwise both let the paper through, a light hairline)
        put(l.svg.style, 'clipPath', `inset(${Math.max(0, (r.top - s.top) * ky - 1)}px ${Math.max(0, (s.right - r.right) * kx - 1)}px ${Math.max(0, (s.bottom - r.bottom) * ky - 1)}px ${Math.max(0, (r.left - s.left) * kx - 1)}px)`);
      }
      attr(l.drop, 'd', d); blank(l, !d && !pd);
      if (pd || l.pool.getAttribute('d')) { attr(l.pool, 'd', pd); attr(l.clip, 'd', pd); attr(l.inn, 'd', pd ? d : ''); }
    }
    // Asleep when still: once nothing drawn has changed for a while (pointer at rest, every spring
    // settled, no pool pouring), the loop stops asking for frames, and the page does no work at all
    // until something happens (wake(): any pointer, key, scroll or resize, or a timer of ours).
    const sig = `${d}|${pd}|${topOn ? topDrop.getAttribute('d') + top.style.opacity + topArrow.getAttribute('transform') : ''}`;
    quiet = sig === lastSig && !pool && !groundsBusy ? quiet + 1 : 0; lastSig = sig;
    if (quiet > 30) { asleep = true; return; }
    requestAnimationFrame(frame);
  }
  // (writes that don't change anything still cost a style or paint pass: skip them)
  function attr(el, k, v) { const c = (el._a ||= {}); if (c[k] !== v) { c[k] = v; el.setAttribute(k, v); } }
  function put(style, k, v) { if (style[k] !== v) style[k] = v; }
  // an empty layer is taken out of the page (a full-window transparent layer still costs a browser
  // compositing it every frame, Firefox especially), and put back when it has something to draw
  function blank(l, empty) { if (l.empty !== empty) { l.empty = empty; l.svg.style.display = empty ? 'none' : ''; } }
  let quiet = 0, lastSig = '', asleep = false;
  function wake() {
    quiet = 0;
    if (!asleep) return;
    asleep = false; last = performance.now();
    requestAnimationFrame(frame);
  }
  for (const ev of ['pointermove', 'pointerover', 'pointerdown', 'pointerup', 'pointerleave', 'pointerenter', 'wheel', 'scroll', 'resize', 'keydown', 'keyup', 'focusin', 'focusout', 'input', 'copy', 'dragend', 'transitionstart', 'animationstart', 'pageshow', 'visibilitychange'])
    addEventListener(ev, wake, { capture: true, passive: true });
  for (const ev of ['outback:pool', 'outback:select', 'outback:surface', 'outback:tune', 'outback:help']) addEventListener(ev, wake);
  rehit();
  requestAnimationFrame(frame);
}
