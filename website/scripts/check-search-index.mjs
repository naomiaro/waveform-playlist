/**
 * Fails a site build whose search finds nothing. The search plugin writes its
 * index without a word when it holds no page (it leaves out a page with a
 * robots noindex, unless `forceIgnoreNoIndex` is set), so the build passes and
 * the published search box is empty.
 *
 * Part of the website's `build` script. Usage: check-search-index.mjs [build dir]
 */
import fs from 'node:fs';
import path from 'node:path';

const buildDir = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '../build'));
const file = path.join(buildDir, 'search-index.json');

const indexes = JSON.parse(fs.readFileSync(file, 'utf8'));
const count = indexes.reduce((sum, { documents }) => sum + documents.length, 0);
if (count === 0) {
  console.error(`${file} holds no documents: the search of this site would find nothing.`);
  process.exit(1);
}
console.log(`Search index: ${count} documents.`);
