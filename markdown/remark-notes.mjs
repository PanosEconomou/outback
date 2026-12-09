// Typora-flavoured Markdown, made to work on the web:
// - links to other notes (`../Defects/Gauging.md#Some-Heading`) become site URLs (`/Defects+Gauging#some-heading`)
// - relative images (`_Gauging.assets/x.svg`, Markdown or <img>) point at the copied assets
// - Typora's `[toc]` placeholder becomes <nav data-toc>, filled by rehype-toc.mjs
import path from 'node:path';
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { slug } from 'github-slugger';
import { visit, SKIP } from 'unist-util-visit';

// Typora writes heading anchors with their punctuation (#free-theory-(intuition)); ids drop it
const safeDecode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

export const noteUrl = (id) => '/' + id.split('/').map(encodeURIComponent).join('+');

// A PNG that is mostly transparent is a drawing (ink on nothing). Dark mode inverts drawings,
// as it does SVGs, so black strokes stay visible; photos and screenshots are left alone.
const drawings = new Map();
function isDrawing(file) {
  if (!/\.png$/i.test(file)) return false;
  if (drawings.has(file)) return drawings.get(file);
  let yes = false;
  try {
    const { data, width, height } = PNG.sync.read(fs.readFileSync(file));
    let clear = 0, n = 0;
    const step = Math.max(1, Math.floor((width * height) / 40000));   // sample about 40k pixels
    for (let i = 0; i < width * height; i += step, n++) if (data[i * 4 + 3] < 16) clear++;
    yes = clear / n > 0.4;
  } catch {}
  drawings.set(file, yes);
  return yes;
}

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
      if (node.type === 'image') {
        if (!external(node.url) && isDrawing(path.resolve(dir, decodeURI(node.url)))) {
          node.data = { ...node.data, hProperties: { ...(node.data?.hProperties || {}), dataDrawing: '' } };
        }
        node.url = asset(node.url);
      }
      else if (node.type === 'link') node.url = link(node.url);
      else if (node.type === 'html') {
        node.value = node.value
          .replace(/(<img\b[^>]*?\bsrc=")([^"]+)(")/gi, (_, a, u, b) =>
            a + asset(u) + b + (!external(u) && isDrawing(path.resolve(dir, decodeURI(u))) ? ' data-drawing' : ''))
          .replace(/(<a\b[^>]*?\bhref=")([^"]+)(")/gi, (_, a, u, b) => a + link(u) + b);
      }
    });
  };
}
