import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * The Transport runs up to the lookahead ahead of what is heard, so it goes back
 * to the loop's start while the end of the pass still sounds. The sources here
 * keep what a native one does with its times (the last `stop()` counts, and one
 * after it has ended does nothing), and `heard()` says what sounds at a time.
 */
const { clock, transport, sources, synths, gains } = vi.hoisted(() => {
  type Gain = { gain: { calls: [string, ...number[]][] }; connected: boolean };
  type Source = { at: number; offset: number; end: number; gain?: Gain; onended?: () => void };
  const clock = { time: 10 };
  const sources: Source[] = [];
  const at = { time: 0, seconds: 0 };
  const events = new Map<number, { tick: number; callback: (time: number) => void }>();
  let id = 0;
  const transport = {
    state: 'stopped',
    _clock: { _lastUpdate: 0 },
    /** Ticks per second: an app can change Tone's tempo itself. */
    rate: 384,
    loop: false,
    loopStart: 0,
    loopEnd: 0,
    onLoop: undefined as ((time: number) => void) | undefined,
    on: (_: string, handler: (time: number) => void) => (transport.onLoop = handler),
    off: () => (transport.onLoop = undefined),
    toTicks: (seconds: number) => seconds * transport.rate,
    schedule: (callback: (time: number) => void, seconds: number) => {
      events.set(++id, { tick: Math.floor(seconds * transport.rate), callback });
      return id;
    },
    clear: (event: number) => events.delete(event),
    getSecondsAtTime: (time: number) => at.seconds + (time - at.time),
    get seconds() {
      return transport.getSecondsAtTime(clock.time + 0.1);
    },
    start: (time: number, seconds: number) => {
      Object.assign(at, { time, seconds });
      transport.state = 'started';
    },
    stop: () => (transport.state = 'stopped'),
    pause: () => (transport.state = 'paused'),
    /** Whether a tick that is still to be processed wraps. Tone switches the loop on
     *  and off from its scheduling time on, and compares every tick with the end
     *  it has now: an earlier tick of a loop just switched off still loops. */
    pendingTickWraps: (seconds: number) => seconds >= transport.loopEnd,
    /** The Transport goes back to the loop's start, at `time`. */
    wrap: (time: number) => {
      Object.assign(at, { time, seconds: transport.loopStart });
      transport.onLoop?.(time);
    },
    /** The events of the ticks from `from` to `to` seconds of the timeline. */
    fire: (from: number, to: number) => {
      for (const { tick, callback } of [...events.values()]) {
        const seconds = tick / transport.rate;
        if (seconds >= from && seconds < to) callback(at.time + seconds - at.seconds);
      }
    },
    reset: () => {
      events.clear();
      Object.assign(transport, { state: 'stopped', rate: 384, onLoop: undefined });
    },
  };
  return {
    clock,
    transport,
    sources,
    synths: [] as { releaseAll: ReturnType<typeof vi.fn> }[],
    gains: [] as Gain[],
  };
});

