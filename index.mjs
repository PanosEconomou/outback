// outback: an Astro integration that sets up everything the sites share.
//
//   import outback from 'outback';
//   export default defineConfig({ integrations: [outback({ content: '..' })] });
//
// It configures the Markdown pipeline (math, note links, images) and copies
// note assets into the site's public folder so they are served as-is.

import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { unified } from '@astrojs/markdown-remark';
import remarkMath from 'remark-math';
import remarkNotes from './markdown/remark-notes.mjs';
import rehypeMathjax from './markdown/rehype-mathjax.mjs';
import rehypeToc from './markdown/rehype-toc.mjs';
import rehypeFigures from './markdown/rehype-figures.mjs';
import remarkStatements from './markdown/remark-statements.mjs';
import { checkLinks } from './build/check-links.mjs';
import { writeSitemap } from './build/sitemap.mjs';

const ASSET = /\.(png|jpe?g|gif|svg|webp|avif|pdf|mp4|webm)$/i;
const SKIP = new Set(['node_modules', '.git', 'dist', '.astro', 'host', 'public']);

/**
 * @param {object} [opts]
 * @param {string} [opts.content='..']   Folder holding the notes, relative to the site root.
 * @param {string[]} [opts.ignore]       Top-level folders inside `content` that are not notes (the site itself, say).
 * @param {string} [opts.assets='_notes'] Public path the note images are copied to.
 * @param {object} [opts.math]           MathJax options: { packages, macros, font: 'stix2' | 'newcm' }.
 */
export default function outback(opts = {}) {
  let siteUrl = null;
  const o = { content: '..', ignore: ['site'], assets: '_notes', math: {}, ...opts };
  return {
    name: 'outback',
    hooks: {
      'astro:config:setup': ({ config, updateConfig, logger }) => {
        siteUrl = config.site || null;
        const root = fileURLToPath(config.root);
        const contentRoot = path.resolve(root, o.content);
        const publicDir = fileURLToPath(config.publicDir);
        const skip = new Set([...SKIP, ...o.ignore]);

        // Astro keeps rendered Markdown between builds (cacheDir/data-store.json, which Netlify keeps
        // with node_modules) and re-renders a post only when the post changes, not when outback's
        // Markdown plugins do. So: when the plugins (or these options) change, drop that cache.
        try {
          const here = path.dirname(fileURLToPath(import.meta.url));
          const h = crypto.createHash('sha256');
          for (const f of ['index.mjs', ...fs.readdirSync(path.join(here, 'markdown')).sort().map((f) => path.join('markdown', f))]) h.update(fs.readFileSync(path.join(here, f)));
          h.update(JSON.stringify(o));
          const sum = h.digest('hex'), cache = fileURLToPath(config.cacheDir), mark = path.join(cache, 'outback-markdown.sum');
          const was = fs.existsSync(mark) ? fs.readFileSync(mark, 'utf8') : '';
          if (was !== sum) {
            fs.rmSync(path.join(cache, 'data-store.json'), { force: true });
            fs.mkdirSync(cache, { recursive: true }); fs.writeFileSync(mark, sum);
            if (was) logger.info('Markdown plugins changed: rendering every page afresh');
          }
        } catch (e) { logger.warn(`could not check the Markdown cache: ${e.message}`); }

        // copy images and other note assets next to the built site
        const dest = path.join(publicDir, o.assets);
        fs.rmSync(dest, { recursive: true, force: true });
        let n = 0;
        const walk = (dir) => {
          for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            if (e.name.startsWith('.') || (dir === contentRoot && skip.has(e.name)) || e.name === 'node_modules') continue;
            const p = path.join(dir, e.name);
            if (e.isDirectory()) walk(p);
            else if (ASSET.test(e.name)) {
              const to = path.join(dest, path.relative(contentRoot, p));
              fs.mkdirSync(path.dirname(to), { recursive: true });
              fs.copyFileSync(p, to); n++;
            }
          }
        };
        walk(contentRoot);
        logger.info(`copied ${n} note assets to /${o.assets}`);

        updateConfig({
          markdown: {
            processor: unified({
              smartypants: o.smartypants ?? false,   // curly quotes and dashes in prose: the blog turns them on
              remarkPlugins: [remarkMath, [remarkNotes, { contentRoot, assets: '/' + o.assets }], remarkStatements],
              rehypePlugins: [[rehypeMathjax, o.math], rehypeToc, rehypeFigures],
            }),
          },
          vite: { server: { fs: { allow: [contentRoot, root] } } },
        });
      },
      'astro:build:done': ({ dir, logger }) => {
        const out = fileURLToPath(dir);
        if (siteUrl) {
          const n = writeSitemap(out, siteUrl);
          logger.info(`sitemap: ${n} pages`);
        }
        const broken = checkLinks(out);
        if (!broken.length) { logger.info('links: all internal links resolve'); return; }
        logger.warn(`links: ${broken.length} internal link(s) lead nowhere`);
        for (const [from, href, why] of broken) logger.warn(`  ${decodeURIComponent(from)} → ${href}  (${why})`);
      },
    },
  };
}
