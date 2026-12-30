/**
 * The areas of the e2e suite: the one table `playwright.config.ts` and
 * `global-setup.ts` both read.
 *
 * An area is a tag on a test (`{ tag: '@midi' }`) and is named after the
 * GitHub area label of the same name. `E2E_AREA=midi pnpm test` runs the
 * tests that carry the tag, starts only the dev servers the area lists and
 * warms only its routes; `E2E_AREA=midi,effects` is the union; without
 * `E2E_AREA` the whole suite runs.
 *
 * Every test carries exactly one SURFACE tag, which says which dev server it
 * loads its page from, and any number of feature tags.
 * `scripts/e2e/check-areas.mjs` (`pnpm test:areas`, part of CI) checks the
 * tags of the suite and the pages its specs open against this table; its
 * header lists what it fails on. A new example page goes into `react`'s
 * routes, and into each feature whose tests open it.
 *
 * Erasable TypeScript only (no `enum`): the scripts in `scripts/e2e/` import
 * this file through Node's type stripping.
 */

export type ServerName = 'website' | 'dawcore-native';

export interface Area {
  /** The dev servers the area's tests load pages from. */
  readonly servers: readonly ServerName[];
  /** The Docusaurus routes its tests open, compiled once before the run. */
  readonly routes: readonly string[];
}

export interface Selection {
  /** Matches the titles (tags included) of the selected tests; `undefined` selects all. */
  readonly grep: RegExp | undefined;
  readonly servers: readonly ServerName[];
  readonly routes: readonly string[];
}

/** Fixed order: the order the servers are started in. */
export const SERVERS: readonly ServerName[] = ['website', 'dawcore-native'];

/** One of these on every test: `@react` or `@webcomponents`. */
export const SURFACES = ['react', 'webcomponents'] as const;

/** The server a surface's tests load their pages from. */
export const SURFACE_SERVER: Readonly<Record<(typeof SURFACES)[number], ServerName>> = {
  react: 'website',
  webcomponents: 'dawcore-native',
};

/** Every page of the Docusaurus examples (`website/src/pages/examples`, the index left out). */
const REACT_ROUTES: readonly string[] = [
  '/examples/annotations',
  '/examples/beats-and-bars',
  '/examples/custom-drag-setup',
  '/examples/effects',
  '/examples/fades',
  '/examples/flexible-api',
  '/examples/media-element',
  '/examples/media-element-annotations',
  '/examples/midi',
  '/examples/midi-split',
  '/examples/minimal',
  '/examples/mir-spectrogram',
  '/examples/mobile-annotations',
  '/examples/mobile-multi-clip',
  '/examples/multi-clip',
  '/examples/multiple-views',
  '/examples/newtracks',
  '/examples/recording',
  '/examples/stem-tracks',
  '/examples/stereo',
  '/examples/styling',
  '/examples/tone-transport',
  '/examples/wam-effects',
  '/examples/waveform-data',
  '/examples/wc-basic',
  '/examples/wc-multiclip',
  '/examples/wc-player',
];

export const AREAS: Readonly<Record<string, Area>> = {
  // Surfaces
  react: { servers: ['website'], routes: REACT_ROUTES },
  webcomponents: { servers: ['dawcore-native'], routes: [] },

  // Features
  // e2e/axe.spec.ts opens every example page (it reads AREAS.react.routes).
  accessibility: { servers: ['website', 'dawcore-native'], routes: REACT_ROUTES },
  annotations: {
    servers: ['website', 'dawcore-native'],
    routes: [
      '/examples/annotations',
      '/examples/media-element-annotations',
      '/examples/mobile-annotations',
    ],
  },
  effects: {
    servers: ['website', 'dawcore-native'],
    routes: ['/examples/effects', '/examples/wam-effects'],
  },
  export: {
    servers: ['website', 'dawcore-native'],
    routes: ['/examples/effects', '/examples/tone-transport', '/examples/wam-effects'],
  },
  'media-element': {
    servers: ['website'],
    routes: ['/examples/fades', '/examples/media-element', '/examples/media-element-annotations'],
  },
  midi: {
    servers: ['website', 'dawcore-native'],
    routes: ['/examples/midi', '/examples/midi-split'],
  },
  peaks: { servers: ['website'], routes: ['/examples/waveform-data'] },
  recording: { servers: ['website', 'dawcore-native'], routes: ['/examples/recording'] },
  spectrogram: {
    servers: ['website', 'dawcore-native'],
    routes: ['/examples/mir-spectrogram', '/examples/multiple-views'],
  },
};

function parseNames(env: string | undefined): readonly string[] {
  const names = (env ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '');
  for (const name of names) {
    if (!Object.hasOwn(AREAS, name)) {
      const valid = Object.keys(AREAS).sort().join(', ');
      throw new Error(`Unknown e2e area "${name}" in E2E_AREA. The areas are: ${valid}.`);
    }
  }
  return names;
}

/**
 * What a run needs for the areas named in `E2E_AREA` (comma-separated).
 * Unset or empty selects the whole suite. An unknown name throws.
 */
export function selectAreas(env: string | undefined): Selection {
  const names = parseNames(env);
  const areas = names.length > 0 ? names.map((name) => AREAS[name]) : Object.values(AREAS);
  const servers = SERVERS.filter((server) => areas.some((area) => area.servers.includes(server)));
  const wanted = new Set(areas.flatMap((area) => area.routes));
  // Table order (react lists every route), so a union reads the same however it was asked for.
  const routes = AREAS.react.routes.filter((route) => wanted.has(route));
  const grep = names.length > 0 ? new RegExp(`@(?:${names.join('|')})(?![\\w-])`) : undefined;
  return { grep, servers, routes };
}
