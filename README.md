# outback

Shared building blocks for the Notebook and the blog: the things you'd want to change everywhere at once.

- **Markdown pipeline:** `$…$` and `$$…$$` typeset with MathJax 4 at build time (as SVG, no math engine or fonts shipped to readers), links between notes rewritten to site URLs, relative images served from `/_notes/…`, Typora's `[toc]` dropped.
- **Note loading:** every `.md` in a folder tree is a note and its folder is its chapter. No frontmatter.
- **The book:** numbered contents with "also here" cross-listings from links, and an index of terms taken from `**<u>Definition:</u>**` blocks and named theorems.
- **Components:** `Layout` (head, palette, header bar), `Book` (contents + index, inline or as an overlay), `Keys` (keyboard model + help), `LiquidCursor`.

## Use in a site

```js
// astro.config.mjs
import outback from 'outback';
export default defineConfig({
  integrations: [outback({ content: '..', ignore: ['site'], math: { macros: { R: '\\mathbb{R}' } } })],
});
```

```js
// src/content.config.mjs
import { notes } from 'outback/loader';
export const collections = { notes: defineCollection({ loader: notes({ base: '..' }) }) };
```

```astro
---
import Layout from 'outback/components/Layout.astro';
import Book from 'outback/components/Book.astro';
import { buildBook } from 'outback/content';
const book = buildBook(await getCollection('notes'));
---
<Layout title="Notebook" siteName="Notebook"><Book book={book} /></Layout>
```

Install it from GitHub in the site's `package.json`:

- `"outback": "github:PanosEconomou/outback#main"` follows the latest commit, so a change here reaches every site at its next build.
- `"outback": "github:PanosEconomou/outback#v0.2.0"` pins a tag, so the blog can't break the Notebook (`git tag v0.2.0 && git push --tags`).

## Layout

```
index.mjs                 the Astro integration
markdown/remark-notes.mjs note links, images, [toc]
markdown/rehype-mathjax.mjs  MathJax 4 → SVG at build time (+ texToSvg for single formulas)
content/loader.mjs        content-collection loader for a folder of notes
content/book.mjs          chapters, numbering, also-here, index terms
components/*.astro        Layout, Book, Keys, LiquidCursor
client/keys.js            keyboard model and fuzzy search
client/cursor.js          the liquid cursor (soft body, 48 springs)
styles/base.css           shapes, spacing, type; colours come from the site
```

## Keyboard

`/` search · `c` `i` contents / index (opens at the note you're on) · `?` help · `Esc` step back.
Reading: `j` `k` scroll, `J` `K` sections, `g` `G` top / bottom.
Contents and index: `j` `k` entries, `h` `l` columns, `J` `K` chapters / letters, `g` `G`, `Enter`.

## Known gaps

- `\xymatrix` diagrams don't render (MathJax has no xy-pic; they didn't render on the old site either).
- Fonts are still Playfair Display + Space Grotesk; the math font is MathJax's New Computer Modern. Pairing them is the next design question.
