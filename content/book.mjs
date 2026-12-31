// Turn a collection of notes into a book: numbered chapters, "also here" cross-listings
// from links, and a back-of-book index of defined terms and named results.
// Everything is derived from what is already in the notes; nothing is added by hand.
import path from 'node:path';

export const noteUrl = (id) => '/' + id.split('/').map(encodeURIComponent).join('+');

const clean = (s) => s.replace(/[*`]/g, '').replace(/_/g, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const sortKey = (t) => t.replace(/^(the|a|an)\s+/i, '').toLowerCase();

/** Chapter name for a top-level folder: `Classical_Physics` -> `Classical Physics`, `_class_notes` -> `Class notes`. */
export function chapterName(dir, names = {}) {
  if (names[dir]) return names[dir];
  const s = dir.replace(/^_+/, '').replace(/[_-]+/g, ' ');
  return dir.startsWith('_') ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : s;
}

/** Title of a note: its first `# ` heading, else its file name. */
export function noteTitle(id, body = '') {
  const m = body.match(/^#\s+(.+)$/m);
  return m ? clean(m[1]) : id.split('/').pop().replace(/[_-]+/g, ' ');
}

const handleOf = (id) => id.split('/').pop().replace(/[_-]+/g, ' ');
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// ---- index terms
import { anchorOf } from '../markdown/anchor.mjs';

const LABEL = /\*\*<u>\*?(Definition|Defintion|Theorem|Proposition|Lemma|Corollary)\*?:?\*?<\/u>\*\*/i;
const BOLD = /(\$[^$\n]{1,40}\$)?\*\*([^*\n]{1,80}?)\*\*(\$[^$\n]{1,20}\$)?/g;
const UNDER = /<u>([^<\n]{1,80})<\/u>/g;
const NAMED = /^\s*\*?\(\s*\*?([^)\n]{2,80}?)\*?\s*\)/;

function termsOf(body) {
  const out = [];
  let heading = null;
  for (const para of body.split(/\n\s*\n/)) {
    const hm = para.trim().match(/^#{1,4}\s+(.+)/);
    if (hm) heading = clean(hm[1]);
    const m = para.match(LABEL);
    if (!m) continue;
    const kind = m[1].toLowerCase();
    let rest = para.slice(m.index + m[0].length);
    const cut = rest.indexOf('**<u>'); if (cut >= 0) rest = rest.slice(0, cut);
    if (kind.startsWith('def')) {
      // (each with the anchor of the word as the page has it: the bold text alone, before trimming)
      let found = [...rest.matchAll(BOLD)].map((x) => ({ t: (x[1] || '') + x[2].trim() + (x[3] || ''), a: anchorOf(x[2].trim()) }));
      if (!found.length) found = [...rest.matchAll(UNDER)].map((x) => ({ t: x[1].trim(), a: anchorOf(x[1].trim()) }));
      found = found
        .map((f) => ({ ...f, t: f.t.replace(/[\s.,:;]+$/, '').replace(/\s+(of|in|over|on|for|to|by|under|with)$/, '').trim() }))
        .filter((f) => f.t.length > 1 && !/^(note|example)/i.test(f.t));
      for (const f of found) out.push({ t: f.t, def: true, heading, anchor: f.a });
    } else {
      const nm = rest.match(NAMED);
      if (nm) { const t = nm[1].trim().replace(/\*+$/, '').trim(); out.push({ t, def: false, heading, anchor: anchorOf(t) }); }
    }
  }
  return out;
}

const plain = (s) => s.replace(/\$|\\[a-zA-Z]+|[{}]/g, '').replace(/^[^a-zA-Z0-9]+/, '').toLowerCase();

/**
 * @param {{id: string, body?: string}[]} entries  Collection entries.
 * @param {object} [opts]
 * @param {Record<string,string>} [opts.names]  Override chapter names by folder.
 * @param {number} [opts.alsoHere=2]  Links needed for a note to be listed in another chapter.
 */
import { summarize } from './summary.mjs';
export { summarize };

export function buildBook(entries, { names = {}, alsoHere = 2 } = {}) {
  const notes = entries.map((e) => {
    const parts = e.id.split('/');
    return {
      id: e.id, url: noteUrl(e.id), title: noteTitle(e.id, e.body), handle: handleOf(e.id),
      dir: parts[0], chapter: chapterName(parts[0], names), sub: parts.length > 2 ? parts[1] : null,
      body: e.body || '', description: summarize(e.body || ''),
    };
  });
  for (const n of notes) n.showHandle = norm(n.handle) !== norm(n.title);
  const byId = new Map(notes.map((n) => [n.id, n]));

  // links between notes, read from the Markdown
  const links = new Map();
  for (const n of notes) {
    for (const m of n.body.matchAll(/\]\(([^)\s]+?\.md)(?:#[^)]*)?\)/g)) {
      if (/^[a-z]+:/i.test(m[1])) continue;
      const to = path.posix.normalize(path.posix.join(path.posix.dirname(n.id), decodeURI(m[1]))).replace(/\.md$/i, '');
      if (to !== n.id && byId.has(to)) { const k = n.id + '\n' + to; links.set(k, (links.get(k) || 0) + 1); }
    }
  }
  const nbr = new Map(notes.map((n) => [n.id, new Set()]));
  const talk = new Map();
  for (const [k, c] of links) {
    const [a, b] = k.split('\n').map((id) => byId.get(id));
    nbr.get(a.id).add(b.id); nbr.get(b.id).add(a.id);
    if (a.dir !== b.dir) for (const [x, y] of [[a, b], [b, a]]) { const key = x.id + '|' + y.dir; talk.set(key, (talk.get(key) || 0) + c); }
  }

  // chapters: subject folders first, underscore folders (class notes, seminars) after
  const dirs = [...new Set(notes.map((n) => n.dir))]
    .sort((a, b) => (a.startsWith('_') - b.startsWith('_')) || chapterName(a, names).localeCompare(chapterName(b, names)));
  const chapters = dirs.map((dir, ci) => {
    const own = notes.filter((n) => n.dir === dir)
      .sort((a, b) => (a.sub || '').localeCompare(b.sub || '') || sortKey(a.title).localeCompare(sortKey(b.title)));
    own.forEach((n, i) => { n.num = `${ci + 1}.${i + 1}`; n.chapterNum = ci + 1; n.pos = i + 1; });
    return { n: ci + 1, dir, name: chapterName(dir, names), own };
  });
  for (const c of chapters) {
    c.visit = notes.filter((n) => n.dir !== c.dir && (talk.get(n.id + '|' + c.dir) || 0) >= alsoHere)
      .sort((a, b) => sortKey(a.title).localeCompare(sortKey(b.title)));
  }

  // index of terms
  const groups = new Map();
  for (const n of notes) {
    for (const x of termsOf(n.body)) {
      const key = plain(x.t); if (!key) continue;
      if (!groups.has(key)) groups.set(key, { key, forms: new Map(), notes: new Map(), named: true });
      const g = groups.get(key);
      g.forms.set(x.t, (g.forms.get(x.t) || 0) + 1);
      if (x.def) g.named = false;
      if (!g.notes.has(n.id)) g.notes.set(n.id, { note: n, heading: x.heading, anchor: x.anchor });
    }
  }
  const terms = [...groups.values()].map((g) => ({
    key: g.key, named: g.named,
    label: [...g.forms.entries()].sort((a, b) => b[1] - a[1])[0][0],
    locs: [...g.notes.values()].sort((a, b) => a.note.chapterNum - b.note.chapterNum || a.note.pos - b.note.pos),
  })).sort((a, b) => a.key.localeCompare(b.key));

  for (const n of notes) {
    n.seeAlso = [...nbr.get(n.id)].map((id) => byId.get(id)).sort((a, b) => sortKey(a.title).localeCompare(sortKey(b.title)));
    delete n.body;
  }
  return { notes, byId, chapters, terms };
}

/** Split a term label into text and $math$ pieces, for rendering. */
export const mathPieces = (s) => s.split(/(\$[^$]+\$)/).filter(Boolean)
  .map((p) => (p.length > 2 && p.startsWith('$') && p.endsWith('$')) ? { math: p.slice(1, -1) } : { text: p });

export const subName = (s) => s ? s.replace(/[_-]+/g, ' ').replace(/\bqft3\b/i, 'QFT III').replace(/\bcft\b/i, 'CFT').replace(/\bqft\b/i, 'QFT').replace(/^./, (c) => c.toUpperCase()) : '';
