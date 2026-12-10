// Checks for the docs links of a package's runtime messages (docs-base.mjs),
// shared by the docsUrl tests of browser and spectrogram. Test support only:
// no build reads this file.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const docsDir = join(resolve(dirname(fileURLToPath(import.meta.url)), '../..'), 'website/docs');

/**
 * The ids Docusaurus gives the headings of a Markdown page, as github-slugger
 * makes them: lower case, backticks and other punctuation dropped (the text of
 * a code span stays), each space a `-` (`### A View Built From ui-components`
 * is `a-view-built-from-ui-components`), nothing trimmed, and `-1`, `-2` …
 * after an id the page already has. Lines in fenced code are not headings.
 *
 * Not handled, and on no page under website/docs (compared with github-slugger
 * over every heading): a link or emphasis in a heading (`## See [x](y)` is
 * `see-x`, here `see-xy`), so a right anchor to one fails the check and a
 * wrong one can pass; and indentation, so a fence indented 4 spaces or more
 * at the top level (indented code in CommonMark) opens a block here, and a
 * fence in a list or blockquote ends only at its closing line.
 */
export function headingIds(page) {
  const seen = new Map();
  const ids = [];
  // The opening fence of the code block the line is in, or null. As in
  // CommonMark, a block closes on a line of the same character, at least as
  // long, with nothing after it: ```js inside a ``` block is code.
  let fence = null;
  for (const line of readFileSync(page, 'utf8').split('\n')) {
    if (fence === null) {
      fence = /^\s*(`{3,}|~{3,})/.exec(line)?.[1] ?? null;
      if (fence !== null) continue;
    } else {
      const close = /^\s*(`{3,}|~{3,})\s*$/.exec(line)?.[1];
      if (close && close[0] === fence[0] && close.length >= fence.length) fence = null;
      continue;
    }
    const heading = /^#{1,6} (.+?)\s*#*\s*$/.exec(line);
    if (!heading) continue;
    const base = heading[1]
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}\p{Pc} -]/gu, '')
      .replace(/ /g, '-');
    let id = base;
    while (seen.has(id)) {
      const count = seen.get(base) + 1;
      seen.set(base, count);
      id = `${base}-${count}`;
    }
    seen.set(id, 0);
    ids.push(id);
  }
  return ids;
}

/** The page of a docs path: `<path>.md`, `<path>.mdx` or `<path>/index.md`. */
function pageFile(path) {
  const candidates = [`${path}.md`, `${path}.mdx`, `${path}/index.md`, `${path}/index.mdx`];
  return candidates.map((file) => join(docsDir, file)).find((file) => existsSync(file));
}

/**
 * The docs links of the source under `srcDir` (tests left out): `paths`, the
 * path of each `docsUrl('…')` call, and `problems`, one line for each docs URL
 * written out instead (outside docsUrl.ts), each call whose argument is not one
 * quoted path, each path with no page under website/docs and each `#anchor`
 * with no heading on its page.
 */
export function docsLinks(srcDir) {
  const files = readdirSync(srcDir, { recursive: true }).filter(
    (file) => /\.tsx?$/.test(file) && !file.includes('__tests__')
  );
  const paths = [];
  const problems = [];
  for (const file of files) {
    const text = readFileSync(join(srcDir, file), 'utf8');
    if (file.endsWith('docsUrl.ts')) continue;
    if (/naomiaro\.github\.io/.test(text)) problems.push(`${file}: a docs URL written out`);
    const calls = (text.match(/\bdocsUrl\(/g) ?? []).length;
    const literal = [...text.matchAll(/\bdocsUrl\('([^'`$]+)'\)/g)].map((match) => match[1]);
    if (literal.length !== calls) problems.push(`${file}: a docsUrl call without one quoted path`);
    for (const path of literal) {
      paths.push(path);
      const [page, anchor] = path.split('#');
      const md = pageFile(page);
      if (!md) problems.push(`${file}: no page for website/docs/${page}`);
      else if (anchor !== undefined && !headingIds(md).includes(anchor)) {
        problems.push(`${file}: no heading #${anchor} on ${md.slice(docsDir.length + 1)}`);
      }
    }
  }
  return { paths, problems };
}

/** `docsUrl` of `file` as source compiled without the define runs it. */
export function docsUrlWithoutDefine(file) {
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  // Vitest also sets each define as a global: a parameter of the same name,
  // left undefined, hides it as a page without the define would.
  new Function('exports', '__DOCS_BASE__', outputText)(exports, undefined);
  if (typeof exports.docsUrl !== 'function') throw new Error(`${file} exports no docsUrl`);
  return exports.docsUrl;
}
