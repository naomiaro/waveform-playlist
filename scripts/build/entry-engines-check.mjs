// Which optional engine each entry of a built package may name (#892): a
// bundler reads every file an entry reaches, and `tsc` with
// `skipLibCheck: false` every declaration file, so an entry that names an
// engine the app did not install fails or warns there. Run on the built
// `dist` (the declaration bundler drops type imports nothing needs, so the
// source graph says more than the package gives), by the React package's build.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The optional engine packages and their peers. */
export const ENGINES = [
  'tone',
  '@waveform-playlist/playout',
  '@waveform-playlist/media-element-playout',
  '@dawcore/wam',
];

/**
 * What `@dawcore/react`'s entries may name. `dynamic`: names it may load with
 * `import()` only (each followed by `.catch(`, so esbuild leaves an
 * uninstalled one to fail at run time); `types`: names its declarations may
 * import. An entry not listed is not checked: `tone`, which is the Tone.js
 * surface, and `recording`, which records on playout's audio context.
 */
export const REACT_RULES = {
  index: { dynamic: [], types: [] },
  'web-audio': { dynamic: [], types: [] },
  'media-element': {
    dynamic: ['@waveform-playlist/media-element-playout'],
    types: ['@waveform-playlist/media-element-playout'],
  },
  'tone-adapter': {
    dynamic: ['@waveform-playlist/playout'],
    types: ['@waveform-playlist/playout'],
  },
  ui: { dynamic: [], types: [] },
  annotations: { dynamic: [], types: [] },
  spectrogram: { dynamic: [], types: [] },
};

const STATIC_RE = /(?:from|import)\s*["']([^"']+)["']/g;
const REQUIRE_RE = /require\(\s*["']([^"']+)["']\s*\)/g;
// `import("x")` (comments allowed before the specifier: bundler directives
// such as `/* webpackIgnore: true */`; the comment pattern matches each text
// one way only, so it runs in linear time), and the form tsup's CommonJS output
// gives it: `Promise.resolve().then(() => _interopRequireWildcard(require("x")))`.
// In a declaration, `import("x").Name` is a type import.
const DYNAMIC_RE =
  /(?:import\(\s*(?:\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/\s*)*["']([^"']+)["']\s*\)|Promise\.resolve\(\)\.then\(\(\) => (?:_interopRequireWildcard\()?require\(\s*["']([^"']+)["']\s*\)\)?\))(\.catch\()?/g;
/** `text` without its lazy `require`s (the CommonJS form of `import()`). */
const withoutLazyRequires = (text) => text.replace(DYNAMIC_RE, '');

/** The files an entry file reaches through relative imports, itself included. */
function reached(start, declarations) {
  const seen = new Set();
  const queue = [start];
  while (queue.length > 0) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const text = readFileSync(file, 'utf8');
    // Static, eager and lazy: a chunk loaded with `import()` is read by a
    // bundler too.
    const specifiers = [
      ...[...text.matchAll(STATIC_RE), ...text.matchAll(REQUIRE_RE)].map((m) => m[1]),
      ...[...text.matchAll(DYNAMIC_RE)].map((m) => m[1] ?? m[2]),
    ];
    for (const specifier of specifiers) {
      if (!specifier.startsWith('.')) continue;
      let next = join(dirname(file), specifier);
      if (declarations && !existsSync(next)) {
        next = next.replace(/\.m?js$/, '') + (start.endsWith('.d.mts') ? '.d.mts' : '.d.ts');
      }
      queue.push(next);
    }
  }
  return [...seen];
}

