// Keyboard-first navigation.
//   anywhere:  /  search · c i  contents / index · ?  help · Esc  step back
//   note page: j k  scroll · J K  sections · g G  top / bottom
//   book:      j k  entries · h l  columns · J K  chapters / letters · g G · Enter
// Single letters never fire while a text field has focus.
import { fuzzy } from './fuzzy.js';
import { shelf } from './shelf.js';

const book = document.getElementById('book');
const help = document.getElementById('help');
const top = book?.querySelector('.top');
const disc = document.querySelector('[data-disc]');
let Q, T, I, count, opener = null;
function bind() {
  Q = document.getElementById('q'); T = document.getElementById('toc');
  I = document.getElementById('idx'); count = document.getElementById('count');
  shelf.attach(I);
  if (Q && !Q.dataset.bound) {
    Q.dataset.bound = '1';
    Q.addEventListener('input', () => { q = Q.value.trim().toLowerCase(); select(null); filter(); });
  }
}

// On note pages the overlay starts empty and borrows the book from the home page,
// so the 90 note pages don't each carry a copy. It is fetched once, when the browser is idle.
let loading = null;
function load() {
  if (!book?.dataset.src) return Promise.resolve();
  loading ??= fetch(book.dataset.src).then((r) => r.text()).then((html) => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const body = doc.querySelector('#book .book-body');
    if (body) {
      // links in the borrowed book are relative to the page they came from
      const from = new URL(book.dataset.src, location.href);
      for (const el of body.querySelectorAll('[href]')) el.setAttribute('href', new URL(el.getAttribute('href'), from).href);
      book.append(document.importNode(body, true));
    }
    const cur = book.dataset.current && new URL(book.dataset.current, location.href).href;
    const here = cur && [...book.querySelectorAll('.row .t')].find((a) => a.href === cur);
    if (here) { here.closest('.row').classList.add('here'); here.setAttribute('aria-current', 'page'); }
    bind();
  }).catch(() => { loading = null; });
  return loading;
}
if (book?.dataset.src) (window.requestIdleCallback || setTimeout)(() => load(), { timeout: 3000 });
else bind();   // the home page carries its own book
const isOverlay = book?.classList.contains('book-overlay');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

let sel = null, section = 'contents', q = '';

// ---- open / close
const bookOpen = () => !!book && !book.hidden;
function surfaceChanged() { dispatchEvent(new CustomEvent('outback:surface')); }
async function openBook(where, then) {
  if (!book) return;
  if (isOverlay && book.hidden) {
    opener = document.activeElement;
    book.hidden = false; document.documentElement.style.overflow = 'hidden'; surfaceChanged();
  }
  await load();
  if (where) goSection(where);
  then?.();
}
function closeBook() {
  if (!isOverlay || book.hidden) return false;
  book.hidden = true; document.documentElement.style.overflow = ''; select(null); surfaceChanged();
  if (opener?.focus) opener.focus({ preventScroll: true });
  return true;
}
function scrollerTop() { return book && !book.hidden ? (top?.offsetHeight || 64) + 10 : 10; }

