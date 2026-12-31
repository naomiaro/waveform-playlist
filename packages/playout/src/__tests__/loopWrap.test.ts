import './helpers/realTone';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PolySynth } from 'tone';
import { ActiveSources } from '../activeSources';
import type { SoundFontCache } from '../SoundFontCache';
import { TonePlayout } from '../TonePlayout';
import type { ClipInfo, ToneTrack } from '../ToneTrack';
import { newPage, type Page } from './helpers/song';
import { timed } from './helpers/notes';

/**
 * The Transport runs the lookahead ahead of what is heard, so it goes back to
 * the loop's start while the end of the pass still sounds. Real Tone.js at its
 * own 120 bpm; `sounding()` says what is heard at a time of the context.
 */
let page: Page;
let playout: TonePlayout;
beforeEach(async () => {
  page = await newPage();
  playout = new TonePlayout();
  await playout.init();
});

const LOOKAHEAD = 0.1;
const clip = (startTime: number, duration: number, extra: Partial<ClipInfo> = {}): ClipInfo => ({
  buffer: { duration: 60 } as AudioBuffer,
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

/** Where in the audio each source heard at `time` is. */
const sounding = (time: number) =>
  page.raw.sources
    .filter(({ when, duration, stop, startedAt, gain }) => {
      const begins = Math.max(when, startedAt);
      return begins <= time && time < Math.min(stop, begins + duration) && gain.outputs.size > 0;
    })
    .map(({ when, offset, startedAt }) =>
      Number((offset + time - Math.max(when, startedAt)).toFixed(6))
    );

/** A play of the loop 2 to 2.6 that is heard from `start` on, up to where its first wrap is made. */
function looping(...clips: ClipInfo[]): number {
  playout.addTrack({ clips, track });
  playout.setLoop(true, 2, 2.6);
  const start = page.raw.currentTime + LOOKAHEAD;
  playout.play(undefined, 2);
  page.advance(0.62);
  // The wrap is scheduled, and not heard yet.
  expect(page.raw.currentTime).toBeLessThan(start + 0.6);
  return start;
}
const near = (...places: number[]) => places.map((place) => expect.closeTo(place, 5));

describe('a loop pass is heard to its end', () => {
  it('one clip over the whole loop: no gap and no overlap at the wrap', () => {
    const start = looping(clip(0, 30));
    expect(sounding(start + 0.55)).toEqual(near(2.55));
    expect(sounding(start + 0.5999)).toEqual(near(2.5999));
    expect(sounding(start + 0.6001)).toEqual(near(2.0001));
    expect(sounding(start + 0.65)).toEqual(near(2.05));
  });

  it('a fade across the end stays on the pass that is heard, the next has its own', () => {
    const start = looping(clip(0, 2.7, { fadeOut: { duration: 0.4, type: 'linear' } }));
    const [first, second] = page.raw.sources;
    expect(second.gain).not.toBe(first.gain);
    // The fade ends at 2.7 s of the timeline.
    expect(first.gain.gain.ramps).toEqual([[0, expect.closeTo(start + 0.7, 6)]]);
    expect(second.gain.gain.ramps).toEqual([[0, expect.closeTo(start + 1.3, 6)]]);
  });

  it('the gain node of a pass goes when the pass has ended, the next one stays', () => {
    looping(clip(0, 30));
    const [first, second] = page.raw.sources;
    first.onended();
    expect(first.gain.outputs.size).toBe(0);
    second.onended();
    expect(second.gain.outputs.size).toBe(1);
  });

  it('a clip that does not sound at the wrap has one gain node, however often it wraps', () => {
    const createGain = vi.spyOn(page.raw, 'createGain');
    playout.addTrack({ clips: [clip(40, 1)], track });
    const inUse = () =>
      createGain.mock.results.filter(({ value }) => value.outputs.size > 0).length;
    const before = inUse();
    expect(before).toBeGreaterThan(0);
    playout.setLoop(true, 2, 2.6);
    playout.play(undefined, 2);
    page.advance(2);
    expect(inUse()).toBe(before);
  });

  it('a removed scheduled clip is silent in both passes', () => {
    const start = looping(clip(0, 30));
    (playout.getTrack('t') as ToneTrack).removeScheduledClip(0);
    expect(sounding(start + 0.58)).toEqual([]);
    expect(sounding(start + 0.7)).toEqual([]);
  });

  it('a loop shorter than the lookahead: each pass ends at its own wrap, also after an edit', () => {
    playout.addTrack({ clips: [clip(0, 30)], track });
    playout.setLoop(true, 2, 2.04);
    const start = page.raw.currentTime + LOOKAHEAD;
    playout.play(undefined, 2);
    page.advance(0.2);
    const expectPasses = () => {
      for (const time of [0.11, 0.13, 0.15, 0.17, 0.19]) {
        expect(sounding(start + time)).toEqual(near(2 + (time % 0.04)));
      }
    };
    expectPasses();
    playout.replaceTrackClips('t', [clip(0, 29)]);
    expectPasses();
  });

  it.each(['stop', 'pause'] as const)('%s before the wrap silences both passes', (method) => {
    const start = looping(clip(0, 30));
    playout[method]();
    expect(sounding(start + 0.58)).toEqual([]);
    expect(sounding(start + 0.7)).toEqual([]);
  });

  it('a seek before the wrap leaves only the new play', () => {
    const start = looping(clip(0, 30));
    const again = page.raw.currentTime + LOOKAHEAD;
    playout.play(undefined, 2.1);
    expect(sounding(start + 0.59)).toEqual([]);
    expect(sounding(again + 0.05)).toEqual(near(2.15));
    // The wrap belongs to the play before.
    playout.replaceTrackClips('t', [clip(0, 29)]);
    expect(sounding(again + 0.05)).toEqual(near(2.15));
  });

  it('an edit before the wrap: the end of this pass, then the next one', () => {
    const start = looping(clip(0, 30), clip(40, 1));
    playout.replaceTrackClips('t', [clip(0, 2.5), clip(2.5, 20), clip(40, 1)]);
    expect(sounding(start + 0.58)).toEqual(near(2.58));
    expect(sounding(start + 0.61)).toEqual(near(2.01));
    // The second half's event is in the pass that begins.
    page.advance(0.6);
    expect(sounding(start + 1.15)).toEqual(near(2.55));
  });

  it('a clip removed before the wrap is silent in both passes', () => {
    const start = looping(clip(0, 30));
    playout.replaceTrackClips('t', []);
    expect(sounding(start + 0.58)).toEqual([]);
    expect(sounding(start + 0.7)).toEqual([]);
  });

  it('a track put in before the wrap plays both passes', () => {
    const start = looping();
    playout.addTrack({ clips: [clip(0, 30)], track: { ...track, id: 'u' } });
    playout.resumeTrackMidPlayback('u');
    expect(sounding(start + 0.58)).toEqual(near(2.58));
    expect(sounding(start + 0.61)).toEqual(near(2.01));
  });

  it('an edit after the wrap was heard is placed once', () => {
    const start = looping(clip(0, 30));
    page.advance(0.1);
    playout.replaceTrackClips('t', [clip(0, 29)]);
    expect(sounding(start + 0.8)).toEqual(near(2.2));
  });

  it('synth notes are released at the wrap, and at once by a stop', () => {
    playout.addMidiTrack({ clips: [], track: { ...track, id: 'midi' } });
    const release = vi.spyOn(PolySynth.prototype, 'releaseAll');
    const start = looping();
    expect(release.mock.calls.slice(-4)).toEqual(
      Array.from({ length: 4 }, () => [expect.closeTo(start + 0.6, 6)])
    );
    playout.stop();
    expect(release).toHaveBeenLastCalledWith(page.raw.currentTime);
    release.mockRestore();
  });

  it('a SoundFont note goes on to the wrap, and one that ends before it keeps its end', () => {
    const sample = {
      buffer: { duration: 60 },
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
    const soundFontCache = {
      isLoaded: true,
      getAudioBuffer: () => sample,
    } as unknown as SoundFontCache;
    const note = (time: number, duration: number) =>
      timed({ midi: 60, name: 'C4', time, duration, velocity: 1 });
    playout.addSoundFontTrack({
      // The last one ends when the wrap is scheduled and not heard yet.
      clips: [
        { notes: [note(1.9, 5), note(1.95, 0.4), note(1.96, 0.58)], startTime: 0, duration: 30 },
      ],
      track: { ...track, id: 'sf' },
      soundFontCache,
    });
    const start = looping();
    const [long, short, last] = page.raw.sources;
    expect(last.stop).toBeCloseTo(start + 0.55, 6);
    expect(long.stop).toBeCloseTo(start + 0.6, 6);
    expect(short.stop).toBeCloseTo(start + 0.36, 6);
    playout.stop();
    expect(sounding(start + 0.7)).toEqual([]);
  });

  it('a loop shorter than a tick is played through', () => {
    playout.addTrack({ clips: [clip(0, 30)], track });
    playout.setLoop(true, 2, 2.001);
    const start = page.raw.currentTime + LOOKAHEAD;
    playout.play(undefined, 1.5);
    page.advance(2);
    expect(page.raw.sources).toHaveLength(1);
    expect(sounding(start + 1.5)).toEqual(near(3));
  });
});

describe('a loop that changes while it runs', () => {
  /** The song is at 2.52, and the ticks up to 2.5 have been processed. */
  const running = () => {
    playout.addTrack({ clips: [clip(0, 30)], track });
    playout.setLoop(true, 2, 2.6);
    playout.play(undefined, 2);
    page.advance(0.5);
    page.raw.currentTime += 0.02;
    const { currentTime } = page.raw;
    const heardAt = playout.getCurrentTime() - LOOKAHEAD;
    return (time: number) => currentTime + time - heardAt;
  };

  it('switched off, it does not wrap at the end it had', () => {
    const timeOf = running();
    playout.setLoop(false, 2, 2.6);
    page.advance(1);
    expect(sounding(timeOf(2.9))).toEqual(near(2.9));
    expect(page.raw.sources).toHaveLength(1);
  });

  it('switched off with an end behind the position, it does not wrap', () => {
    const timeOf = running();
    playout.setLoop(false, 1, 1.5);
    page.advance(1);
    expect(sounding(timeOf(2.9))).toEqual(near(2.9));
  });

  it('switched on again with other bounds, it wraps at those', () => {
    const timeOf = running();
    playout.setLoop(false, 2, 2.6);
    playout.setLoop(true, 2.1, 3);
    page.advance(1);
    expect(sounding(timeOf(2.99))).toEqual(near(2.99));
    expect(sounding(timeOf(3.05))).toEqual(near(2.15));
  });

  it('an end moved behind the position is where it goes back now', () => {
    running();
    playout.setLoop(true, 2, 2.3);
    const now = page.raw.currentTime + LOOKAHEAD;
    page.advance(0.05);
    expect(sounding(now + 0.05)).toEqual(near(2.05));
  });

  it('a play with the loop off does not bring the end back, one with it on does', () => {
    running();
    playout.setLoop(false, 2, 2.6);
    let start = page.raw.currentTime + LOOKAHEAD;
    playout.play(undefined, 2.2);
    page.advance(1);
    expect(sounding(start + 0.7)).toEqual(near(2.9));
    playout.setLoop(true, 2, 2.6);
    start = page.raw.currentTime + LOOKAHEAD;
    playout.play(undefined, 2.2);
    page.advance(1);
    expect(sounding(start + 0.7)).toEqual(near(2.3));
  });
});

describe('a playout without an engine, on a Transport whose tempo the app sets', () => {
  it.each([30, 60, 400])('to %s bpm while it plays: each clip is on time, once', (bpm) => {
    const warn = vi.spyOn(console, 'warn');
    playout.addTrack({ clips: [0, 1, 2, 3].map((at) => clip(at, 0.1)), track });
    const start = page.raw.currentTime + LOOKAHEAD;
    playout.play(undefined, 0);
    page.advance(0.5);
    page.transport.bpm.value = bpm;
    page.advance(4);
    expect(page.raw.sources.map(({ when }) => when)).toEqual(
      near(start, start + 1, start + 2, start + 3)
    );
    expect(page.transport.bpm.value).toBeCloseTo(bpm, 9);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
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
    const times = { startsAt: 0, elapsed: 0, stopsAt: Infinity };
    active.add(refuses as never, times);
    active.add(other as never, times);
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

describe.each(['pause', 'stop'] as const)('after %s, whose late ticks still fire', (end) => {
  it('no clip is heard, and the next play starts them again', () => {
    playout.addTrack({ clips: [clip(2.23, 1)], track });
    playout.play(undefined, 2);
    page.advance(0.2);
    // Past the clip's tick, which Tone has not processed yet.
    page.raw.currentTime += 0.04;
    playout[end]();
    playout.addTrack({ clips: [clip(2.23, 1, { offset: 7 })], track: { ...track, id: 'u' } });
    page.advance(1);
    // Tone 15.5 fires them in stop() itself, before the sources are stopped.
    expect(page.raw.sources.filter(({ when, stop }) => stop > when)).toEqual([]);
    const start = page.raw.currentTime + LOOKAHEAD;
    playout.play(undefined, 2);
    page.advance(1);
    expect(sounding(start + 0.3)).toEqual(near(2.3, 7.07));
  });
});
