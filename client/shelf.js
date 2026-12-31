// The index, shelved. Safari does some work for every element in the page on every frame that
// anything animates (the drop does, all the time), visible or not, and content-visibility doesn't
// spare it: with the whole index live the drop runs at about 20 fps there. So an index entry far
// from the screen keeps its box, at its exact height, but gives up what's inside it (the word, the
// leader, the links, any equations), and gets it back as it scrolls near. The layout never moves,
// and search and the keys still find every entry where it is. Paused while searching, printing,
// or after ⌘F / Ctrl-F (until the next click), so find-in-page sees every word.
const NEAR = 500;   // px above and below the screen kept whole

let I = null, tops = [], terms = [], width = 0, queued = false, ro = null;
const why = new Set();   // reasons to keep everything whole: 'search', 'print', 'find'
const paused = () => why.size > 0;

function restore(t) {
  if (!t._kids) return;
  t.replaceChildren(...t._kids); t._kids = null; t.style.height = '';
}
function shelve(t, h) {
  if (t._kids) return;
  t._kids = [...t.childNodes]; t.replaceChildren(); t.style.height = `${h}px`;
}
function restoreAll() { for (const t of terms) restore(t); }

// positions are taken with every entry whole; shelving keeps every box its size, so they hold
// until the index changes width
function measure() {
  if (!I) return;
  restoreAll();
  if (paused()) { tops = []; return; }
  const box = I.getBoundingClientRect();
  width = box.width; terms = [...I.querySelectorAll('.term')]; tops = [];
  if (!box.width) return;   // not shown (the overlay, closed)
  for (const t of terms) { const r = t.getBoundingClientRect(); tops.push([r.top - box.top, r.height]); }
  update();
}

function update() {
  queued = false;
  if (!I || paused() || !tops.length || !I.isConnected) return;
  const box = I.getBoundingClientRect();
  if (!box.width) return;
  const lo = -box.top - NEAR, hi = innerHeight - box.top + NEAR;
  terms.forEach((t, i) => {
    const [y, h] = tops[i];
    if (t.hidden || (y + h > lo && y < hi)) restore(t); else shelve(t, h);
  });
}
const soon = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };

export const shelf = {
  // the index element: the home page's own, or the overlay's once it has borrowed the book
  attach(el) {
    if (!el || el === I) return;
    I = el; ro?.disconnect();
    ro = new ResizeObserver(() => { if (I.getBoundingClientRect().width !== width) measure(); });
    ro.observe(I);
    document.fonts.ready.then(measure);
  },
  // keep everything whole for a reason (searching, printing, find-in-page), or stop
  pause(reason, on) {
    const was = paused();
    if (on) why.add(reason); else why.delete(reason);
    if (paused() === was) return;
    if (paused()) restoreAll(); else measure();
  },
};

addEventListener('scroll', soon, { capture: true, passive: true });
addEventListener('resize', soon, { passive: true });
addEventListener('outback:surface', () => requestAnimationFrame(measure));
addEventListener('beforeprint', () => shelf.pause('print', true));
addEventListener('afterprint', () => shelf.pause('print', false));
addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') shelf.pause('find', true);
}, true);
addEventListener('pointerdown', () => shelf.pause('find', false), true);
