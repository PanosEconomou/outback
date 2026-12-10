// A drop sitting on glass, seen from above: what you see is its contact line.
//
// The drop has a fixed volume V. Above its footprint the liquid's height h solves, in the thin-drop
// (lubrication) limit, ∇²h = −λ with h = 0 on the contact line and ∫h = V: h = λψ, ∇²ψ = −1, ψ = 0 on
// the edge, λ = V/∫ψ (the Laplace pressure). Only the contact line moves, at a speed set by the angle
// the liquid meets the glass at there, θ = −λ ∂ψ/∂n (a circle of radius R: θ = 4V/πR³).
//
// The field. ψ = −r²/4 + φ, φ harmonic with φ = r²/4 on the edge (r from the centre). φ is a sum of
// log sources placed just outside the edge (the method of fundamental solutions): one small linear
// solve fits it, and ∂ψ/∂n comes out exactly at every node, for any shape: a thin tail is flat and
// has a shallow angle, a bulge a steep one. ∫ψ = −∮ (r²/4) ∂ψ/∂n ds − ∫ (r²/4) dA (Green).
//
// The edge. Cox–Voinov with hysteresis: where θ is above the advancing angle θa the edge advances,
// u = k (θ³ − θa³); below the receding angle θr it recedes, u = −k (θr³ − θ³); in between it stays
// put. Angles are in units of the equilibrium angle: θa = 1 + H/2, θr = 1 − H/2 (H: hysteresis).
// The cube sets the fastest the edge can recede, k θr³ (θ cannot go below zero).
//
// The pointer drags the drop: it is carried at the velocity the pointer asks for (its own, plus a
// correction toward it), each bit of edge moving along its normal by that much, except that no bit
// can recede faster than k θr³: past that speed the rear falls behind and is drawn out into a tail,
// as real sliding drops' are. The tail is thin, so shallow, so it recedes on its own and is taken
// back in when the drop slows. Moving, the pointer holds the drop's head (its front, one rest radius
// back), not the centre of its area, which a tail pulls behind.
//
// Titles are glass that wets better: on a title's lines of text the angles are scaled down by
// (1 − wet). An edge on the text advances, so the drop flows onto it; fully on it, it spreads to a
// larger footprint (same volume, smaller angle), round again.
//
// The step. Growing or changing shape, the edge's own feedback is stiff (moved out by δ, a drop's
// angles fall as R⁻³: du/dδ ≈ −9 k θ³/R, far below a frame), while moving the drop sideways changes
// no angle. So the relaxation is split, by least squares, into a translation (taken as it is) and a
// growth and a change of shape (taken implicitly, divided by 1 + 9 k θ³ dt / R). No bit of edge may
// recede past the middle of the liquid behind it (a thin tail never pinches through), and a little
// curvature flow keeps the edge smooth. The nodes are spread evenly along the edge every step, and if
// the edge ever crosses itself the small loop is cut off (as in front tracking).
//
// Holding. Resting a moment, the drop is held by its centre of mass again (stiffer, so a title's pull
// cannot hold it off the pointer). Moving fast off the titles, its head is never more than half a
// radius behind the pointer, it swells sideways to at most `thick` × its resting width and its tail
// reaches at most `tail` radii behind it: past those, the outline is scaled back (the bare physics,
// dragged faster than its back can let go, swells into a fat teardrop; a real drop would leave a
// trail or break up, which one outline cannot).
//
// Cost. The field is solved afresh every `reuse` steps (in between, the angle factors ride along
// with the nodes, rescaled to the drop's size: within half a pixel of solving every step), the tip
// tension is one implicit step, and the solve allocates nothing. The cursor gives the drop 32 nodes.

import { area, centroid, seed, respace } from './fluid.js';

// Gaussian elimination with partial pivoting; A is n×n (array of rows), b length n
function solve(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let m = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    if (Math.abs(A[m][i]) < 1e-12) return null;
    [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]];
    const Ai = A[i], piv = Ai[i];
    for (let r = i + 1; r < n; r++) {
      const Ar = A[r], f = Ar[i] / piv;
      if (!f) continue;
      for (let k = i; k < n; k++) Ar[k] -= f * Ai[k];
      b[r] -= f * b[i];
    }
  }
  const x = new Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let k = i + 1; k < n; k++) s -= A[i][k] * x[k];
    x[i] = s / A[i][i];
  }
  return x;
}

