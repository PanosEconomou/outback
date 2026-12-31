// Statements, proofs and asides, from the way the notes are already written.
//
//   **<u>Definition:</u>** …      → <section class="stmt" data-kind="definition"> with a run-in label
//   (Definition, Theorem, Proposition, Lemma, Corollary get the panel; it also takes the display
//   math and lists right after the paragraph, and a following paragraph that continues the sentence)
//   **<u>Example:</u>**, Remark, Note, Exercise, Notation, Observation → run-in label, no panel
//   ***Proof:***                  → run-in "Proof." label
//   $$\begin{equation}\tag*{$\Box$}\end{equation}$$  → a small ∎ at the right
//   > **<u>Observation:</u>** …   → <aside class="aside"> with its label on its own line
import { visit } from 'unist-util-visit';
import { anchorOf } from './anchor.mjs';

const FORMAL = new Set(['definition', 'theorem', 'proposition', 'lemma', 'corollary']);
const RUNIN = new Set(['example', 'examples', 'remark', 'note', 'exercise', 'notation', 'observation']);
const FIX = { defintion: 'definition', previousdefinition: 'definition' };

const text = (n) => n.type === 'text' ? n.value : n.type === 'inlineCode' ? n.value : (n.children || []).map(text).join('');
const html = (value) => ({ type: 'html', value });
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const nice = (k) => k.charAt(0).toUpperCase() + k.slice(1);

// the label at the start of a paragraph, if any: { kind, style: 'u' | 'proof', strip }
function labelOf(p) {
  const first = p?.children?.[0];
  if (!first) return null;
  if (first.type === 'strong' && first.children?.some((c) => c.type === 'html' && /^<u>$/i.test(c.value))) {
    const word = text(first).replace(/[*:\s]/g, '').toLowerCase();
    const kind = FIX[word] || word;
    if (FORMAL.has(kind) || RUNIN.has(kind)) return { kind, style: 'u' };
  }
  // ***Proof:*** / ***Note:*** (strong inside emphasis, or the other way round)
  if ((first.type === 'emphasis' || first.type === 'strong') && first.children?.length === 1
      && (first.children[0].type === 'strong' || first.children[0].type === 'emphasis')) {
    const word = text(first).replace(/[:\s]/g, '').toLowerCase();
    if (word === 'proof' || RUNIN.has(word)) return { kind: word, style: 'proof' };
  }
  // **Note:** inside a blockquote
  if (first.type === 'strong') {
    const word = text(first).replace(/[*:\s]/g, '').toLowerCase();
    if (RUNIN.has(word)) return { kind: word, style: 'plain' };
  }
  return null;
}

function replaceLabel(p, cls, word) {
  p.children[0] = html(`<span class="${cls}">${esc(word)}</span>`);
  const next = p.children[1];
  if (next?.type === 'text') next.value = next.value.replace(/^\s+/, ' ');
}

const isQed = (n) => n.type === 'math' && /^\s*\\begin\{equation\*?\}\s*\\tag\*?\{\s*\$?\\(Box|square|blacksquare)\$?\s*\}\s*\\end\{equation\*?\}\s*$/.test(n.value);
const continues = (p) => p.type === 'paragraph' && !labelOf(p) && /^[a-z,.;:)]/.test(text(p).trim());

export default function remarkStatements() {
  return (tree) => {
    // asides first: blockquotes that start with a label
    visit(tree, 'blockquote', (bq) => {
      const p = bq.children?.[0];
      const lab = p?.type === 'paragraph' && labelOf(p);
      if (!lab) return;   // an unlabelled one is a quote, and stays a <blockquote>
      bq.data = { ...(bq.data || {}), hName: 'aside', hProperties: { className: ['aside'] } };
      replaceLabel(p, 'aside-label', nice(lab.kind));
    });

    // Where the index links to (markdown/anchor.mjs): a definition's defined words (bold, else
    // underlined) carry their own ids; a named result's id goes on the statement. First one wins.
    const used = new Set();
    const take = (a) => (a && a !== 'term-' && !used.has(a) ? (used.add(a), a) : null);
    // (the words' text with their maths in it, as the Markdown has it: **$A$-module** → term-a-module)
    const raw = (n) => n.type === 'inlineMath' ? `$${n.value}$` : n.value != null ? n.value : (n.children || []).map(raw).join('');
    const anchor = (group, kind, props) => {
      const kids = group[0].children.slice(1);
      if (kind === 'definition') {
        // the defined words can come after a displayed equation, in the statement's next paragraph
        const paras = group.filter((g) => g.type === 'paragraph').map((g, i) => (i ? g.children : kids));
        let any = false;
        for (const ks of paras) for (const k of ks) if (k.type === 'strong') {
          const a = take(anchorOf(raw(k).trim())); any = true;
          if (a) k.data = { ...(k.data || {}), hProperties: { ...(k.data?.hProperties || {}), id: a } };
        }
        // no bold: the underlined words are the defined ones (each <u> takes its own id)
        if (!any) for (const ks of paras) for (let j = 0; j < ks.length; j++) {
          if (ks[j].type !== 'html' || !/^<u>$/i.test(ks[j].value)) continue;
          const e = ks.findIndex((k, x) => x > j && k.type === 'html' && /^<\/u>$/i.test(k.value));
          if (e < 0) break;
          const a = take(anchorOf(ks.slice(j + 1, e).map(raw).join('').trim()));
          if (a) ks[j].value = `<u id="${a}">`;
          j = e;
        }
      } else {
        const m = kids.map(text).join('').match(/^\s*\(\s*([^)\n]{2,80}?)\s*\)/);
        const a = m && take(anchorOf(m[1].trim()));
        if (a) props.id = a;
      }
    };
    const walk = (parent) => {
      const kids = parent.children || [];
      const out = [];
      for (let i = 0; i < kids.length; i++) {
        const n = kids[i];
        if (isQed(n)) { out.push(html('<p class="qed-line"><span class="qed" aria-label="End of proof">∎</span></p>')); continue; }
        if (n.type !== 'paragraph') { out.push(n); continue; }
        const lab = labelOf(n);
        if (!lab) { out.push(n); continue; }
        if (lab.kind === 'proof') { replaceLabel(n, 'proof-label', 'Proof.'); out.push(n); continue; }
        if (!FORMAL.has(lab.kind)) { replaceLabel(n, 'runin-label', nice(lab.kind) + '.'); out.push(n); continue; }
        replaceLabel(n, 'stmt-label', nice(lab.kind) + '.');
        const group = [n];
        while (i + 1 < kids.length) {
          const m = kids[i + 1];
          if (m.type === 'math' && !isQed(m)) { group.push(m); i++; continue; }
          if (m.type === 'list' || continues(m)) { group.push(m); i++; continue; }
          break;
        }

        const props = { className: ['stmt'], dataKind: lab.kind };
        anchor(group, lab.kind, props);
        out.push({ type: 'stmt', data: { hName: 'section', hProperties: props }, children: group });
      }
      parent.children = out;
    };
    walk(tree);
    // a defined word the index found in the definition's block but past where its statement ends on
    // the page (after a displayed equation, say): any bold word left claims its anchor too
    visit(tree, 'strong', (k) => {
      if (k.data?.hProperties?.id) return;
      const a = take(anchorOf(raw(k).trim()));
      if (a) k.data = { ...(k.data || {}), hProperties: { ...(k.data?.hProperties || {}), id: a } };
    });
  };
}