// ---- gliding: keyboard scrolls ease toward a target; presses during a glide just move the target
const glide = { sc: null, y: 0, pos: 0, set: 0, raf: 0 };
const scroller = () => (isOverlay && !book.hidden ? book : window);
const curY = (sc) => (sc === window ? scrollY : sc.scrollTop);
const maxY = (sc) => (sc === window ? document.documentElement.scrollHeight - innerHeight : sc.scrollHeight - sc.clientHeight);
const baseY = (sc) => (glide.raf && glide.sc === sc ? glide.y : curY(sc));   // where the view is headed
const ahead = (sc) => baseY(sc) - curY(sc);                                   // how far it still has to go
const absTop = (el, sc) => el.getBoundingClientRect().top - (sc === window ? 0 : sc.getBoundingClientRect().top) + curY(sc);
function glideTo(y, sc = scroller()) {
  y = Math.max(0, Math.min(maxY(sc), Math.round(y)));
  if (reduce) { sc.scrollTo(0, y); return; }
  if (!glide.raf || glide.sc !== sc) { cancelAnimationFrame(glide.raf); glide.raf = 0; glide.sc = sc; glide.pos = glide.set = curY(sc); }
  glide.y = y;
  if (glide.raf) return;
  let last = performance.now();
  const tick = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (Math.abs(curY(glide.sc) - glide.set) > 3) { glide.raf = 0; return; }   // the wheel or a finger took over
    glide.pos += (glide.y - glide.pos) * (1 - Math.exp(-dt * 11));
    if (Math.abs(glide.y - glide.pos) < 0.5) glide.pos = glide.y;
    glide.sc.scrollTo(0, glide.pos); glide.set = curY(glide.sc);
    glide.raf = glide.pos === glide.y ? 0 : requestAnimationFrame(tick);
  };
  glide.raf = requestAnimationFrame(tick);
}
function reveal(el, block = 'nearest') {
  const sc = scroller();
  // on the home page, selecting anything with the keys first lifts the sheet to the top
  let lift = 0;
  if (!isOverlay) { const bt = book.getBoundingClientRect().top - ahead(sc); if (bt > 1) lift = bt; }
  // where el will sit once the view arrives; then move just enough to show it below the sticky bar
  const shift = ahead(sc) + lift, r = el.getBoundingClientRect();
  const t = r.top - shift, b = r.bottom - shift, top = scrollerTop() + 20, bot = innerHeight - 40;
  let dy = 0;
  if (block === 'center') dy = (t + b) / 2 - (top + bot) / 2;
  else if (t < top) dy = t - top;
  else if (b > bot) dy = b - bot;
  if (dy || lift) glideTo(baseY(sc) + lift + dy, sc);
}

// ---- search
function fit(el, lines, perCol, max, width) {
  const k = lines ? Math.max(1, Math.min(max, Math.ceil(lines / perCol))) : 0;
  el.classList.toggle('few', !!k && k < max);
  el.style.columnCount = k && k < max ? String(k) : '';
  el.style.maxWidth = k && k < max ? `calc(${k} * ${width}px + 2 * var(--book-pad))` : '';
}
function filter() {
  if (!T || !I) return;
  if (q) shelf.pause('search', true);   // every entry whole while it might be shown
  let shownRows = 0, shownTerms = 0, rowsAll = 0, chapters = 0;
  for (const ch of T.querySelectorAll('.chapter')) {
    let any = false;
    for (const r of ch.querySelectorAll('.row')) { const ok = fuzzy(r.dataset.q, q); r.hidden = !ok; if (ok) { any = true; rowsAll++; if (!r.classList.contains('visit')) shownRows++; } }
    for (const s of ch.querySelectorAll('.sub')) s.hidden = !!q;
    ch.hidden = !any; if (any) chapters++;
  }
  const seen = new Set();
  for (const t of I.querySelectorAll('.term')) { const ok = fuzzy(t.dataset.q, q); t.hidden = !ok; if (ok) { shownTerms++; seen.add(t.dataset.letter); } }
  for (const L of I.querySelectorAll('.letter')) L.hidden = !seen.has(L.dataset.letter);
  // A few results shouldn't be spread over every column (a chapter in one, its one note in the
  // next, the rest empty): while searching, use only as many columns as the results fill, each
  // kept at its usual width from the left, and keep a chapter with its notes.
  fit(T, q && rowsAll + chapters * 1.5, 8, 3, 380);
  fit(I, q && shownTerms + seen.size, 7, 4, 300);
  count.textContent = q ? `${shownRows} notes · ${shownTerms} terms` : '';
  if (!q) shelf.pause('search', false);
}