// the angle factor −∂ψ/∂n at every node (into p.g), and ∫ψ dA
// (flat, reused arrays: this runs many times a frame, so it allocates nothing)
let MA = new Float64Array(0), MB = new Float64Array(0), SX = new Float64Array(0), SY = new Float64Array(0);
function field(pts, c) {
  const n = pts.length, m = n + 1;
  if (MA.length < m * m) { MA = new Float64Array(m * m); MB = new Float64Array(m); SX = new Float64Array(n); SY = new Float64Array(n); }
  for (let j = 0; j < n; j++) { const p = pts[j]; SX[j] = p.x + 1.5 * p.h * p.nx; SY[j] = p.y + 1.5 * p.h * p.ny; }   // just outside the edge
  // unknowns: n source strengths and a constant; rows: the edge values, and Σ strengths = 0
  for (let i = 0; i < n; i++) {
    const p = pts[i], o = i * m;
    for (let j = 0; j < n; j++) { const dx = p.x - SX[j], dy = p.y - SY[j]; MA[o + j] = 0.5 * Math.log(dx * dx + dy * dy); }
    MA[o + n] = 1;
    MB[i] = ((p.x - c.x) ** 2 + (p.y - c.y) ** 2) / 4;
  }
  for (let j = 0; j < n; j++) MA[n * m + j] = 1;
  MA[n * m + n] = 0; MB[n] = 0;
  // Gaussian elimination with partial pivoting, in place
  for (let i = 0; i < m; i++) {
    let piv = i, best = Math.abs(MA[i * m + i]);
    for (let r = i + 1; r < m; r++) { const v = Math.abs(MA[r * m + i]); if (v > best) { best = v; piv = r; } }
    if (best < 1e-12) return 0;
    if (piv !== i) {
      for (let k = 0; k < m; k++) { const tmp = MA[i * m + k]; MA[i * m + k] = MA[piv * m + k]; MA[piv * m + k] = tmp; }
      const tb = MB[i]; MB[i] = MB[piv]; MB[piv] = tb;
    }
    const oi = i * m, d = MA[oi + i];
    for (let r = i + 1; r < m; r++) {
      const or = r * m, f = MA[or + i] / d;
      if (f === 0) continue;
      for (let k = i + 1; k < m; k++) MA[or + k] -= f * MA[oi + k];
      MB[r] -= f * MB[i];
    }
  }
  for (let i = m - 1; i >= 0; i--) {
    let s = MB[i];
    const oi = i * m;
    for (let k = i + 1; k < m; k++) s -= MA[oi + k] * MB[k];
    MB[i] = s / MA[oi + i];
  }
  let I = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i], rx = p.x - c.x, ry = p.y - c.y;
    let dphi = 0;
    for (let j = 0; j < n; j++) {
      const dx = p.x - SX[j], dy = p.y - SY[j];
      dphi += MB[j] * (dx * p.nx + dy * p.ny) / (dx * dx + dy * dy);
    }
    const dpsi = -(rx * p.nx + ry * p.ny) / 2 + dphi;     // ∂ψ/∂n, outward (negative)
    p.g = Math.max(0, -dpsi);
    I -= ((rx * rx + ry * ry) / 4) * dpsi * p.h;
  }
  // − ∫ r²/4 dA, from the polygon's polar moment about c
  let J = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n], x0 = p.x - c.x, y0 = p.y - c.y, x1 = q.x - c.x, y1 = q.y - c.y, cr = x0 * y1 - x1 * y0;
    J += cr * (x0 * x0 + x0 * x1 + x1 * x1 + y0 * y0 + y0 * y1 + y1 * y1);
  }
  I -= (J / 12) / 4;
  return I;
}

