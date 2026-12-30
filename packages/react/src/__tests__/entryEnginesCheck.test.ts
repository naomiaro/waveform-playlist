// #892: the check the build runs over `dist`
// (scripts/build/entry-engines-check.mjs). Each case is a small dist folder.
import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CONTEXTS_MARKER,
  commonJsSyntaxProblems,
  entryEngineProblems,
  sharedModuleProblems,
  type EntryEngineRule,
} from '../../../../scripts/build/entry-engines-check.mjs';

const RULES: Record<string, EntryEngineRule> = {
  index: { dynamic: [], types: [] },
  'tone-adapter': {
    dynamic: ['@waveform-playlist/playout'],
    types: ['@waveform-playlist/playout'],
  },
};

let dir = '';
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = '';
});

/** A dist folder of `files`, with clean defaults for the files not given. */
function dist(files: Record<string, string>): string {
  dir = mkdtempSync(join(tmpdir(), 'entry-engines-'));
  const all: Record<string, string> = {
    'index.mjs': 'import { a } from "./chunk-1.mjs";\nexport { a };\n',
    'index.js': 'var c = require("./chunk-1.js");\nexports.a = c.a;\n',
    'chunk-1.mjs': 'import { x } from "react";\nexport const a = x;\n',
    'chunk-1.js': 'var r = require("react");\nexports.a = r.x;\n',
    'index.d.ts': "import { A } from './shared-1.js';\nexport { A };\n",
    'index.d.mts': "import { A } from './shared-1.mjs';\nexport { A };\n",
    'shared-1.d.ts': "import { R } from 'react';\nexport type A = R;\n",
    'shared-1.d.mts': "import { R } from 'react';\nexport type A = R;\n",
    'tone-adapter.mjs':
      'export const f = () => import("@waveform-playlist/playout").catch((e) => { throw e; });\n',
    'tone-adapter.js':
      'exports.f = () => Promise.resolve().then(() => _interopRequireWildcard(require("@waveform-playlist/playout"))).catch((e) => { throw e; });\n',
    'tone-adapter.d.ts': "import { P } from '@waveform-playlist/playout';\nexport type T = P;\n",
    'tone-adapter.d.mts': "import { P } from '@waveform-playlist/playout';\nexport type T = P;\n",
    ...files,
  };
  for (const [name, text] of Object.entries(all)) writeFileSync(join(dir, name), text);
  return dir;
}