/** The problems of the entries of `distDir` under `rules`, as sentences. */
export function entryEngineProblems(distDir, rules) {
  const problems = [];
  for (const [entry, rule] of Object.entries(rules)) {
    for (const ext of ['mjs', 'js']) {
      const file = join(distDir, `${entry}.${ext}`);
      if (!existsSync(file)) {
        problems.push(`${entry}.${ext}: not built`);
        continue;
      }
      for (const f of reached(file, false)) {
        const text = readFileSync(f, 'utf8');
        for (const m of text.matchAll(STATIC_RE)) {
          if (ENGINES.includes(m[1])) {
            problems.push(`${entry}.${ext}: imports ${m[1]} statically (in ${f})`);
          }
        }
        const eager = withoutLazyRequires(text);
        for (const m of eager.matchAll(REQUIRE_RE)) {
          if (ENGINES.includes(m[1])) {
            problems.push(`${entry}.${ext}: requires ${m[1]} statically (in ${f})`);
          }
        }
        for (const m of text.matchAll(DYNAMIC_RE)) {
          const name = m[1] ?? m[2];
          if (!ENGINES.includes(name)) continue;
          if (!rule.dynamic.includes(name)) {
            problems.push(`${entry}.${ext}: loads ${name} (in ${f})`);
          } else if (!m[3]) {
            problems.push(`${entry}.${ext}: import("${name}") has no .catch( (in ${f})`);
          }
        }
      }
    }
    for (const ext of ['d.ts', 'd.mts']) {
      const file = join(distDir, `${entry}.${ext}`);
      if (!existsSync(file)) {
        problems.push(`${entry}.${ext}: not built`);
        continue;
      }
      for (const f of reached(file, true)) {
        const text = readFileSync(f, 'utf8');
        const names = [
          ...[...text.matchAll(STATIC_RE)].map((m) => m[1]),
          ...[...text.matchAll(DYNAMIC_RE)].map((m) => m[1] ?? m[2]),
        ];
        for (const name of names) {
          if (ENGINES.includes(name) && !rule.types.includes(name)) {
            problems.push(`${entry}.${ext}: names ${name} (in ${f})`);
          }
        }
      }
    }
  }
  return problems;
}

/**
 * The context objects of the providers exist once across the entries: an
 * entry built with its own copy of `providerContexts.ts` gets contexts no
 * provider fills (`<ExportWavButton />` from `/tone` threw "useTimeline must
 * be used within WebAudioProvider" under `WebAudioProvider`). The module's
 * `BLOCKED` symbol has a description no other file has: one file per format
 * may hold it.
 */
export const CONTEXTS_MARKER = 'waveform-playlist.blocked-context';

/** The problems of `distDir` if `marker` is in more or fewer than one file per format. */
export function sharedModuleProblems(distDir, marker) {
  const problems = [];
  for (const ext of ['.mjs', '.js']) {
    const holders = readdirSync(distDir).filter(
      (name) => name.endsWith(ext) && readFileSync(join(distDir, name), 'utf8').includes(marker)
    );
    if (holders.length !== 1) {
      problems.push(
        `${holders.length} ${ext} files hold "${marker}" (one expected): ${holders.join(', ')}`
      );
    }
  }
  return problems;
}

/**
 * The CommonJS files of `dist` that hold `import.meta`: `require()` cannot
 * parse such a file ("Cannot use 'import.meta' outside a module"). tsup's
 * `cjs` output with `splitting: true` leaves `import.meta` as written unless
 * the config sets `shims: true`.
 */
export function commonJsSyntaxProblems(distDir) {
  return readdirSync(distDir)
    .filter((name) => name.endsWith('.js'))
    .filter((name) => /\bimport\.meta\b/.test(readFileSync(join(distDir, name), 'utf8')))
    .sort()
    .map((name) => `${name} is CommonJS and holds \`import.meta\`: require() cannot parse it`);
}

// `node scripts/build/entry-engines-check.mjs <dist>`: the React package's build.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = resolve(process.argv[2] ?? 'dist');
  const problems = [
    ...entryEngineProblems(dist, REACT_RULES),
    ...sharedModuleProblems(dist, CONTEXTS_MARKER),
    ...commonJsSyntaxProblems(dist),
  ];
  if (problems.length > 0) {
    console.error('The entries of dist are not as built to be (#892):\n  ' + problems.join('\n  '));
    process.exit(1);
  }
  console.log(
    'entry-engines-check: every entry names only its own engine; one copy of the contexts; no `import.meta` in a CommonJS file'
  );
}