// how far one can go from node i, inward along −n, before meeting the edge again
function chord(pts, i) {
  const n = pts.length, p = pts[i], dx = -p.nx, dy = -p.ny;
  let best = Infinity;
  for (let j = 0; j < n; j++) {
    if (j === i || j === (i + n - 1) % n) continue;
    const a = pts[j], q = pts[(j + 1) % n], ex = q.x - a.x, ey = q.y - a.y;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / den, u = ((a.x - p.x) * dy - (a.y - p.y) * dx) / den;
    if (t > 1e-6 && u >= 0 && u <= 1 && t < best) best = t;
  }
  return best;
}

// Takes out ripples finer than a few nodes (curvature minus its local average, so no pull toward a
// circle): a total step of c·h² along the normal, split into passes small enough to be stable
function smoothen(pts, c) {
  const n = pts.length, passes = Math.ceil(c / 0.1);
  if (!(c > 0)) return;
  for (let k = 0; k < passes; k++) {
    let per = 0;
    for (let i = 0; i < n; i++) {
      const p = pts[i], l = pts[(i + n - 1) % n], q = pts[(i + 1) % n];
      const nx = q.y - l.y, ny = l.x - q.x, nl = Math.hypot(nx, ny) || 1;
      p.nx = nx / nl; p.ny = ny / nl; per += Math.hypot(q.x - p.x, q.y - p.y);
      const ax = p.x - l.x, ay = p.y - l.y, bx = q.x - p.x, by = q.y - p.y;
      p.kap = Math.atan2(ax * by - ay * bx, ax * bx + ay * by) / (0.5 * (Math.hypot(ax, ay) + Math.hypot(bx, by)) || 1);
    }
    const h = per / n, s = (c / passes) * h * h;
    for (let i = 0; i < n; i++) { let a = 0; for (let j = -3; j <= 3; j++) a += pts[(i + j + n) % n].kap; pts[i].kbar = a / 7; }
    for (const p of pts) { const d = -s * (p.kap - p.kbar); p.dx = d * p.nx; p.dy = d * p.ny; }
    for (const p of pts) { p.x += p.dx; p.y += p.dy; }
  }
}

// Line tension: wherever the edge is sharper than the resting drop (a tail's tip), it pulls back at
// τ (κ − 1/R0): sharp tips retract and round off; the drop's own outline is left alone. A total step
// of τ dt, split into passes small enough to be stable
function tension(pts, tdt, k0) {
  // the same flow, stepped implicitly in one go instead of in many small explicit passes: the edge
  // moves along its normal by δ, with δᵢ = −τ dt χᵢ (κᵢ − (δᵢ₋₁ − 2δᵢ + δᵢ₊₁)/h² − k0), χᵢ = 1 where
  // the edge is sharper than k0; a few Gauss–Seidel sweeps solve it (the system is diagonally dominant)
  const n = pts.length;
  let per = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i], l = pts[(i + n - 1) % n], q = pts[(i + 1) % n];
    const nx = q.y - l.y, ny = l.x - q.x, nl = Math.hypot(nx, ny) || 1;
    p.nx = nx / nl; p.ny = ny / nl; per += Math.hypot(q.x - p.x, q.y - p.y);
    const ax = p.x - l.x, ay = p.y - l.y, bx = q.x - p.x, by = q.y - p.y;
    p.kap = Math.atan2(ax * by - ay * bx, ax * bx + ay * by) / (0.5 * (Math.hypot(ax, ay) + Math.hypot(bx, by)) || 1);
    p.dd = 0;
  }
  const h = per / n, c0 = tdt / (h * h);
  let any = false;
  for (const p of pts) { p.on = p.kap > k0; if (p.on) any = true; }
  if (!any) return;
  for (let sweep = 0; sweep < 12; sweep++) {
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      if (!p.on) { p.dd = 0; continue; }
      const nb = pts[(i + n - 1) % n].dd + pts[(i + 1) % n].dd;
      p.dd = (-tdt * (p.kap - k0) + c0 * nb) / (1 + 2 * c0);
    }
  }
  for (const p of pts) if (p.on) { p.x += p.dd * p.nx; p.y += p.dd * p.ny; }
}

