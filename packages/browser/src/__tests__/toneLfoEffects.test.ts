import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Contract test against the INSTALLED Tone.js build (#820), after playout's
 * `toneInternals.test.ts` (#671).
 *
 * `createToneEffectInstance` calls `start()` on chorus, tremolo, auto panner
 * and auto filter, because Tone builds their LFO stopped, and on nothing
 * else, because Phaser and Vibrato start their own. Both halves are facts
 * about Tone's constructors, and getting either wrong ends in a throw
 * ("Start time must be strictly greater than previous start time") or in an
 * effect that does not move. Every other test of the factory mocks `tone`, so
 * this one reads the real build's source. It runs in CI against the stable
 * line and against `tone@next`.
 *
 * What it sees: every `.start(` call (also `?.start(` and `.start (`) in the
 * effect files it checks (Chorus, Tremolo, AutoPanner, AutoFilter, Phaser,
 * Vibrato, LFOEffect, LFOStereoEffect) and in the base classes of the effect
 * chain (`Effect`, `StereoEffect`, `StereoFeedbackEffect`, `FeedbackEffect`),
 * so an effect that starts its LFO from a base class in a later Tone release
 * fails here. The four base files may not contain the word `start` at all,
 * which also catches `['start']`, `.start.call(...)` and the form Tone's build
 * gives `this.start?.()` (`_a.call(this)`). The other files are checked for
 * `['start']` and `.start.call/apply/bind`. What it cannot see: a start in a
 * base class that is not in the list above (the `extends` lines of the
 * stereo and mono chains are asserted, so a new base class fails there), and
 * a start through a method name built at run time.
 */
const require = createRequire(import.meta.url);
const esmDir = path.dirname(require.resolve('tone'));
/** A file of the build with its comment lines removed (the JSDoc examples call start()). */
const code = (relativePath: string): string =>
  readFileSync(path.join(esmDir, relativePath), 'utf8')
    .split('\n')
    .filter((line) => !/^\s*(\*|\/\*|\/\/)/.test(line))
    .join('\n');
const { version } = JSON.parse(
  readFileSync(path.join(esmDir, '..', '..', 'package.json'), 'utf8')
) as { version: string };

/** Every line of a file's code that calls a `start(` on something. */
const startCalls = (source: string): string[] =>
  source
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /\.start\s*\(/.test(line));

/** A start made without the `.start(` spelling: `x['start']()`, `x.start.call(this)`. */
const INDIRECT_START = /\[\s*['"`]start['"`]\s*\]|\.start\s*\.\s*(?:call|apply|bind)\b/;

/** The two calls inside a stereo effect's own `start(time)` method. */
const STEREO_START_METHOD = ['this._lfoL.start(time);', 'this._lfoR.start(time);'];
/** The option Tone 15.5.x added for an effect that starts its own LFO. */
const AUTOSTART = /autostart/;
/**
 * A line that begins a method named `start` with one parameter, whatever the
 * build's indentation and the parameter's name. Anchored at the start of the
 * line, so a call (`this.start(time)`) or another name (`restart(time) {`)
 * is not one.
 */
const HAS_START_METHOD = /^[ \t]*start\(\s*[A-Za-z_$][\w$]*\s*\)\s*\{/m;

// A constructor can start its LFO in more than one spelling: `.start()`
// (Phaser and Vibrato on 15.1.x), `.start(now)`, or 15.5.x's
// `this._onContextRunning(() => this.start(this.immediate()))`. So the tests
// below do not look for one of them: they list every `.start(` call a file may
// contain, and any other one fails.
describe('HAS_START_METHOD', () => {
  it.each([
    ['Tone 15 as built', '    start(time) {'],
    ['two spaces', '  start(time) {'],
    ['a tab', '\tstart(time) {'],
    ['no indentation', 'start(time) {'],
    ['another parameter name', '    start(when) {'],
    ['other spacing', '    start( time ){'],
  ])('matches %s', (_name, line) => {
    expect('class A {\n' + line + '\n    }\n}').toMatch(HAS_START_METHOD);
  });

  it.each([
    ['a call of start', '        this.start(time);'],
    ['a call inside a block opener', '        if (this.start(time)) {'],
    [
      'a call through a callback',
      '    this._onContextRunning(() => this.start(this.immediate()));',
    ],
    ['another method', '    restart(time) {'],
    ['a private method', '    _start(time) {'],
    ['an LFO started', '        this._lfo.start(time);'],
  ])('does not match %s', (_name, line) => {
    expect('class A {\n' + line + '\n    }\n}').not.toMatch(HAS_START_METHOD);
  });
});

describe('Tone.js ' + version + ': the base classes and LFO start nothing', () => {
  it.each([
    'effect/Effect.js',
    'effect/StereoEffect.js',
    'effect/StereoFeedbackEffect.js',
    'effect/FeedbackEffect.js',
  ])('%s does not start an LFO', (file) => {
    const base = code(file);
    expect(startCalls(base), file).toEqual([]);
    expect(base, file).not.toMatch(/\bstart\b/);
    expect(base, file).not.toMatch(INDIRECT_START);
    expect(base, file).not.toMatch(AUTOSTART);
  });

  it.each([
    ['effect/StereoFeedbackEffect.js', /extends StereoEffect /],
    ['effect/FeedbackEffect.js', /extends Effect /],
    ['effect/Chorus.js', /extends StereoFeedbackEffect /],
    ['effect/Vibrato.js', /extends Effect /],
    ['effect/LFOEffect.js', /extends Effect /],
  ])('%s keeps the base class this test reads', (file, extendsLine) => {
    expect(code(file), file).toMatch(extendsLine);
  });

  it('LFO does not start its oscillator by itself', () => {
    const lfo = code('source/oscillator/LFO.js');
    expect(startCalls(lfo)).toEqual(['this._oscillator.start(time);']);
    expect(lfo).not.toMatch(INDIRECT_START);
    expect(lfo).not.toMatch(AUTOSTART);
  });

  it.each([
    'Chorus',
    'Tremolo',
    'AutoPanner',
    'AutoFilter',
    'Phaser',
    'Vibrato',
    'LFOEffect',
    'LFOStereoEffect',
  ])('%s starts nothing through an indirect call', (name) => {
    // LFOStereoEffect exists from 15.5.x only
    const file = `effect/${name}.js`;
    if (!existsSync(path.join(esmDir, file))) return;
    expect(code(file), file).not.toMatch(INDIRECT_START);
  });
});

describe('Tone.js ' + version + ': which LFO effects start themselves', () => {
  it('is a 15.x build (the peer range)', () => {
    expect(version).toMatch(/^15\./);
  });

  it('Chorus has start() and does not start itself', () => {
    const chorus = code('effect/Chorus.js');
    expect(chorus).toMatch(HAS_START_METHOD);
    expect(startCalls(chorus)).toEqual(STEREO_START_METHOD);
    expect(chorus).not.toMatch(AUTOSTART);
  });

  it('AutoPanner and AutoFilter get start() from LFOEffect, and none of the three starts itself', () => {
    const base = code('effect/LFOEffect.js');
    expect(base).toMatch(HAS_START_METHOD);
    expect(startCalls(base)).toEqual(['this._lfo.start(time);']);
    expect(base).not.toMatch(AUTOSTART);
    for (const file of ['effect/AutoPanner.js', 'effect/AutoFilter.js']) {
      const effect = code(file);
      expect(effect, file).toMatch(/extends LFOEffect /);
      expect(startCalls(effect), file).toEqual([]);
      expect(effect, file).not.toMatch(AUTOSTART);
    }
  });

  it('Tremolo has start() and does not start itself', () => {
    const tremolo = code('effect/Tremolo.js');
    expect(tremolo).not.toMatch(AUTOSTART);
    if (/extends LFOStereoEffect /.test(tremolo)) {
      // 15.5.x: start() and an `autostart` option come from the base class
      // Phaser also extends. The base may start itself only under that
      // option, the option must default to off, and Tremolo must not set it.
      expect(startCalls(tremolo)).toEqual([]);
      const base = code('effect/LFOStereoEffect.js');
      expect(base).toMatch(HAS_START_METHOD);
      expect(startCalls(base)).toEqual([
        'this._onContextRunning(() => this.start(this.immediate()));',
        ...STEREO_START_METHOD,
      ]);
      expect(base).toMatch(
        /if \(options\.autostart\) \{\s*this\._onContextRunning\(\(\) => this\.start\(this\.immediate\(\)\)\);\s*\}/
      );
      expect(base).toMatch(/autostart: false/);
    } else {
      expect(tremolo).toMatch(HAS_START_METHOD);
      expect(startCalls(tremolo)).toEqual(STEREO_START_METHOD);
    }
  });

  it('Phaser starts itself', () => {
    const phaser = code('effect/Phaser.js');
    // 15.1.x starts both LFOs in the constructor; 15.5.x asks its base class to.
    const inConstructor = startCalls(phaser).filter((call) => /\.start\(\);$/.test(call));
    expect(inConstructor.length === 2 || /autostart: true/.test(phaser)).toBe(true);
  });

  it('Vibrato starts itself', () => {
    expect(startCalls(code('effect/Vibrato.js'))).toHaveLength(1);
  });
});
