import { FakeContext } from './helpers/realTone';
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Context } from 'tone';

/**
 * Contract test against the INSTALLED Tone.js build (#671).
 *
 * Playout reaches into a few Tone.js private fields. Many tests in this
 * package mock `tone`, so a rename upstream could pass them and break only in a
 * browser. This reads the real build instead, and runs in CI against both the
 * stable line and `tone@next`.
 *
 * When one of these fails after a Tone.js update, read the linked call site
 * before touching the pattern — the workaround may need to change, not just
 * the test.
 */
const require = createRequire(import.meta.url);
const esmDir = path.dirname(require.resolve('tone'));
const source = (relativePath: string): string =>
  readFileSync(path.join(esmDir, relativePath), 'utf8');
const { version } = JSON.parse(
  readFileSync(path.join(esmDir, '..', '..', 'package.json'), 'utf8')
) as { version: string };

/** A Transport that nothing of ours has touched. */
const getTransportOfNewContext = () =>
  new Context({ context: new FakeContext() as never, clockSource: 'offline' })
    .transport as unknown as {
    _scheduledEvents: object;
    bpm: { _param: { _events: { memory: number } } };
  };

describe('Tone.js ' + version + ' private internals playout relies on', () => {
  it('is a 15.x build (the peer range)', () => {
    expect(version).toMatch(/^15\./);
  });

  // songTempo.ts: `_lastUpdate` is moved so that a new play skips the ticks of
  // the one before (Tone.js #1419), and read with `_loop()` as the time up to
  // which events have fired.
  it('Transport keeps its Clock on _clock, whose _loop fires the ticks from _lastUpdate on', () => {
    expect(source('core/clock/Transport.js')).toMatch(/this\._clock = new Clock\(/);
    const clock = source('core/clock/Clock.js');
    expect(clock).toMatch(/this\._lastUpdate = 0;/);
    // The loop must still START from _lastUpdate, or advancing it skips nothing.
    expect(clock).toMatch(/_loop\(\) \{\s+const startTime = this\._lastUpdate;/);
    expect(clock).toMatch(/this\._lastUpdate = endTime;/);
  });

  // songTempo.ts emits the clock's `stop` itself when it starts a running
  // Transport anew, and takes that state out of the clock's list, so that the
  // clock tells of the start alone. The Transport passes its clock's events on.
  it('a state taken out of the clock is not told, and the Transport tells what the clock does', () => {
    expect(source('core/clock/Clock.js')).toMatch(
      /this\._state\.forEachBetween\(startTime, endTime, \(e\) =>/
    );
    const timeline = source('core/util/Timeline.js');
    expect(timeline).toMatch(/\n {4}forEachAtTime\(time, callback\) \{/);
    expect(timeline).toMatch(/\n {4}remove\(event\) \{/);
    expect(source('core/clock/Transport.js')).toMatch(
      /this\._clock\.on\("stop", \(time\) => \{\s+this\.emit\("stop", time\);/
    );
  });

  // songTempo.ts schedules half a tick in, starts on a whole tick, and says
  // which events are left to a Transport that starts there.
  it('schedule() floors to a tick, the clock visits rounded ticks', () => {
    const event = source('core/clock/TransportEvent.js');
    // Tone 15.5.101 on: a floor of its own, which takes a hair below a tick for the tick.
    if (/import \{[^}]*\bfloor\b[^}]*\} from "\.\.\/util\/Math\.js"/.test(event)) {
      expect(event).toMatch(/this\.time = floor\(options\.time\)/);
      const math = source('core/util/Math.js');
      expect(math).toMatch(/const EPSILON = 1e-6;/);
      expect(math).toMatch(
        /export function floor\(value\) \{\s+return Math\.floor\(value \+ EPSILON\);/
      );
    } else {
      expect(event).toMatch(/this\.time = Math\.floor\(options\.time\)/);
    }
    expect(source('core/clock/TickSource.js')).toMatch(
      /callback\((nextTickTime|time), Math\.round\(this\.getTicksAtTime\(\1\)\)\)/
    );
  });

  // songTempo.ts wraps the song in its `loopEnd` handler, before Tone fires the
  // events of the loop's start: they get the times of the new pass.
  it('emits "loopEnd" before it goes to the loop’s start', () => {
    expect(source('core/clock/Transport.js')).toMatch(
      /this\.emit\("loopEnd", tickTime\);\s+this\._clock\.setTicksAtTime\(this\._loopStart, tickTime\);/
    );
  });

  // createToneAdapter({ ppqn }) sets the PPQ of a Transport without events only.
  // Without the field an app's parts would play at the wrong time.
  it('keeps every event of the Transport in _scheduledEvents', () => {
    expect(source('core/clock/Transport.js')).toMatch(/this\._scheduledEvents = \{\};/);
    expect(getTransportOfNewContext()._scheduledEvents).toEqual({});
  });

  // songTempo.ts writes a glide as 20 tempos a second, and Tone counts its ticks
  // from the list: any other param keeps the last 1000.
  it('keeps the changes of the bpm in _param._events, all of them', () => {
    const { _events } = getTransportOfNewContext().bpm._param;
    expect(_events.memory).toBe(Infinity);
  });

  // Public API, but load-bearing: clip sources connect to `inputGain.input`,
  // an external effects chain returns into `volumeNode.input.input`, and mute
  // and export fades automate `gain.input.gain` (the native AudioParam — this
  // replaced the private `signal._param`, Tone.js #1418).
  it('Gain.input is the native GainNode and Volume.input is a Gain', () => {
    expect(source('core/context/Gain.js')).toMatch(/this\.input = this\._gainNode;/);
    expect(source('component/channel/Volume.js')).toMatch(
      /this\.input = this\.output = new Gain\(/
    );
  });

  // audioContext.ts supportsNativeContextMode(): Tone's Listener wraps the
  // AudioListener AudioParams eagerly, which throws on a native Firefox
  // context (Tone.js #681). If this stops matching, the feature detection
  // (and the Firefox fallback) may no longer be needed.
  it('Listener still wraps the raw AudioListener params at construction', () => {
    expect(source('core/context/Listener.js')).toMatch(/rawContext\.listener\.positionX/);
  });

  // TonePlayoutAdapter's `contextOutputLatency`: Tone's default context wraps
  // the browser's and does not pass its `outputLatency` on, so it is read from
  // the wrapped one. Without the field the latency reads 0 and the playhead
  // runs ahead of the sound, with no error. Core's `askToStart` reads the field
  // too: without it Firefox is not asked whether the context may start, and a
  // start it refuses can wait for ever.
  it('the context Tone wraps the browser’s in keeps it on _nativeAudioContext', () => {
    expect(source('core/context/AudioContext.js')).toMatch(/from "standardized-audio-context"/);
    const entry = createRequire(require.resolve('tone')).resolve('standardized-audio-context');
    const wrapper = readFileSync(
      path.join(entry, '..', '..', 'es2019', 'factories', 'audio-context-constructor.js'),
      'utf8'
    );
    expect(wrapper).toMatch(/this\._nativeAudioContext = nativeAudioContext;/);
  });
});
