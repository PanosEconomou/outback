// Render $…$ and $$…$$ with MathJax 4 at build time, as self-contained SVG.
// Readers download no math engine and no math fonts; the page arrives typeset.
import { visit } from 'unist-util-visit';
import { toText } from 'hast-util-to-text';
import { fromHtml } from 'hast-util-from-html';
import { mathjax } from '@mathjax/src/mjs/mathjax.js';
import '@mathjax/src/mjs/util/asyncLoad/esm.js';
import { TeX } from '@mathjax/src/mjs/input/tex.js';
import { SVG } from '@mathjax/src/mjs/output/svg.js';
import { liteAdaptor } from '@mathjax/src/mjs/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from '@mathjax/src/mjs/handlers/html.js';
import '@mathjax/src/mjs/input/tex/base/BaseConfiguration.js';
import '@mathjax/src/mjs/input/tex/ams/AmsConfiguration.js';
import '@mathjax/src/mjs/input/tex/newcommand/NewcommandConfiguration.js';
import '@mathjax/src/mjs/input/tex/configmacros/ConfigMacrosConfiguration.js';
import '@mathjax/src/mjs/input/tex/noerrors/NoErrorsConfiguration.js';
import '@mathjax/src/mjs/input/tex/noundefined/NoUndefinedConfiguration.js';
import '@mathjax/src/mjs/input/tex/boldsymbol/BoldsymbolConfiguration.js';
import '@mathjax/src/mjs/input/tex/mathtools/MathtoolsConfiguration.js';
import '@mathjax/src/mjs/input/tex/physics/PhysicsConfiguration.js';
import '@mathjax/src/mjs/input/tex/cancel/CancelConfiguration.js';
import '@mathjax/src/mjs/input/tex/color/ColorConfiguration.js';
import '@mathjax/src/mjs/input/tex/amscd/AmsCdConfiguration.js';
import '@mathjax/src/mjs/input/tex/textmacros/TextMacrosConfiguration.js';
import '@mathjax/src/mjs/input/tex/mathtools/MathtoolsConfiguration.js';
import { MathJaxNewcmFont } from '@mathjax/mathjax-newcm-font/mjs/svg.js';
import { MathJaxStix2Font } from '@mathjax/mathjax-stix2-font/mjs/svg.js';
const FONTS = { newcm: MathJaxNewcmFont, stix2: MathJaxStix2Font };

// xy-pic (\xymatrix, \begin{xy}) through XyJax v4 (npm: xypic). It is written as a MathJax
// component and finds MathJax's classes on the global MathJax._, so fill that from the same
// modules this file uses, then load it; it registers the 'xypic' TeX package and SVG wrappers.
import '@mathjax/src/components/mjs/core/lib/core.js';
import '@mathjax/src/components/mjs/input/tex-base/lib/tex-base.js';
import '@mathjax/src/components/mjs/output/svg/lib/svg.js';
globalThis.MathJax._.components.loader ??= {};
await import('xypic/build/xypic.js');

const DEFAULT_PACKAGES = ['base', 'ams', 'amscd', 'newcommand', 'configmacros', 'noerrors', 'noundefined', 'boldsymbol', 'mathtools', 'physics', 'cancel', 'color', 'textmacros', 'xypic'];

// Two engines: 'global' shares glyph shapes across a page (one <defs> per note, much smaller
// pages); 'local' makes each formula self-contained (used for math inside index terms).
const engines = {};
let adaptor = null;
function setup({ packages = DEFAULT_PACKAGES, macros = {}, font = 'stix2' } = {}, cache = 'global') {
  const fontData = FONTS[font] || MathJaxStix2Font;
  if (engines[cache]) return engines[cache];
  if (!adaptor) { adaptor = liteAdaptor(); RegisterHTMLHandler(adaptor); }
  const tex = new TeX({ packages, macros, tags: 'ams' });
  const svg = new SVG({ fontCache: cache, fontData });
  const doc = mathjax.document('', { InputJax: tex, OutputJax: svg });
  return (engines[cache] = { adaptor, tex, svg, doc });
}

// MathJax keeps equation numbers and \newcommand definitions per document,
// so notes are typeset one at a time and numbering restarts for each note.
let queue = Promise.resolve();

// MathJax tags every node with bookkeeping attributes (data-mml-node, data-c, data-latex);
// the page doesn't need them, and they are about a third of the markup.
const DROP = new Set(['dataMmlNode', 'dataC', 'dataLatex', 'dataLatexItem', 'dataSemanticType']);
function slim(node) {
  const p = node.properties;
  if (p) {
    for (const k of Object.keys(p)) if (DROP.has(k)) delete p[k];
    // XyJax draws in plain black; use the text colour so diagrams follow dark mode
    if (p.stroke === 'black') p.stroke = 'currentColor';
    if (p.fill === 'black') p.fill = 'currentColor';
  }
  if (node.children) for (const c of node.children) slim(c);
}

const has = (node, cls) => (node.properties?.className || []).includes(cls);

export default function rehypeMathjax(options = {}) {
  return (tree) => {
    const jobs = [];
    visit(tree, 'element', (node, index, parent) => {
      if (node.tagName !== 'code' || !parent) return;
      const display = has(node, 'math-display'), inline = has(node, 'math-inline');
      if (!display && !inline) return;
      // display math arrives as <pre><code class="math-display">; replace the <pre>
      const target = display && parent.tagName === 'pre' ? parent : node;
      jobs.push({ tex: toText(node, { whitespace: 'pre' }), display, target });
    });
    if (!jobs.length) return;
    const run = async () => {
      const { adaptor, tex, svg, doc } = setup(options, 'global');
      tex.reset(0);
      svg.fontCache.clearCache();
      for (const j of jobs) {
        let html;
        try {
          const out = await mathjax.handleRetriesFor(() => doc.convert(j.tex, { display: j.display }));
          html = adaptor.outerHTML(out);
        } catch (e) {
          html = `<code class="math-error" title="${String(e.message).replace(/"/g, '&quot;')}">${j.tex.replace(/</g, '&lt;')}</code>`;
        }
        const frag = fromHtml(html, { fragment: true, space: 'html' });
        const el = frag.children[0];
        slim(el);
        el.properties = { ...el.properties, dataTex: j.tex };   // the source, once, for copying later
        if (j.display) el.properties = { ...el.properties, className: ['math-block'] };
        // swap the node in place (keeps the parent's reference intact)
        for (const k of Object.keys(j.target)) delete j.target[k];
        Object.assign(j.target, el);
      }
      // the shared glyph shapes for this note, once, at the end of the page
      const wrap = `<svg class="mjx-defs" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" style="position:absolute;width:0;height:0;overflow:hidden">${adaptor.outerHTML(svg.fontCache.getCache())}</svg>`;
      tree.children.push(fromHtml(wrap, { fragment: true, space: 'html' }).children[0]);
    };
    const p = queue.then(run);
    queue = p.catch(() => {});
    return p;
  };
}

/** Typeset one formula to an SVG string (used for math inside index terms). */
export async function texToSvg(texSource, { display = false, ...options } = {}) {
  const job = async () => {
    const { adaptor, doc } = setup(options, 'local');
    try {
      const out = await mathjax.handleRetriesFor(() => doc.convert(texSource, { display }));
      return adaptor.outerHTML(out);
    } catch { return texSource.replace(/</g, '&lt;'); }
  };
  const p = queue.then(job);
  queue = p.catch(() => {});
  return p;
}