vi.mock('tone', () => {
  const createGain = () => {
    const calls: [string, ...number[]][] = [];
    const node = {
      connected: true,
      gain: {
        calls,
        value: 1,
        cancelScheduledValues: () => (calls.length = 0),
        setValueAtTime: (value: number, time: number) => calls.push(['set', value, time]),
        linearRampToValueAtTime: (value: number, time: number) => calls.push(['ramp', value, time]),
        setValueCurveAtTime: (_: Float32Array, time: number, length: number) =>
          calls.push(['curve', time, length]),
      },
      connect: () => {},
      disconnect: () => (node.connected = false),
    };
    gains.push(node as never);
    return node;
  };
  const createBufferSource = () => {
    const source = {
      at: Infinity,
      offset: 0,
      end: Infinity,
      natural: Infinity,
      playbackRate: { value: 1 },
      gain: undefined as ReturnType<typeof createGain> | undefined,
      connect: (gain: ReturnType<typeof createGain>) => (source.gain = gain),
      disconnect: () => {},
      start: (time: number, offset = 0, duration = Infinity) => {
        const at = Math.max(time, clock.time); // a start in the past is a start now
        Object.assign(source, { at, offset, end: at + duration, natural: at + duration });
        sources.push(source as never);
      },
      stop: (time = clock.time) => {
        if (clock.time < source.end) source.end = Math.min(source.natural, time);
      },
    };
    return source;
  };
  const context = {
    rawContext: {
      createGain,
      createBufferSource,
      get currentTime() {
        return clock.time;
      },
    },
    sampleRate: 48000,
    lookAhead: 0.1,
    get currentTime() {
      return clock.time;
    },
    now: () => clock.time + 0.1,
  };
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn(), dispose: vi.fn(), input: {} });
  const synth = vi.fn(function () {
    const made = { ...node(), releaseAll: vi.fn(), triggerAttackRelease: vi.fn() };
    synths.push(made);
    return made;
  });
  return {
    connect: vi.fn(),
    Volume: vi.fn(function () {
      return { ...node(), chain: vi.fn(), volume: { value: 0 } };
    }),
    Gain: vi.fn(function () {
      return { ...node(), gain: { value: 1 } };
    }),
    PolySynth: synth,
    NoiseSynth: synth,
    Synth: {},
    MembraneSynth: {},
    MetalSynth: {},
    Part: vi.fn(function (callback: (time: number, event: unknown) => void, notes: object[]) {
      return { start: vi.fn(), dispose: vi.fn(), callback, notes };
    }),
    getTransport: () => transport,
    getContext: () => context,
    getDestination: vi.fn(),
    now: () => clock.time + 0.1,
    start: vi.fn(),
  };
});
vi.mock('@waveform-playlist/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@waveform-playlist/core')>()),
  createPanStage: vi.fn(() => ({ input: {}, output: { connect: vi.fn() } })),
}));

import { TonePlayout } from '../TonePlayout';
import type { ClipInfo, ToneTrack } from '../ToneTrack';
import type { SoundFontCache } from '../SoundFontCache';
import { ActiveSources } from '../activeSources';

const buffer = { duration: 60 } as AudioBuffer;
const clip = (startTime: number, duration: number, extra: Partial<ClipInfo> = {}): ClipInfo => ({
  buffer,
  startTime,
  duration,
  offset: startTime,
  gain: 1,
  ...extra,
});
const track = {
  id: 't',
  name: 't',
  gain: 1,
  muted: false,
  soloed: false,
  stereoPan: 0,
  startTime: 0,
  endTime: 60,
};

/** Where in the audio each source sounding at `time` is. */
const heard = (time: number) =>
  sources
    .filter((source) => source.at <= time && time < source.end && source.gain?.connected !== false)
    .map((source) => Number((source.offset + time - source.at).toFixed(6)));

/** Plays from 2 s, heard from 10; loops 2 to 2.6; the wrap at 10.6 comes 90 ms early. */
async function looping(...clips: ClipInfo[]) {
  const playout = new TonePlayout();
  await playout.init();
  playout.addTrack({ clips, track });
  playout.setLoop(true, 2, 2.6);
  playout.play(10, 2);
  transport.fire(2, 2.6);
  clock.time = 10.51;
  transport.wrap(10.6);
  return playout;
}

beforeEach(() => {
  transport.reset();
  clock.time = 10;
  sources.length = 0;
  synths.length = 0;
  gains.length = 0;
});