describe('entryEngineProblems', () => {
  it('passes entries that name only their own engine, lazily, with .catch (both formats)', () => {
    expect(entryEngineProblems(dist({}), RULES)).toEqual([]);
  });

  it('finds a static import of an engine in a chunk the entry reaches', () => {
    const problems = entryEngineProblems(
      dist({ 'chunk-1.mjs': 'import "tone";\nexport const a = 1;\n' }),
      RULES
    );
    expect(problems).toEqual([expect.stringContaining('index.mjs: imports tone statically')]);
  });

  it('finds an eager require of an engine', () => {
    const problems = entryEngineProblems(
      dist({ 'chunk-1.js': 'var t = require("@waveform-playlist/playout");\nexports.a = t;\n' }),
      RULES
    );
    expect(problems).toEqual([
      expect.stringContaining('index.js: requires @waveform-playlist/playout statically'),
    ]);
  });

  it('finds a dynamic import of an engine the entry may not load', () => {
    const problems = entryEngineProblems(
      dist({
        'chunk-1.mjs':
          'export const a = () => import("@waveform-playlist/media-element-playout").catch(() => {});\n',
      }),
      RULES
    );
    expect(problems).toEqual([
      expect.stringContaining('index.mjs: loads @waveform-playlist/media-element-playout'),
    ]);
  });

  it('finds an allowed dynamic import without .catch', () => {
    const problems = entryEngineProblems(
      dist({
        'tone-adapter.mjs': 'export const f = () => import("@waveform-playlist/playout");\n',
      }),
      RULES
    );
    expect(problems).toEqual([
      expect.stringContaining(
        'tone-adapter.mjs: import("@waveform-playlist/playout") has no .catch('
      ),
    ]);
  });

  it('finds an engine type in a declaration chunk the entry reaches', () => {
    const problems = entryEngineProblems(
      dist({
        'shared-1.d.ts':
          "import { M } from '@waveform-playlist/media-element-playout';\nexport type A = M;\n",
      }),
      RULES
    );
    expect(problems).toEqual([
      expect.stringContaining('index.d.ts: names @waveform-playlist/media-element-playout'),
    ]);
  });

  it('follows a chunk the entry loads with import() (ESM)', () => {
    const problems = entryEngineProblems(
      dist({
        'index.mjs': 'export const later = () => import("./lazy-1.mjs");\n',
        'lazy-1.mjs': 'import * as Tone from "tone";\nexport { Tone };\n',
      }),
      RULES
    );
    expect(problems).toEqual([expect.stringContaining('index.mjs: imports tone statically')]);
  });

  it('reads an import() with a comment before its specifier', () => {
    const problems = entryEngineProblems(
      dist({
        'index.mjs':
          'export const f = () => import(/* webpackIgnore: true */ "@waveform-playlist/playout");\n',
      }),
      RULES
    );
    expect(problems).toEqual([
      expect.stringContaining('index.mjs: loads @waveform-playlist/playout'),
    ]);
  });

  it('reads comment-like text after import( in linear time', () => {
    // An ambiguous comment pattern backtracks exponentially here: seconds at
    // 28 repetitions, doubling with each one.
    const text = 'export const f = () => import(/*' + '*//*'.repeat(28) + ';\n';
    const started = Date.now();
    entryEngineProblems(dist({ 'index.mjs': text }), RULES);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('finds an engine named by an inline type import in a declaration', () => {
    const problems = entryEngineProblems(
      dist({
        'shared-1.d.ts':
          'export type A = import("@waveform-playlist/media-element-playout").MediaElementPlayout;\n',
      }),
      RULES
    );
    expect(problems).toEqual([
      expect.stringContaining('index.d.ts: names @waveform-playlist/media-element-playout'),
    ]);
  });

  it('says so when an entry was not built', () => {
    const d = dist({});
    rmSync(join(d, 'index.d.mts'));
    expect(entryEngineProblems(d, RULES)).toEqual(['index.d.mts: not built']);
  });
});

describe('sharedModuleProblems', () => {
  const marker = `Symbol("${CONTEXTS_MARKER}")`;

  it('passes one copy per format', () => {
    const d = dist({ 'chunk-1.mjs': marker, 'chunk-1.js': marker });
    expect(sharedModuleProblems(d, CONTEXTS_MARKER)).toEqual([]);
  });

  it('finds a copy in each entry (entries built without shared chunks)', () => {
    const d = dist({
      'index.mjs': marker,
      'tone-adapter.mjs': marker,
      'chunk-1.js': marker,
    });
    expect(sharedModuleProblems(d, CONTEXTS_MARKER)).toEqual([
      expect.stringContaining('2 .mjs files hold'),
    ]);
  });

  it('finds no copy', () => {
    const d = dist({ 'chunk-1.mjs': marker });
    expect(sharedModuleProblems(d, CONTEXTS_MARKER)).toEqual([
      expect.stringContaining('0 .js files hold'),
    ]);
  });
});

describe('commonJsSyntaxProblems', () => {
  it('passes a dist whose ESM files alone hold import.meta', () => {
    const d = dist({ 'chunk-1.mjs': 'export const a = new URL("./w.js", import.meta.url);\n' });
    expect(commonJsSyntaxProblems(d)).toEqual([]);
  });

  it('finds import.meta in a CommonJS file', () => {
    const d = dist({ 'chunk-1.js': 'exports.a = new URL("./w.js", import.meta.url);\n' });
    expect(commonJsSyntaxProblems(d)).toEqual([
      'chunk-1.js is CommonJS and holds `import.meta`: require() cannot parse it',
    ]);
  });
});