// if the edge crosses itself, cut off the smaller loop at the crossing and spread the nodes back out
function deloop(pts) {
  const n = pts.length, s = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  for (let pass = 0; pass < 3; pass++) {
    let hit = null;
    for (let i = 0; i < n && !hit; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        const c = pts[j], d = pts[(j + 1) % n];
        const d1 = s(a, b, c), d2 = s(a, b, d), d3 = s(c, d, a), d4 = s(c, d, b);
        if (d1 * d2 < 0 && d3 * d4 < 0) { const u = d3 / (d3 - d4); hit = { i, j, x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }; break; }
      }
    }
    if (!hit) return;
    // the loop is nodes i+1..j; keep whichever side is bigger
    const inner = hit.j - hit.i, keep = [];
    if (inner <= n - inner) { for (let k = 0; k < n; k++) if (k <= hit.i || k > hit.j) keep.push(pts[k]); keep.splice(hit.i + 1, 0, { x: hit.x, y: hit.y }); }
    else { keep.push({ x: hit.x, y: hit.y }); for (let k = hit.i + 1; k <= hit.j; k++) keep.push(pts[k]); }
    // back to n nodes, evenly along the kept outline (velocities and the rest start afresh)
    const cum = [0];
    for (let k = 0; k < keep.length; k++) { const p = keep[k], q = keep[(k + 1) % keep.length]; cum.push(cum[k] + Math.hypot(q.x - p.x, q.y - p.y)); }
    const L = cum[keep.length];
    let m = 0;
    const out = [];
    for (let k = 0; k < n; k++) {
      const t = (L * k) / n;
      while (m < keep.length - 1 && cum[m + 1] < t) m++;
      const p = keep[m], q = keep[(m + 1) % keep.length], seg = cum[m + 1] - cum[m], u = seg > 1e-9 ? (t - cum[m]) / seg : 0;
      out.push({ x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u });
    }
    pts.forEach((p, k) => { p.x = out[k].x; p.y = out[k].y; p.vx = p.vy = 0; });
    if (area(pts) < 0) pts.reverse();
  }
}

function wetAt(x, y, titles) {
  let w = 0;
  for (const T of titles) {
    for (const q of T.rects) {
      // fully on the text, and fading over 3px outside it
      const dx = Math.max(q.l - x, 0, x - q.r), dy = Math.max(q.t - y, 0, y - q.b), d = Math.hypot(dx, dy);
      if (d < 3) w = Math.max(w, T.w * (1 - d / 3));
    }
  }
  return w;
}

/**
 * One step. F = { V, px, py, pvx, pvy, k, hyst, follow, smooth, line, wet, titles: [{ rects, w }] }
 * Returns how far the drop's head is from the pointer.
 */
