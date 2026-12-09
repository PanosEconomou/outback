// After a build, list links between pages that lead nowhere: a missing page, a missing
// heading, or a missing asset. It warns; it does not fail the build.
import fs from 'node:fs';
import path from 'node:path';

const pagesIn = (dir) => {
  const out = new Map();
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === 'index.html') out.set('/' + path.relative(dir, d).split(path.sep).join('/'), fs.readFileSync(p, 'utf8'));
    }
  };
  walk(dir);
  return out;
};
const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&#x26;/g, '&').replace(/&quot;/g, '"');
const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

export function checkLinks(dir) {
  const pages = pagesIn(dir);
  const ids = new Map([...pages].map(([k, v]) => [k.replace(/\/$/, '') || '/', new Set([...v.matchAll(/\bid="([^"]+)"/g)].map((m) => unescape(m[1])))]));
  const broken = [];
  for (const [from, html] of pages) {
    // only the page's own text: the contents/index (class="book…") is generated and always right
    const own = html.split(/<div[^>]*class="book/)[0];
    for (const [, raw] of own.matchAll(/<a [^>]*href="(\/[^"]*)"/g)) {
      const href = unescape(raw), [p, frag] = href.split('#');
      const page = decode(p).replace(/\/$/, '') || '/';
      if (/\.[a-z0-9]+$/i.test(page)) { if (!fs.existsSync(path.join(dir, page))) broken.push([from, href, 'no such file']); continue; }
      if (!ids.has(page)) { broken.push([from, href, 'no such page']); continue; }
      if (frag && !ids.get(page).has(decode(frag))) broken.push([from, href, 'no such heading']);
    }
  }
  return broken;
}
