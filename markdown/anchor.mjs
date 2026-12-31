// The anchor of an index term on its note's page, shared by the index (content/book.mjs, which reads
// the raw Markdown) and the page (markdown/remark-statements.mjs, which puts it on the defined word),
// so the two always agree. "Fusion category" → term-fusion-category.
export const anchorOf = (s) => 'term-' + String(s).normalize('NFKD').toLowerCase()
  .replace(/<[^>]*>|\\[a-z]+|[$*_{}^]/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
