/**
 * Every tag dawcore defines, read from its source, for tests that check each
 * element (`theme-inline-styles.test.ts`, `theme-defaults.test.ts`): a new
 * element is covered without editing them.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const srcDir = join(__dirname, '..', '..');

/** The text of every source file of the package (tests left out). */
function sourceTexts(dir: string = srcDir): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : sourceTexts(path);
    return path.endsWith('.ts') ? [readFileSync(path, 'utf8')] : [];
  });
}

/**
 * Every tag the package defines, from its `@customElement(…)` and
 * `customElements.define(…)` calls (any quote; any whitespace before and
 * after the parenthesis), and the number of those calls, counted with a
 * looser pattern that does not read the tag. A call whose tag the first
 * pattern cannot read (a name held in a variable) makes the two differ: a
 * test asserts `tags.length === calls`.
 */
export function definedTags(): { tags: string[]; calls: number } {
  const texts = sourceTexts();
  const tags = texts.flatMap((text) =>
    [
      ...text.matchAll(/(?:@customElement|customElements\.define)\s*\(\s*['"`]([a-z0-9-]+)['"`]/g),
    ].map((m) => m[1])
  );
  const calls = texts.reduce(
    (n, text) => n + [...text.matchAll(/@customElement\s*\(|customElements\.define\s*\(/g)].length,
    0
  );
  return { tags, calls };
}
