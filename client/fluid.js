// The drop's outline as a closed ring of points (ordered so its shoelace area is positive): its
// area, perimeter and centre, a fresh round one, and keeping its points evenly spaced. Shared by the
// fluid drop (sessile.js) and the shape-holding drop (cursor.js).

export function area(pts) {
  let A = 0;
  for (let i = 0, n = pts.length; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; A += p.x * q.y - q.x * p.y; }
  return A / 2;
}

export function perimeter(pts) {
  let L = 0;
  for (let i = 0, n = pts.length; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; L += Math.hypot(q.x - p.x, q.y - p.y); }
  return L;
}

// the centre of mass of the area the outline encloses (the node average, for a degenerate one)
export function centroid(pts) {
  let A = 0, x = 0, y = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n], c = p.x * q.y - q.x * p.y;
    A += c; x += (p.x + q.x) * c; y += (p.y + q.y) * c;
  }
  if (Math.abs(A) > 1e-3) return { x: x / (3 * A), y: y / (3 * A) };
  let mx = 0, my = 0;
  for (const p of pts) { mx += p.x; my += p.y; }
  return { x: mx / n, y: my / n };
}

// a drop that has shrunk to a point has no edge to push out: give it one
export function seed(pts, x, y, r) {
  const n = pts.length;
  pts.forEach((p, i) => { const t = (2 * Math.PI * i) / n; p.x = x + r * Math.cos(t); p.y = y + r * Math.sin(t); p.vx = p.vy = 0; p.a = 0; });
  pts.ai = 0;
}

// put the drop's centre of mass on (x, y) and its mean velocity at (vx, vy)
function pin(pts, x, y, vx, vy) {
  const c = centroid(pts), n = pts.length;
  let Vx = 0, Vy = 0;
  for (const p of pts) { Vx += p.vx; Vy += p.vy; }
  Vx /= n; Vy /= n;
  const dx = x - c.x, dy = y - c.y, dvx = vx - Vx, dvy = vy - Vy;
  for (const p of pts) { p.x += dx; p.y += dy; p.vx += dvx; p.vy += dvy; }
}

/**
 * One step. F = { A0, sigma, kappa, mu, px, py, pvx, pvy, drag, stick, memory, stretch, lean,
 *                 titles: [{ rects: [{ l, t, r, b }], T, L }] }
 */

// even out the spacing along the edge, carrying velocities with the nodes; node 0 stays put
export function respace(pts) {
  const n = pts.length, cum = [0];
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; cum.push(cum[i] + Math.hypot(q.x - p.x, q.y - p.y)); }
  const L = cum[n];
  if (!(L > 1e-3)) return;
  const old = pts.map((p) => ({ x: p.x, y: p.y, vx: p.vx, vy: p.vy, a: p.a || 0 }));
  let j = 0;
  for (let i = 1; i < n; i++) {
    const s = (L * i) / n;
    while (j < n - 1 && cum[j + 1] < s) j++;
    const a = old[j], b = old[(j + 1) % n], seg = cum[j + 1] - cum[j], t = seg > 1e-9 ? (s - cum[j]) / seg : 0;
    const p = pts[i];
    p.x = a.x + (b.x - a.x) * t; p.y = a.y + (b.y - a.y) * t;
    p.vx = a.vx + (b.vx - a.vx) * t; p.vy = a.vy + (b.vy - a.vy) * t;
    p.a = a.a + (b.a - a.a) * t;
  }
}

// before the shape-holding model takes over again: start the numbering where its outline starts
// (to the right of the centre), so nothing twists on the way
export function renumber(pts) {
  const n = pts.length, c = centroid(pts);
  let best = 0, bestA = Infinity;
  pts.forEach((p, i) => { const a = Math.abs(Math.atan2(p.y - c.y, p.x - c.x)); if (a < bestA) { bestA = a; best = i; } });
  if (!best) return;
  const copy = pts.map((p) => ({ x: p.x, y: p.y, vx: p.vx, vy: p.vy, a: p.a || 0 }));
  pts.forEach((p, i) => Object.assign(p, copy[(i + best) % n]));
}
