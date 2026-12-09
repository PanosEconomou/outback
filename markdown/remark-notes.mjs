// Typora-flavoured Markdown, made to work on the web:
// - links to other notes (`../Defects/Gauging.md#Some-Heading`) become site URLs (`/Defects+Gauging#some-heading`)
// - relative images (`_Gauging.assets/x.svg`, Markdown or <img>) point at the copied assets
// - Typora's `[toc]` placeholder becomes <nav data-toc>, filled by rehype-toc.mjs
import path from 'node:path';
import { slug } from 'github-slugger';
import { visit, SKIP } from 'unist-util-visit';

// Typora writes heading anchors with their punctuation (#free-theory-(intuition)); ids drop it
const safeDecode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

export const noteUrl = (id) => '/' + id.split('/').map(encodeURIComponent).join('+');

const external = (u) => /^([a-z]+:|\/\/|#|\/)/i.test(u);

export default function remarkNotes({ contentRoot, assets = '/_notes' } = {}) {
  return (tree, file) => {
    const here = file.path || file.history?.[0];
    if (!here || !contentRoot) return;
    const dir = path.dirname(here);
    const rel = (u) => path.relative(contentRoot, path.resolve(dir, decodeURI(u)));
    const asset = (u) => external(u) ? u : assets + '/' + rel(u).split(path.sep).map(encodeURIComponent).join('/');
    const link = (u) => {
      if (external(u)) return u.startsWith('#') ? u.toLowerCase() : u;
      const [p, hash] = u.split('#');
      if (!/\.md$/i.test(p)) return asset(u);
      const id = rel(p).replace(/\.md$/i, '').split(path.sep).join('/');
      return noteUrl(id) + (hash ? '#' + slug(safeDecode(hash)) : '');
    };

    visit(tree, (node, index, parent) => {
      if (node.type === 'paragraph' && node.children?.length === 1 && node.children[0].type === 'text'
          && /^\s*\[toc\]\s*$/i.test(node.children[0].value) && parent) {
        parent.children[index] = { type: 'toc', data: { hName: 'nav', hProperties: { className: ['note-toc'], dataToc: '', ariaLabel: 'In this note' } } };
        return SKIP;
      }
      if (node.type === 'image') node.url = asset(node.url);
      else if (node.type === 'link') node.url = link(node.url);
      else if (node.type === 'html') {
        node.value = node.value
          .replace(/(<img\b[^>]*?\bsrc=")([^"]+)(")/gi, (_, a, u, b) => a + asset(u) + b)
          .replace(/(<a\b[^>]*?\bhref=")([^"]+)(")/gi, (_, a, u, b) => a + link(u) + b);
      }
    });
  };
}