// ---- selection inside the book
const items = (sec) => !T ? [] : [...(sec === 'contents' ? T : I).querySelectorAll(sec === 'contents' ? '.row:not([hidden])' : '.term:not([hidden])')];
const sectionOf = (el) => (T?.contains(el) ? 'contents' : 'index');
const groupOf = (el) => sectionOf(el) === 'contents' ? el.closest('.chapter') : el.dataset.letter;
function select(el, block) {
  sel?.classList.remove('sel');
  sel = el || null;
  if (!sel) { dispatchEvent(new CustomEvent('outback:select', { detail: null })); return; }
  section = sectionOf(sel);
  sel.classList.add('sel');
  reveal(sel, block);
  dispatchEvent(new CustomEvent('outback:select', { detail: sel }));
}
function firstVisible(sec) {
  const list = items(sec);
  const shift = ahead(scroller());
  return list.find((el) => el.getBoundingClientRect().top - shift > scrollerTop()) || list[0];
}
function goSection(sec) {
  section = sec;
  if (!T) return;
  const here = sec === 'contents' && T.querySelector('.row.here:not([hidden])');
  if (here) return select(here, 'center');
  // on the home page, c lifts the sheet to the top so its bar sticks; i glides to the index
  const sc = scroller();
  if (!isOverlay && sec === 'contents') glideTo(absTop(book, sc), sc);
  else glideTo(absTop(document.getElementById(sec), sc) - (top?.offsetHeight || 64) - 8, sc);
  select(firstVisible(sec));
}
function step(d) {
  const list = items(section); if (!list.length) return;
  if (!sel || !list.includes(sel)) return select(firstVisible(section));
  select(list[Math.max(0, Math.min(list.length - 1, list.indexOf(sel) + d))]);
}
function group(d) {
  const list = items(section); if (!list.length) return;
  if (!sel || !list.includes(sel)) return select(firstVisible(section));
  const g = groupOf(sel), i = list.indexOf(sel);
  if (d > 0) { let j = i; while (j < list.length && groupOf(list[j]) === g) j++; if (j < list.length) select(list[j]); return; }
  const first = list.findIndex((el) => groupOf(el) === g);
  if (i !== first) return select(list[first]);
  if (first === 0) return;
  const pg = groupOf(list[first - 1]); select(list.find((el) => groupOf(el) === pg));
}
function side(d) {   // columns are layout, not structure: nearest entry in the next column over
  const list = items(section); if (!list.length) return;
  if (!sel || !list.includes(sel)) return select(firstVisible(section));
  const r = sel.getBoundingClientRect(), cy = r.top + r.height / 2;
  const cands = list.map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter((o) => (d > 0 ? o.r.left > r.right - 4 : o.r.right < r.left + 4));
  if (!cands.length) return;
  const col = d > 0 ? Math.min(...cands.map((o) => o.r.left)) : Math.max(...cands.map((o) => o.r.left));
  const inCol = cands.filter((o) => Math.abs(o.r.left - col) < 30);
  inCol.sort((a, b) => Math.abs(a.r.top + a.r.height / 2 - cy) - Math.abs(b.r.top + b.r.height / 2 - cy));
  select(inCol[0].el);
}
function jump(id) {
  const el = document.getElementById(id); if (!el) return;
  if (el.hidden) { if (Q) Q.value = ''; q = ''; filter(); }
  select(el, 'center');
  el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1200);
}
function activate() {
  if (!sel) return;
  const j = sel.querySelector('[data-jump]');
  if (j) return jump(j.dataset.jump);
  const a = sel.querySelector('a[href]'); if (a) location.href = a.href;
}

// ---- reading a note
const article = document.querySelector('.note');
function scrollNote(d) { glideTo(baseY(window) + d * innerHeight * 0.22, window); }
function sectionJump(d) {
  const hs = [...article.querySelectorAll('h1, h2, h3')], shift = ahead(window), y = 24;
  const at = (h) => h.getBoundingClientRect().top - shift;
  const h = d > 0 ? hs.find((h) => at(h) > y + 4) : [...hs].reverse().find((h) => at(h) < y - 4);
  glideTo(h ? absTop(h, window) - y : (d > 0 ? maxY(window) : 0), window);
}

