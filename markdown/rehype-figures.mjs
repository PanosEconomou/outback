// A picture on its own line becomes a figure, and its Markdown title (the quoted text after the
// address) becomes its caption and credit:
//
//   ![alt](tiles.jpg "Photo by [Jane Doe](https://unsplash.com/@jane) on [Unsplash](https://unsplash.com)")
//   ![alt](tiles.jpg "A tiling that only looks random | Photo by [Jane](…) on Unsplash")
//
// Before a `|` is a caption (a line under the picture); after it, or the whole title when there
// is no `|`, is a credit, set small up the picture's edge rather than on a line of its own.
// [text](url) links work in both. A picture inside a sentence keeps its title as a tooltip.
import { visit } from 'unist-util-visit';

const el = (tagName, properties, children = []) => ({ type: 'element', tagName, properties, children });
const blank = (n) => n.type === 'text' && !n.value.trim();

// [text](url) → links, the rest plain text
export function inline(s) {
  const out = [], re = /\[([^\]]+)\]\(\s*<?([^)\s>]+)>?\s*\)/g;
  let at = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > at) out.push({ type: 'text', value: s.slice(at, m.index) });
    const ext = /^[a-z]+:/i.test(m[2]);
    out.push(el('a', { href: m[2], ...(ext ? { rel: ['noopener'] } : {}) }, [{ type: 'text', value: m[1] }]));
    at = re.lastIndex;
  }
  if (at < s.length) out.push({ type: 'text', value: s.slice(at) });
  return out;
}
export function splitTitle(title = '') {
  const i = title.indexOf('|');
  const caption = i < 0 ? '' : title.slice(0, i).trim(), credit = (i < 0 ? title : title.slice(i + 1)).trim();
  return { caption, credit };
}

export default function rehypeFigures() {
  return (tree) => {
    visit(tree, 'element', (p, index, parent) => {
      if (p.tagName !== 'p' || !parent || index == null) return;
      const kids = p.children.filter((c) => !blank(c));
      if (kids.length !== 1) return;
      // the picture, maybe wrapped in a link
      const k = kids[0], img = k.tagName === 'img' ? k : k.tagName === 'a' && k.children.filter((c) => !blank(c)).length === 1 && k.children.find((c) => c.tagName === 'img');
      const title = img?.properties?.title;
      if (!img || typeof title !== 'string' || !title.trim()) return;
      delete img.properties.title;
      const { caption, credit } = splitTitle(title);
      const box = [k];
      if (credit) box.push(el('small', { className: ['credit'] }, inline(credit)));
      const fig = [el('span', { className: ['pic-box'] }, box)];
      if (caption) fig.push(el('figcaption', {}, inline(caption)));
      parent.children[index] = el('figure', { className: ['pic'] }, fig);
    });
  };
}