describe('a loop pass is heard to its end', () => {
  it('one clip over the whole loop: no gap and no overlap at the wrap', async () => {
    await looping(clip(0, 30));
    expect(heard(10.55)).toEqual([2.55]);
    expect(heard(10.599)).toEqual([2.599]);
    expect(heard(10.6)).toEqual([2]);
    expect(heard(10.65)).toEqual([2.05]);
  });

  it('a fade across the end stays on the pass that is heard, the next has its own', async () => {
    await looping(clip(0, 2.7, { fadeOut: { duration: 0.4, type: 'linear' } }));
    const [first, second] = sources;
    expect(second.gain).not.toBe(first.gain);
    // 2.3 s of the timeline is 10.3 in the first pass and 10.9 in the second.
    const fadeStart = (source: typeof first) =>
      Math.max(
        ...source.gain!.gain.calls.filter(([, value]) => value === 1).map((call) => call[2])
      );
    expect(fadeStart(first)).toBeCloseTo(10.3, 6);
    expect(fadeStart(second)).toBeCloseTo(10.9, 6);
  });

  it('the gain node of a pass goes when the pass has ended, the next one stays', async () => {
    await looping(clip(0, 30));
    const [first, second] = sources;
    first.onended!();
    expect(first.gain!.connected).toBe(false);
    expect(second.gain!.connected).toBe(true);
    second.onended!();
    expect(second.gain!.connected).toBe(true);
  });

  it('a clip that does not sound at the wrap keeps its gain node', async () => {
    await looping(clip(40, 1));
    transport.wrap(11.2);
    expect(gains.filter(({ connected }) => connected)).toHaveLength(1);
  });

  it('a removed scheduled clip is silent in both passes', async () => {
    const playout = await looping(clip(0, 30));
    clock.time = 10.55;
    (playout.getTrack('t') as ToneTrack).removeScheduledClip(0);
    expect(heard(10.56)).toEqual([]);
    expect(heard(10.7)).toEqual([]);
  });

  it('a loop shorter than the lookahead: each pass ends at its own wrap', async () => {
    const playout = new TonePlayout();
    await playout.init();
    playout.addTrack({ clips: [clip(0, 30)], track });
    playout.setLoop(true, 2, 2.04);
    playout.play(10.1, 2);
    clock.time = 10.09;
    transport.wrap(10.14);
    transport.wrap(10.18);
    expect(heard(10.13)).toEqual([2.03]);
    expect(heard(10.15)).toEqual([2.01]);
    expect(heard(10.19)).toEqual([2.01]);
    // An edit meanwhile: every pass goes on with the new clip.
    clock.time = 10.12;
    playout.replaceTrackClips('t', [clip(0, 29)]);
    expect(heard(10.13)).toEqual([2.03]);
    expect(heard(10.15)).toEqual([2.01]);
    expect(heard(10.19)).toEqual([2.01]);
  });

  it.each(['stop', 'pause'] as const)('%s before the wrap silences both passes', async (method) => {
    const playout = await looping(clip(0, 30));
    clock.time = 10.55;
    playout[method]();
    expect(heard(10.56)).toEqual([]);
    expect(heard(10.7)).toEqual([]);
  });

  it('a seek before the wrap leaves only the new play', async () => {
    const playout = await looping(clip(0, 30));
    clock.time = 10.55;
    playout.play(10.65, 2.1);
    expect(heard(10.62)).toEqual([]);
    expect(heard(10.7)).toEqual([2.15]);
    // The wrap belongs to the play before.
    clock.time = 10.56;
    playout.replaceTrackClips('t', [clip(0, 29)]);
    expect(heard(10.7)).toEqual([2.15]);
  });

  it('an edit before the wrap: the end of this pass, then the next one', async () => {
    const playout = await looping(clip(0, 30), clip(40, 1));
    clock.time = 10.55;
    playout.replaceTrackClips('t', [clip(0, 2.5), clip(2.5, 20), clip(40, 1)]);
    expect(heard(10.57)).toEqual([2.57]);
    expect(heard(10.61)).toEqual([2.01]);
    // The second half's event is in the pass that begins.
    transport.fire(2, 2.6);
    expect(heard(11.15)).toEqual([2.55]);
  });

  it('a clip removed before the wrap is silent in both passes', async () => {
    const playout = await looping(clip(0, 30));
    clock.time = 10.55;
    playout.replaceTrackClips('t', []);
    expect(heard(10.56)).toEqual([]);
    expect(heard(10.7)).toEqual([]);
  });

  it('a track put in before the wrap plays both passes', async () => {
    const playout = await looping();
    clock.time = 10.55;
    playout.addTrack({ clips: [clip(0, 30)], track: { ...track, id: 'u' } });
    playout.resumeTrackMidPlayback('u');
    expect(heard(10.57)).toEqual([2.57]);
    expect(heard(10.61)).toEqual([2.01]);
  });

  it('an edit after the wrap was heard is placed once', async () => {
    const playout = await looping(clip(0, 30));
    clock.time = 10.7;
    playout.replaceTrackClips('t', [clip(0, 29)]);
    expect(heard(10.8)).toEqual([2.2]);
  });

  it('synth notes are released at the wrap, and at once by a stop', async () => {
    const playout = new TonePlayout();
    await playout.init();
    playout.addMidiTrack({ clips: [], track });
    playout.setLoop(true, 2, 2.6);
    playout.play(10, 2);
    const poly = synths.filter(({ releaseAll }) => releaseAll.mock.calls.length > 0);
    expect(poly).toHaveLength(4);
    clock.time = 10.51;
    transport.wrap(10.6);
    poly.forEach(({ releaseAll }) => expect(releaseAll).toHaveBeenLastCalledWith(10.6));
    playout.stop();
    poly.forEach(({ releaseAll }) => expect(releaseAll).toHaveBeenLastCalledWith(10.51));
  });

  it('a SoundFont note goes on to the wrap, and one that ends before it keeps its end', async () => {
    const sample = {
      buffer,
      playbackRate: 1,
      loopMode: 1,
      loopStart: 0,
      loopEnd: 1,
      attackVolEnv: 0,
      holdVolEnv: 0,
      decayVolEnv: 0,
      sustainVolEnv: 1,
      releaseVolEnv: 0.01,
    };
    const cache = { isLoaded: true, getAudioBuffer: () => sample } as unknown as SoundFontCache;
    const note = (time: number, duration: number) => ({
      midi: 60,
      name: 'C4',
      time,
      duration,
      velocity: 1,
    });
    const playout = new TonePlayout();
    await playout.init();
    playout.addSoundFontTrack({
      clips: [{ notes: [note(1.9, 5), note(1.95, 0.4)], startTime: 0, duration: 30, offset: 0 }],
      track,
      soundFontCache: cache,
    });
    playout.setLoop(true, 2, 2.6);
    playout.play(10, 2);
    clock.time = 10.3;
    transport.wrap(10.6);
    expect(sources.slice(0, 2).map(({ end }) => Number(end.toFixed(6)))).toEqual([10.6, 10.36]);
    playout.stop();
    expect(heard(10.31)).toEqual([]);
    expect(heard(10.7)).toEqual([]);
  });
});