// ---- keys
function inBook() { return bookOpen() && (isOverlay || sel || (Q && document.activeElement === Q) || !article); }
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (help && !help.hidden) { if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); help.hidden = true; } return; }
  if (Q && document.activeElement === Q) {
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault(); Q.blur();
      const pool = items(section).length ? items(section) : items(section === 'contents' ? 'index' : 'contents');
      // a match that contains what you typed beats one that only spells it out letter by letter
      // (in either part of the book: "bialgebra" is found in the index even when the contents match too)
      const lq = q.toLowerCase(), has = (el) => (el.dataset.q || el.textContent).toLowerCase().includes(lq);
      const first = (lq && (pool.find(has) || items('contents').find(has) || items('index').find(has))) || pool[0];
      select(first || null);
      // (Enter, like Esc and ↓, only moves you onto the best match: a second Enter opens it, as on the blog)
    }
    return;
  }
  if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  const book_ = inBook();
  const act = {
    '/': () => { openBook(null, () => { Q?.focus(); Q?.select(); }); },
    '?': () => (help ? (help.hidden = false) : dispatchEvent(new CustomEvent('outback:help'))),   // no dialog: the site's own legend
    d: () => toggleTheme(),
    c: () => openBook('contents'),
    i: () => openBook('index'),
    Escape: () => {
      if (q) { if (Q) Q.value = ''; q = ''; filter(); select(null); return; }
      if (sel && !isOverlay) return select(null);
      closeBook() || select(null);
    },
    j: () => (book_ ? step(1) : scrollNote(1)),
    k: () => (book_ ? step(-1) : scrollNote(-1)),
    J: () => (book_ ? group(1) : article && sectionJump(1)),
    K: () => (book_ ? group(-1) : article && sectionJump(-1)),
    h: () => book_ && side(-1),
    l: () => book_ && side(1),
    g: () => (book_ ? select(items(section)[0]) : glideTo(0, window)),
    G: () => (book_ ? select(items(section).at(-1)) : glideTo(maxY(window), window)),
    Enter: book_ && sel ? () => activate() : null,   // otherwise Enter is the browser's: follow the focused link
  }[e.key];
  if (act) { e.preventDefault(); act(); }
});

// ---- clicks
document.addEventListener('click', (e) => {
  const o = e.target.closest('[data-open]');
  if (o) { e.preventDefault(); o.dataset.open === 'help' ? (help ? (help.hidden = false) : dispatchEvent(new CustomEvent('outback:help'))) : openBook(o.dataset.open); return; }
  if (e.target.closest('[data-close]')) { closeBook(); return; }
  const j = e.target.closest('[data-jump]');
  if (j) { e.preventDefault(); jump(j.dataset.jump); }
});
help?.addEventListener('click', (e) => { if (e.target === help) help.hidden = true; });

// ---- other pages can ask for a search: dispatchEvent(new CustomEvent('outback:search', { detail: 'boson' }))
addEventListener('outback:search', (e) => openBook(null, () => {
  if (!Q) return;
  Q.value = String(e.detail || ''); Q.dispatchEvent(new Event('input')); Q.focus();
}));

// ---- d: light / dark, remembered on this browser (Layout applies it before the first paint)
function toggleTheme() {
  const root = document.documentElement;
  const now = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const next = now === 'dark' ? 'light' : 'dark';
  root.dataset.theme = next;
  try { localStorage.setItem('outback-theme', next); } catch {}
}

// ---- the phone edge tab thins while you read down, and comes back on the way up or when you stop
if (disc) {
  let lastY = scrollY, idle;
  addEventListener('scroll', () => {
    const y = scrollY;
    if (Math.abs(y - lastY) < 4) return;
    disc.classList.toggle('thin', y > lastY && y > 80);
    lastY = y;
    clearTimeout(idle); idle = setTimeout(() => disc.classList.remove('thin'), 450);
  }, { passive: true });
}

// ---- the book's top bar gets a hairline once content scrolls under it
if (top) {
  const mark = () => top.classList.toggle('stuck', isOverlay ? book.scrollTop > 4 : top.getBoundingClientRect().top <= 0.5 && scrollY > 4);
  (isOverlay ? book : window).addEventListener('scroll', mark, { passive: true });
  mark();
}
