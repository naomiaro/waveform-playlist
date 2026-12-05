import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AREAS, SURFACES, selectAreas } from '../../e2e/areas.ts';

const ALL_NAMES = [
  'accessibility',
  'annotations',
  'effects',
  'export',
  'media-element',
  'midi',
  'peaks',
  'react',
  'recording',
  'spectrogram',
  'webcomponents',
];

for (const env of [undefined, '', ' , ']) {
  test(`no selection (${JSON.stringify(env)}) is the whole suite`, () => {
    const selection = selectAreas(env);
    assert.equal(selection.grep, undefined);
    assert.deepEqual(selection.servers, ['website', 'dawcore-native']);
    assert.deepEqual(selection.routes, AREAS.react.routes);
  });
}

test('webcomponents needs only the Vite example and no route', () => {
  const selection = selectAreas('webcomponents');
  assert.deepEqual(selection.servers, ['dawcore-native']);
  assert.deepEqual(selection.routes, []);
  assert.equal(selection.grep.test('title @webcomponents'), true);
  assert.equal(selection.grep.test('title @react'), false);
});

test('a tag is matched whole', () => {
  const { grep } = selectAreas('midi');
  assert.equal(grep.test('a test @midi'), true);
  assert.equal(grep.test('a test @midi @react'), true);
  assert.equal(grep.test('a test @midi-split'), false);
  assert.equal(grep.test('a test @midiX'), false);
  assert.equal(selectAreas('media-element').grep.test('a test @media-element'), true);
});

test('whitespace and empty items are ignored, and a union has no duplicate', () => {
  const sloppy = selectAreas(' midi, effects,');
  const clean = selectAreas('midi,effects');
  assert.equal(sloppy.grep.source, clean.grep.source);
  assert.deepEqual(sloppy.servers, clean.servers);
  assert.deepEqual(sloppy.routes, clean.routes);
  assert.equal(new Set(clean.routes).size, clean.routes.length);
  assert.equal(clean.grep.test('x @midi'), true);
  assert.equal(clean.grep.test('x @effects'), true);
  assert.equal(clean.grep.test('x @peaks'), false);
  for (const route of [...AREAS.midi.routes, ...AREAS.effects.routes]) {
    assert.ok(clean.routes.includes(route), route);
  }
});

test('both surfaces together need what the whole suite needs', () => {
  const selection = selectAreas('react,webcomponents');
  assert.deepEqual(selection.servers, ['website', 'dawcore-native']);
  assert.deepEqual(selection.routes, AREAS.react.routes);
});

test('servers come out in a fixed order whatever the order asked for', () => {
  assert.deepEqual(selectAreas('webcomponents,react').servers, ['website', 'dawcore-native']);
});

test('an unknown name stops the run and lists the valid ones', () => {
  assert.throws(
    () => selectAreas('Midi'),
    /Unknown e2e area "Midi".*accessibility.*webcomponents/s
  );
  assert.throws(() => selectAreas('midi,nope'), /Unknown e2e area "nope"/);
});

test('a name inherited from Object is not an area', () => {
  for (const name of ['constructor', '__proto__', 'toString']) {
    assert.throws(() => selectAreas(name), /Unknown e2e area/, name);
  }
});

test('only a tag matches: the file name and the titles are in the string Playwright tests', () => {
  const { grep } = selectAreas('midi');
  assert.equal(grep.test('chromium midi.spec.ts MIDI Example a midi test'), false);
  const union = selectAreas('midi,effects').grep;
  assert.equal(union.test('chromium effects.spec.ts Effects Example x'), false);
  assert.equal(union.test('x @midi-split'), false);
  assert.equal(union.test('x @effectsX'), false);
});

test('a union reads the same in either order', () => {
  const one = selectAreas('effects,midi');
  const other = selectAreas('midi,effects');
  assert.deepEqual(one.routes, other.routes);
  assert.deepEqual(one.servers, other.servers);
  assert.deepEqual(one.routes, [
    '/examples/effects',
    '/examples/midi',
    '/examples/midi-split',
    '/examples/wam-effects',
  ]);
});

test('every area name is plain lower-case letters and hyphens (it goes into a RegExp)', () => {
  for (const name of Object.keys(AREAS)) {
    assert.match(name, /^[a-z][a-z-]*$/);
  }
});

test('the table holds the eleven label names', () => {
  assert.deepEqual(Object.keys(AREAS).sort(), ALL_NAMES);
  assert.deepEqual([...SURFACES], ['react', 'webcomponents']);
});

test('react lists every page of the Docusaurus examples, sorted', () => {
  // e2e/axe.spec.ts scans react's routes, so a page missing here is not scanned.
  const dir = fileURLToPath(new URL('../../website/src/pages/examples', import.meta.url));
  const pages = readdirSync(dir)
    .filter((file) => file.endsWith('.tsx') && file !== 'index.tsx')
    .map((file) => `/examples/${file.replace(/\.tsx$/, '')}`)
    .sort();
  const routes = AREAS.react.routes;
  assert.deepEqual([...routes], pages);
  assert.ok(routes.includes('/examples/minimal'));
});

test('a feature area lists only routes react lists, and only for the website server', () => {
  for (const [name, area] of Object.entries(AREAS)) {
    for (const route of area.routes) {
      assert.ok(AREAS.react.routes.includes(route), `${name}: ${route}`);
    }
    if (area.routes.length > 0) {
      assert.ok(area.servers.includes('website'), `${name} has routes and no website server`);
    }
    assert.ok(area.servers.length > 0, `${name} has no server`);
  }
});