describe('a clip whose event comes later than its time (Tone slowed by the app)', () => {
  it('is started once, and again by the next loop pass', async () => {
    const playout = new TonePlayout();
    await playout.init();
    playout.addTrack({ clips: [clip(4, 10), clip(1, 1)], track });
    transport.rate = 192; // set at 120 bpm, played at 60: the events are at 8 and 2 s
    playout.setLoop(true, 4.5, 9);
    playout.play(10, 4.5);
    expect(heard(10.1)).toEqual([4.6]);
    transport.fire(4.5, 9);
    expect(sources).toHaveLength(1);
    clock.time = 14.45;
    transport.wrap(14.5);
    expect(heard(14.6)).toEqual([4.6]);
  });

  it('a clip that has ended by then is not started by its event', async () => {
    const playout = new TonePlayout();
    await playout.init();
    playout.addTrack({ clips: [clip(2, 1)], track });
    transport.rate = 192;
    playout.play(10, 3.5);
    transport.fire(3.5, 9);
    expect(sources).toHaveLength(0);
  });
});

describe('ActiveSources', () => {
  it('goes on to the other sources when one refuses, and names the track', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const active = new ActiveSources();
    const refuses = {
      stop: () => {
        throw new Error('no');
      },
    };
    const other = { stop: vi.fn() };
    active.add(refuses as never);
    active.add(other as never);
    active.stop(5, 'drums');
    expect(other.stop).toHaveBeenCalledWith(5);
    expect(active.size).toBe(2);
    active.stop(undefined, 'drums');
    expect(other.stop).toHaveBeenLastCalledWith();
    expect(active.size).toBe(0);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0][0]).toContain('drums');
    warn.mockRestore();
  });
});

