// sitemap.xml with every built page, and a robots.txt that points to it (unless the site has its own).
import fs from 'node:fs';
import path from 'node:path';

export function writeSitemap(dir, site) {
  const urls = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === 'index.html') urls.push('/' + path.relative(dir, d).split(path.sep).join('/'));
    }
  };
  walk(dir);
  urls.sort();
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + urls.map((u) => `  <url><loc>${esc(new URL(u, site).href)}</loc></url>`).join('\n')
    + '\n</urlset>\n';
  fs.writeFileSync(path.join(dir, 'sitemap.xml'), xml);
  const robots = path.join(dir, 'robots.txt');
  if (!fs.existsSync(robots)) fs.writeFileSync(robots, `User-agent: *\nAllow: /\n\nSitemap: ${new URL('/sitemap.xml', site).href}\n`);
  return urls.length;
}
