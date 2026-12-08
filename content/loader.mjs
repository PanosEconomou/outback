// A content-collection loader for a folder of notes, kept the way you write them:
// every .md under `base` is a note, its folder is its chapter. No frontmatter needed.
//
//   import { notes } from 'outback/loader';
//   export const collections = { notes: defineCollection({ loader: notes({ base: '..' }) }) };
import { glob } from 'astro/loaders';

export function notes({ base = '..', ignore = ['site', 'host'] } = {}) {
  const pattern = [
    '**/*.md',
    '!**/README.md', '!*.md',                  // top-level files (README, plans) are not notes
    '!**/node_modules/**',
    ...ignore.map((d) => `!${d}/**`),
  ];
  return glob({
    pattern,
    base,
    // keep the path as the id, so URLs match the old site: Defects/Gauging -> /Defects+Gauging
    generateId: ({ entry }) => entry.replace(/\.md$/i, ''),
  });
}
