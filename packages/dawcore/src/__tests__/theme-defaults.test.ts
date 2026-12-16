/**
 * One table of theme defaults (#493): every element's `var()` fallback comes
 * from `THEME_DEFAULTS`, so two elements can never disagree again (the track
 * controls fell back to `#c49a6c` where the editor declared `#e0d4c8`). No
 * element declares a theme property on itself (#1239), so a value set on any
 * ancestor of an element reaches it.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it, expect, beforeAll } from 'vitest';
import { THEME_DEFAULTS } from '../styles/theme';
import { definedTags } from './helpers/defined-tags';

const srcDir = join(__dirname, '..');
const NAMES = Object.keys(THEME_DEFAULTS);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : sourceFiles(path);
    return path.endsWith('.ts') ? [path] : [];
  });
}

/** The text without its whole comment lines (a trimmed line that starts with `//`, `/*` or `*`). */
function withoutCommentLines(text: string): string {
  return text
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join('\n');
}

/** Each `var(--daw-…, fallback)` in a text, the fallback cut at its closing parenthesis. */
function fallbacks(text: string): { name: string; fallback: string }[] {
  const found: { name: string; fallback: string }[] = [];
  const start = /var\((--daw-[a-z0-9-]+),\s*/g;
  for (let m = start.exec(text); m; m = start.exec(text)) {
    let depth = 1;
    let i = start.lastIndex;
    for (; i < text.length && depth > 0; i++) {
      if (text[i] === '(') depth++;
      else if (text[i] === ')') depth--;
    }
    found.push({ name: m[1], fallback: text.slice(start.lastIndex, i - 1).trim() });
  }
  return found;
}

describe('theme defaults', () => {
  it('no source file writes a fallback of a table property by hand', () => {
    const written: string[] = [];
    for (const file of sourceFiles(srcDir)) {
      if (file.endsWith(join('styles', 'theme.ts'))) continue;
      const text = readFileSync(file, 'utf8');
      for (const { name } of fallbacks(text)) {
        if (NAMES.includes(name)) written.push(`${relative(srcDir, file)}: ${name}`);
      }
      // A canvas reads the property in script: its fallback comes from the table too.
      for (const m of text.matchAll(
        /getPropertyValue\('(--daw-[a-z0-9-]+)'\)\.trim\(\)\s*\|\|\s*'/g
      )) {
        if (NAMES.includes(m[1])) written.push(`${relative(srcDir, file)}: ${m[1]} (script)`);
      }
    }
    expect(written).toEqual([]);
  });

  it('no source file names a theme property where it sets one', () => {
    // A text scan that sees literal names only: a `setProperty('--daw-…'`
    // call, and a name followed by a colon (a `styleMap` key, a `style=` or
    // `cssText` declaration), outside whole comment lines and not a
    // ternary's colon before another quoted name. The complete check is
    // theme-inline-styles.test.ts, which runs every element and reads its
    // inline style. Either on the editor would stop an ancestor's value as a
    // `:host` declaration did (#1239). The table in theme.ts is the one
    // place a name is followed by a colon.
    const set: string[] = [];
    for (const file of sourceFiles(srcDir)) {
      if (file.endsWith(join('styles', 'theme.ts'))) continue;
      const text = withoutCommentLines(readFileSync(file, 'utf8'));
      for (const m of text.matchAll(/setProperty\(\s*['"`](--daw-[a-z0-9-]+)/g)) {
        set.push(`${relative(srcDir, file)}: ${m[1]} (setProperty)`);
      }
      for (const m of text.matchAll(/(--daw-[a-z0-9-]+)['"`]?\s*:(?!\s*['"`]--daw-)/g)) {
        set.push(`${relative(srcDir, file)}: ${m[1]}`);
      }
    }
    expect(set).toEqual([]);
  });

  describe('in the elements’ stylesheets', () => {
    const sheets: { tag: string; css: string }[] = [];
    const defined = definedTags();
    const undefinedTags: string[] = [];
    beforeAll(async () => {
      await import('../index');
      for (const tag of defined.tags) {
        const ctor = customElements.get(tag) as unknown as
          | { elementStyles?: { cssText: string }[] }
          | undefined;
        if (!ctor) undefinedTags.push(tag);
        const css = (ctor?.elementStyles ?? []).map((s) => s.cssText).join('\n');
        sheets.push({ tag, css });
      }
    });

    it('reads the stylesheet of every element the package defines', () => {
      // A definition the tag pattern cannot read leaves the counts unequal,
      // and a tag with no class registered would be read as an empty sheet.
      expect(defined.tags.length).toBe(defined.calls);
      expect(defined.tags.length).toBeGreaterThanOrEqual(30);
      expect(undefinedTags).toEqual([]);
    });

    it('every fallback of a table property is the table’s default', () => {
      const wrong: string[] = [];
      let read = 0;
      for (const { tag, css } of sheets) {
        for (const { name, fallback } of fallbacks(css)) {
          if (!NAMES.includes(name)) continue;
          read++;
          const expected = THEME_DEFAULTS[name as keyof typeof THEME_DEFAULTS];
          if (fallback !== expected) wrong.push(`${tag}: ${name} falls back to ${fallback}`);
        }
      }
      expect(wrong).toEqual([]);
      // The control elements are among the readers (a scan that read nothing passes for nothing).
      expect(read).toBeGreaterThan(20);
    });

    it('no element declares a theme property on itself, so an ancestor’s value reaches it', () => {
      // A declaration on an element (its `:host`, or any rule of its sheet)
      // wins over the value it would inherit: a page's `:root`, wrapper or
      // `<body>` value would stop there (#1239). Reads are `var(--daw-…, …)`,
      // never `--daw-…:`.
      const declared: string[] = [];
      for (const { tag, css } of sheets) {
        for (const m of css.matchAll(/(--daw-[a-z0-9-]+)\s*:/g)) declared.push(`${tag}: ${m[1]}`);
      }
      expect(declared).toEqual([]);
    });

    it('every table property is read with its fallback by some element', () => {
      const read = new Set<string>();
      for (const { css } of sheets) for (const { name } of fallbacks(css)) read.add(name);
      expect(NAMES.filter((name) => !read.has(name))).toEqual([]);
    });

    it('the track controls read the new properties', () => {
      const css = (tag: string) => sheets.find((s) => s.tag === tag)?.css ?? '';
      expect(css('daw-volume-slider')).toContain('var(--daw-controls-text-muted,');
      expect(css('daw-volume-slider')).toContain('var(--daw-controls-slider-track,');
      expect(css('daw-volume-slider')).toContain('var(--daw-controls-slider-thumb,');
      expect(css('daw-mute-button')).toContain('var(--daw-controls-mute-color,');
      expect(css('daw-solo-button')).toContain('var(--daw-controls-solo-color,');
      expect(css('daw-mute-button')).toContain('var(--daw-controls-pressed-text,');
      expect(css('daw-remove-track-button')).toContain('var(--daw-controls-remove-color,');
      expect(css('daw-track-controls')).toContain('var(--daw-track-border,');
      expect(css('daw-editor')).toContain('var(--daw-track-border,');
    });

    it('no slider word or readout is dimmed with an opacity', () => {
      // Every rule of each slider's sheet: only the unavailable state may
      // dim with an opacity (the word, the readout and the cell they share
      // take the solid muted colour).
      for (const tag of ['daw-volume-slider', 'daw-pan-slider']) {
        const sheet = (sheets.find((s) => s.tag === tag)?.css ?? '').replace(
          /\/\*[\s\S]*?\*\//g,
          ''
        );
        const rules = [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
        expect(rules.length, tag).toBeGreaterThan(5);
        const dimmed = rules
          .filter(([, , body]) => /(^|[;\s])opacity\s*:/.test(body))
          .map(([, selector]) => selector.trim());
        expect(dimmed.length, tag).toBeGreaterThan(0);
        for (const selector of dimmed) {
          expect(selector, tag).toContain("[aria-disabled='true']");
        }
      }
    });
  });
});