describe('a loop that is switched off while it runs, with ticks still to be processed', () => {
  /** The Transport is at 2.62, and has processed its ticks up to 2.58. */
  const running = async () => {
    const playout = new TonePlayout();
    await playout.init();
    playout.setLoop(true, 2, 2.6);
    playout.play(clock.time, 2.2);
    return playout;
  };

  it('does not wrap at the end it had', async () => {
    const playout = await running();
    expect(transport.pendingTickWraps(2.6)).toBe(true);
    playout.setLoop(false, 2, 2.6);
    expect(transport.loop).toBe(false);
    expect(transport.pendingTickWraps(2.6)).toBe(false);
  });

  it('does not wrap at a new end behind the position', async () => {
    (await running()).setLoop(false, 1, 1.5);
    expect(transport.pendingTickWraps(2.58)).toBe(false);
  });

  it('switched on again with other bounds, it wraps at those', async () => {
    const playout = await running();
    playout.setLoop(false, 2, 2.6);
    playout.setLoop(true, 2.1, 3);
    expect(transport).toMatchObject({ loop: true, loopStart: 2.1, loopEnd: 3 });
    expect(transport.pendingTickWraps(2.62)).toBe(false);
    expect(transport.onLoop).toBeDefined();
  });

  it('a play with the loop off does not bring the end back, one with it on does', async () => {
    const playout = await running();
    playout.setLoop(false, 2, 2.6);
    playout.play(clock.time, 2.2);
    expect(transport.loop).toBe(false);
    expect(transport.pendingTickWraps(2.6)).toBe(false);
    playout.setLoop(true, 2, 2.6);
    Object.assign(transport, { loop: false, loopEnd: 0 }); // it did not take it, or lost it
    playout.play(clock.time, 2.2);
    expect(transport).toMatchObject({ loop: true, loopStart: 2, loopEnd: 2.6 });
  });
});

describe.each(['pause', 'stop'] as const)('after %s, whose late ticks still fire', (end) => {
  /** Ended at 10.1, with the ticks around 2.2 s still to be processed. */
  async function ended(...clips: ClipInfo[]) {
    const playout = new TonePlayout();
    await playout.init();
    playout.addTrack({ clips, track });
    playout.setLoop(true, 2, 2.6);
    playout.play(10, 2);
    const wrap = transport.onLoop!;
    clock.time = 10.1;
    playout[end]();
    return { playout, wrap };
  }

  it('no clip starts, and none in a loop pass', async () => {
    const { wrap } = await ended(clip(0, 30), clip(2.2, 1));
    transport.fire(2.15, 2.25);
    wrap(10.15);
    transport.fire(2, 2.25);
    expect(sources).toHaveLength(1); // the clip that sounded, and has been stopped
    expect(heard(10.3)).toEqual([]);
  });

  it('the next play starts them again, also on a track added meanwhile', async () => {
    const { playout } = await ended(clip(2.25, 1));
    playout.addTrack({ clips: [clip(2.25, 1, { offset: 7 })], track: { ...track, id: 'u' } });
    transport.fire(2.15, 2.3);
    expect(sources).toHaveLength(0);
    clock.time = 11;
    playout.play(11, 2);
    transport.fire(2, 2.3);
    expect(heard(11.3)).toEqual([2.3, 7.05]);
  });
});
