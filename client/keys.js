// Keyboard-first navigation.
//   anywhere:  /  search · c i  contents / index · ?  help · Esc  step back
//   note page: j k  scroll · J K  sections · g G  top / bottom
//   book:      j k  entries · h l  columns · J K  chapters / letters · g G · Enter
// Single letters never fire while a text field has focus.
import { fuzzy } from './fuzzy.js';

const book = document.getElementById('book');
const help = document.getElementById('help');
const top = book?.querySelector('.top');
const disc = document.querySelector('[data-disc]');
let Q, T, I, count, opener = null;
function bind() {
  Q = document.getElementById('q'); T = document.getElementById('toc');
  I = document.getElementById('idx'); count = document.getElementById('count');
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
const smooth = reduce ? 'auto' : 'smooth';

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
function reveal(el, block = 'nearest') {
  // on the home page, selecting anything with the keys first lifts the sheet to the top
  if (!isOverlay && book.getBoundingClientRect().top > 1) scrollTo({ top: book.getBoundingClientRect().top + scrollY, behavior: 'auto' });
  // then scroll just enough to show el below the book's sticky bar
  const r = el.getBoundingClientRect(), top = scrollerTop() + 20, bot = innerHeight - 40;
  let dy = 0;
  if (block === 'center') dy = r.top + r.height / 2 - (top + bot) / 2;
  else if (r.top < top) dy = r.top - top;
  else if (r.bottom > bot) dy = r.bottom - bot;
  if (dy) (isOverlay && !book.hidden ? book : window).scrollBy({ top: dy, behavior: 'auto' });
}

// ---- search
function filter() {
  if (!T || !I) return;
  let shownRows = 0, shownTerms = 0;
  for (const ch of T.querySelectorAll('.chapter')) {
    let any = false;
    for (const r of ch.querySelectorAll('.row')) { const ok = fuzzy(r.dataset.q, q); r.hidden = !ok; if (ok) { any = true; if (!r.classList.contains('visit')) shownRows++; } }
    for (const s of ch.querySelectorAll('.sub')) s.hidden = !!q;
    ch.hidden = !any;
  }
  const seen = new Set();
  for (const t of I.querySelectorAll('.term')) { const ok = fuzzy(t.dataset.q, q); t.hidden = !ok; if (ok) { shownTerms++; seen.add(t.dataset.letter); } }
  for (const L of I.querySelectorAll('.letter')) L.hidden = !seen.has(L.dataset.letter);
  count.textContent = q ? `${shownRows} notes · ${shownTerms} terms` : '';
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
  return list.find((el) => el.getBoundingClientRect().top > scrollerTop()) || list[0];
}
function goSection(sec) {
  section = sec;
  if (!T) return;
  const here = sec === 'contents' && T.querySelector('.row.here:not([hidden])');
  if (here) return select(here, 'center');
  // on the home page, c lifts the sheet to the top so its bar sticks
  if (!isOverlay && sec === 'contents') scrollTo({ top: book.getBoundingClientRect().top + scrollY, behavior: 'auto' });
  else document.getElementById(sec === 'contents' ? 'contents' : 'index').scrollIntoView({ behavior: 'auto' });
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
function scrollNote(d) { scrollBy({ top: d * innerHeight * 0.18, behavior: 'auto' }); }
function sectionJump(d) {
  const hs = [...article.querySelectorAll('h1, h2, h3')];
  const y = scrollerTop() + 8;
  if (d > 0) { const h = hs.find((h) => h.getBoundingClientRect().top > y + 4); if (h) h.scrollIntoView({ behavior: smooth }); }
  else { const h = [...hs].reverse().find((h) => h.getBoundingClientRect().top < y - 4); if (h) h.scrollIntoView({ behavior: smooth }); else scrollTo({ top: 0, behavior: smooth }); }
}

// ---- keys
function inBook() { return bookOpen() && (isOverlay || sel || (Q && document.activeElement === Q) || !article); }
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (!help.hidden) { if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); help.hidden = true; } return; }
  if (Q && document.activeElement === Q) {
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault(); Q.blur();
      const first = items(section)[0] || items(section === 'contents' ? 'index' : 'contents')[0];
      select(first || null);
    }
    return;
  }
  if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  const book_ = inBook();
  const act = {
    '/': () => { openBook(null, () => { Q?.focus(); Q?.select(); }); },
    '?': () => { help.hidden = false; },
    c: () => openBook('contents'),
    i: () => openBook('index'),
    Escape: () => {
      if (q) { if (Q) Q.value = ''; q = ''; filter(); select(null); return; }
      if (sel && !isOverlay) return select(null);
      closeBook() || select(null);
    },
    j: () => (book_ ? step(1) : article && scrollNote(1)),
    k: () => (book_ ? step(-1) : article && scrollNote(-1)),
    J: () => (book_ ? group(1) : article && sectionJump(1)),
    K: () => (book_ ? group(-1) : article && sectionJump(-1)),
    h: () => book_ && side(-1),
    l: () => book_ && side(1),
    g: () => (book_ ? select(items(section)[0]) : scrollTo({ top: 0, behavior: smooth })),
    G: () => (book_ ? select(items(section).at(-1)) : scrollTo({ top: document.body.scrollHeight, behavior: smooth })),
    Enter: () => book_ && sel && activate(),
  }[e.key];
  if (act) { e.preventDefault(); act(); }
});

// ---- clicks
document.addEventListener('click', (e) => {
  const o = e.target.closest('[data-open]');
  if (o) { e.preventDefault(); o.dataset.open === 'help' ? (help.hidden = false) : openBook(o.dataset.open); return; }
  if (e.target.closest('[data-close]')) { closeBook(); return; }
  const j = e.target.closest('[data-jump]');
  if (j) { e.preventDefault(); jump(j.dataset.jump); }
});
help.addEventListener('click', (e) => { if (e.target === help) help.hidden = true; });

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
