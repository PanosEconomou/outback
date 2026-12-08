// Fills each <nav data-toc> (Typora's `[toc]`) with a nested list of the note's headings.
// Headings get their ids here, the same way Astro would (github-slugger over their text),
// so links from other notes keep working; Astro leaves ids that are already set.
import Slugger from 'github-slugger';
import { visit } from 'unist-util-visit';

const text = (node) => {
  let s = '';
  visit(node, (c) => { if (c.type === 'text') s += c.value; });
  return s;
};
const el = (tagName, properties, children = []) => ({ type: 'element', tagName, properties, children });
// strip ids and footnote anchors from a heading's content before reusing it as a link label
const label = (children) => structuredClone(children).map(function clean(n) {
  if (n.type !== 'element') return n;
  if (n.tagName === 'a') return { type: 'element', tagName: 'span', properties: {}, children: n.children.map(clean) };
  const { id, ...props } = n.properties || {};
  return { ...n, properties: props, children: (n.children || []).map(clean) };
});

export default function rehypeToc({ levels = [1, 2, 3] } = {}) {
  return (tree) => {
    const navs = [], heads = [], slugger = new Slugger();
    visit(tree, 'element', (n) => {
      if (n.properties?.dataToc !== undefined) navs.push(n);
      const m = /^h([1-6])$/.exec(n.tagName);
      if (!m) return;
      n.properties ||= {};
      if (typeof n.properties.id !== 'string') n.properties.id = slugger.slug(text(n));
      heads.push({ n, depth: +m[1] });
    });
    if (!navs.length) return;
    // the first h1 is the note's title: leave it out
    const firstH1 = heads.findIndex((h) => h.depth === 1);
    const list = heads.filter((h, i) => i !== firstH1 && levels.includes(h.depth));
    if (!list.length) { for (const nav of navs) nav.children = []; return; }
    const min = Math.min(...list.map((h) => h.depth));
    // nest by depth: a stack of open <ol>s
    const root = el('ol', {}), stack = [{ depth: min, ol: root }];
    for (const { n, depth } of list) {
      while (stack.length > 1 && depth < stack.at(-1).depth) stack.pop();
      if (depth > stack.at(-1).depth) {
        const parentLi = stack.at(-1).ol.children.at(-1);
        const ol = el('ol', {});
        if (parentLi) parentLi.children.push(ol); else stack.at(-1).ol.children.push(el('li', {}, [ol]));
        stack.push({ depth, ol });
      }
      stack.at(-1).ol.children.push(el('li', {}, [el('a', { href: '#' + n.properties.id }, label(n.children))]));
    }
    for (const nav of navs) nav.children = [el('p', { className: ['toc-label'] }, [{ type: 'text', value: 'In this note' }]), structuredClone(root)];
  };
}