export function sessileStep(pts, dt, F) {
  const n = pts.length;
  let A = area(pts);
  const R0 = Math.cbrt(4 * Math.max(F.V, 1e-6) / Math.PI);   // its radius at rest
  if (A < 0.3 || !Number.isFinite(A)) { seed(pts, F.px, F.py, Math.max(0.5, R0 * 0.3)); A = area(pts); }
  const c = centroid(pts), R = Math.sqrt(A / Math.PI);
  const H = Math.max(0.05, F.hyst), ta = 1 + H / 2, tr = Math.max(0.05, 1 - H / 2);
  // the edge's normals, spacing and curvature
  let per = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i], l = pts[(i + n - 1) % n], q = pts[(i + 1) % n];
    const nx = q.y - l.y, ny = l.x - q.x, nl = Math.hypot(nx, ny) || 1;
    p.nx = nx / nl; p.ny = ny / nl; p.h = nl / 2; per += Math.hypot(q.x - p.x, q.y - p.y);
    const ax = p.x - l.x, ay = p.y - l.y, bx = q.x - p.x, by = q.y - p.y;
    p.kap = Math.atan2(ax * by - ay * bx, ax * bx + ay * by) / (0.5 * (Math.hypot(ax, ay) + Math.hypot(bx, by)) || 1);
  }
  const h = per / n || 1;
  // the angles
  // the field changes little from one small step to the next: solved afresh every `reuse` steps,
  // and in between the angle factors carried along with the nodes, rescaled to the drop's size
  pts.age = (pts.age ?? 1e9) + 1;
  let I;
  if (pts.age >= (F.reuse ?? 1) || !pts.I0) { I = field(pts, c); pts.age = 0; pts.I0 = I; pts.A0 = A; }
  else { const s = A / pts.A0; I = pts.I0 * s * s; }   // ∫ψ scales as area², g as length: kept per node
  const lam = I > 1e-9 ? F.V / I : 0;
  // where the drop is held: its head when moving, its centre at rest
  // (the way it last moved is kept: a drop that stops is still held by its head while its tail is
  // taken back in)
  // (its way and whether it is still come from the pointer's velocity averaged over ~0.1s: a resting
  // hand's tremor averages out, a purposeful move does not)
  if (!pts.e) { pts.e = { x: 1, y: 0 }; pts.va = { x: 0, y: 0 }; }
  const va = pts.va, wa = Math.min(1, dt * 10);
  va.x += (F.pvx - va.x) * wa; va.y += (F.pvy - va.y) * wa;
  const sp = Math.hypot(va.x, va.y);
  if (sp > 40) {
    const w = Math.min(1, dt * sp / 20);
    let ex = pts.e.x + (va.x / sp - pts.e.x) * w, ey = pts.e.y + (va.y / sp - pts.e.y) * w, el = Math.hypot(ex, ey) || 1;
    pts.e.x = ex / el; pts.e.y = ey / el;
  }
  const ex = pts.e.x, ey = pts.e.y;
  let front = -Infinity;
  for (const p of pts) front = Math.max(front, (p.x - c.x) * ex + (p.y - c.y) * ey);
  // once it has been still a moment (its tail taken in), it is held by its centre of mass again: a
  // drop resting beside a title may spread onto it, but stays centred on the pointer
  pts.still = sp > 40 ? 0 : (pts.still || 0) + dt;
  const lead = (front - R0) * Math.exp(-pts.still / 0.2);
  const hx = c.x + ex * lead, hy = c.y + ey * lead;
  // resting, a steady pull (a title's better glass) would hold it off-centre against a soft spring:
  // once still, the spring stiffens, so the centre stays within a pixel or two of the pointer
  const held = Math.min(1, Math.max(0, (pts.still - 0.1) / 0.2)), kh = F.follow * (1 + (F.restHold ?? 3) * held);
  const Vx = F.pvx + (F.px - hx) * kh, Vy = F.pvy + (F.py - hy) * kh;
  const umax = Math.min(8000, 2.5 * h / dt), Ur = F.k * tr ** 3 * Math.max(1, A / (6 * Math.PI * R0 * R0)) ** 2;
  const titles = F.titles || [];
  let onTitle = 0;   // how much of a title the edge touches (0…1)
  for (const p of pts) {
    const th = I > 1e-9 ? lam * p.g : 1;
    const wt = titles.length ? wetAt(p.x, p.y, titles) : 0, wf = 1 - (F.wet || 0) * wt;
    if (wt > onTitle) onTitle = wt;
    const a = ta * wf, r = tr * wf;
    p.th = th;
    p.u = th > a ? F.k * (th ** 3 - a ** 3) : th < r ? -F.k * (r ** 3 - th ** 3) : 0;
  }
  // the relaxation, split: its translation as it is, its growth and shape implicitly
  let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, su = 0, sux = 0, suy = 0, th3 = 0;
  for (const p of pts) { sxx += p.nx * p.nx; sxy += p.nx * p.ny; syy += p.ny * p.ny; sx += p.nx; sy += p.ny; su += p.u; sux += p.u * p.nx; suy += p.u * p.ny; th3 += Math.max(p.th, ta) ** 3; }
  const [Wx, Wy] = solve([[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]], [sux, suy, su]) || [0, 0];
  const damp = 1 + 9 * F.k * (th3 / n) * dt / Math.max(R, 0.5);
  for (let i = 0; i < n; i++) {
    const p = pts[i], w = Wx * p.nx + Wy * p.ny;
    let u = w + (p.u - w) / damp;                     // relaxing
    u += Vx * p.nx + Vy * p.ny;                       // carried
    u = Math.max(u, -Ur);                             // the rear can only recede so fast
    u = Math.max(-umax, Math.min(umax, u));
    if (u < 0) { const ch = chord(pts, i); u = Math.max(u, -Math.max(0, ch / 2 - 0.6) / dt); }   // never past the middle
    p.u = u;
  }
  for (const p of pts) { p.x += p.u * p.nx * dt; p.y += p.u * p.ny * dt; p.vx = p.u * p.nx; p.vy = p.u * p.ny; }
  smoothen(pts, 0.08 + (F.smooth ?? 0.3) * 0.4);   // a little always: without it, ripples grow
  if (F.line > 0) tension(pts, F.line * dt, 1 / R0);
  deloop(pts);
  respace(pts);
  // how thick it may get across its motion: a drop dragged faster than its back can let go is
  // drawn out behind, but does not swell sideways past (thick) × its resting width (the sideways
  // swelling is the cubic law's front racing ahead of a pinned back; real drops neck into a rivulet
  // instead). Moving and off the titles only: resting, and on a title, it spreads as it likes
  // (measured along the pointer's own velocity now: the averaged way lags a sudden flick)
  const ps = Math.hypot(F.pvx, F.pvy);
  if ((F.thick || F.tail) && ps > 150) {
    const ex = F.pvx / ps, ey = F.pvy / ps;
    const c3 = centroid(pts), on = Math.min(1, (ps - 150) / 250) * (1 - onTitle);
    let lo = Infinity, hi = -Infinity;
    for (const p of pts) { const s = -(p.x - c3.x) * ey + (p.y - c3.y) * ex; lo = Math.min(lo, s); hi = Math.max(hi, s); }
    const w = hi - lo, wmax = 2 * R0 * (F.thick || 1e9);
    if (w > wmax && on > 0) {
      const f = 1 - on * (1 - wmax / w), mid = (hi + lo) / 2;
      for (const p of pts) {
        const s = -(p.x - c3.x) * ey + (p.y - c3.y) * ex, ds = (s - mid) * (f - 1);
        p.x += -ey * ds; p.y += ex * ds;
      }
    }
    // and how long: what lies behind its front further than (tail) resting radii is drawn in toward
    // the front, the whole back end scaled together (so it stays one smooth shape)
    if (F.tail && on > 0) {
      let fr = -Infinity, bk = Infinity;
      for (const p of pts) { const a = (p.x - c3.x) * ex + (p.y - c3.y) * ey; fr = Math.max(fr, a); bk = Math.min(bk, a); }
      const L = fr - bk, Lmax = R0 * (2 + F.tail);
      if (L > Lmax) {
        const f = 1 - on * (1 - Lmax / L);
        for (const p of pts) { const a = (p.x - c3.x) * ex + (p.y - c3.y) * ey, da = (a - fr) * (f - 1); p.x += ex * da; p.y += ey * da; }
      }
    }
  }
  // the pointer is never left outside: moving fast and off the titles, if the drop's head has fallen more than half a
  // radius behind it (its back cannot let go fast enough), the drop is pulled along by the rest, as it is
  {
    const c2 = centroid(pts);
    let fr = -Infinity;
    for (const p of pts) fr = Math.max(fr, (p.x - c2.x) * ex + (p.y - c2.y) * ey);
    const ld = (fr - R0) * Math.exp(-pts.still / 0.2), gx = c2.x + ex * ld, gy = c2.y + ey * ld;
    const dx = F.px - gx, dy = F.py - gy, dl = Math.hypot(dx, dy), lim = R0 * ((F.lag ?? 0.5) + 4 * Math.max(onTitle, 1 - sp / 400));   // (slow, or on a title, it may be drawn off)
    if (dl > lim) { const s = (dl - lim) / dl; for (const p of pts) { p.x += dx * s; p.y += dy * s; } }
  }
  return Math.hypot(F.px - hx, F.py - hy);
}
