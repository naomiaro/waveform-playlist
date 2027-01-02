import './helpers/realTone';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TonePlayout } from '../TonePlayout';
import type { ClipInfo } from '../ToneTrack';
import { newPage, type Page } from './helpers/song';

/**
 * An edit of a track that plays (#841), over a clock that goes on during the
 * edit, as the audio thread's does. Real Tone.js at its own 120 bpm.
 */
const LOOKAHEAD = 0.1;
const QUANTUM = 128 / 48000;
let page: Page;
let playout: TonePlayout;
beforeEach(async () => {
  page = await newPage();
  playout = new TonePlayout();
  await playout.init();
});

const buffer = { duration: 60 } as AudioBuffer;
/** A clip that plays the audio of its own place, moved by `shift`. */
const clip = (start: number, duration: number, shift = 0): ClipInfo => ({
  buffer,
  startTime: start,
  duration,
  offset: start + shift,
  gain: 1,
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

/** As the adapter hands clips over: their starts counted from that of the first. */
function fromFirst(clips: ClipInfo[]): [ClipInfo[], number] {
  const first = Math.min(...clips.map(({ startTime }) => startTime));
  return [clips.map((info) => ({ ...info, startTime: info.startTime - first })), first];
}

/** Plays the clips from `from`; returns the context time at which the song's 0 is heard. */
function playing(from: number, ...given: ClipInfo[]): number {
  const [clips, startTime] = fromFirst(given);
  playout.addTrack({ clips, track: { ...track, startTime } });
  const zero = page.raw.currentTime + LOOKAHEAD - from;
  playout.play(undefined, from);
  return zero;
}

/** Runs `run` while the clock goes on, by a block of samples after every fourth reading. */
function whileTheClockGoesOn(run: () => void, readings = 0): void {
  const from = page.raw.currentTime;
  let count = readings;
  const reading = () => from + Math.floor(count / 4) * QUANTUM;
  Object.defineProperty(page.raw, 'currentTime', {
    configurable: true,
    get: () => {
      count++;
      return reading();
    },
  });
  run();
  Object.defineProperty(page.raw, 'currentTime', {
    configurable: true,
    writable: true,
    value: reading(),
  });
}

/** The places in the audio that are heard at `time`. */
const heardAt = (time: number) =>
  page.raw.sources
    .filter(({ when, startedAt, duration, stop, gain }) => {
      const begins = Math.max(when, startedAt);
      return begins <= time && time < Math.min(stop, begins + duration) && gain.outputs.size > 0;
    })
    .map(({ when, startedAt, offset }) => offset + time - Math.max(when, startedAt));

/** One sound at every moment from now on for `length`, each at its place in the audio. */
function expectGapless(zero: number, length: number, shiftAt: (time: number) => number = () => 0) {
  const from = page.raw.currentTime;
  for (let time = from + 1e-5; time < from + length; time += QUANTUM / 3) {
    const heard = heardAt(time);
    expect(heard, `${time - from} s after the edit`).toHaveLength(1);
    expect(heard[0]).toBeCloseTo(time - zero + shiftAt(time), 6);
  }
}
const sources = () => page.raw.sources;

describe.each([0, 1, 2, 3])(
  'an edit of a track that plays, the clock at its reading %i',
  (readings) => {
    const edit = (...given: ClipInfo[]) =>
      whileTheClockGoesOn(() => playout.replaceTrackClips('t', ...fromFirst(given)), readings);

    it('a clip added before the first one starts nothing again', () => {
      const zero = playing(3, clip(2, 6), clip(9.1, 1));
      page.advance(0.4);
      edit(clip(0.5, 1), clip(2, 6), clip(9.1, 1));
      expect(sources()).toHaveLength(1);
      expect(sources()[0].stop).toBe(Infinity);
      expectGapless(zero, 0.1);
      // The one that is still to come is at its place, and played once.
      page.advance(6);
      expect(sources()).toHaveLength(2);
      expect(sources()[1].when).toBeCloseTo(zero + 9.1, 9);
      // Kept clips are at their place in the next play too, from the new start of the track.
      playout.stop();
      for (const [from, ...heard] of [
        [1, [0, 1], [1, 2]],
        [3, [0, 3]],
      ] as [number, ...[number, number][]][]) {
        page.raw.sources.length = 0;
        const next = page.raw.currentTime + LOOKAHEAD;
        playout.play(undefined, from);
        page.advance(1.5);
        const places = sources().map(({ when, offset }) => [when - next, offset]);
        expect(places).toEqual(heard.map((pair) => pair.map((at) => expect.closeTo(at, 6))));
        playout.stop();
      }
    });

    it('just before the wrap of a loop: a trim, then another clip is deleted, leave no gap', () => {
      playout.setLoop(true, 2.5, 3.5);
      const zero = playing(3, clip(2, 6), clip(15, 1));
      page.advance(0.55);
      const wrap = zero + 3.5;
      page.raw.currentTime = wrap - 0.012;
      edit(clip(2, 5), clip(15, 1));
      edit(clip(2, 5));
      expectGapless(zero, 0.1, (time) => (time < wrap ? 0 : -1));
    });

    it('two clips that are the same: each plays once', () => {
      playing(3, clip(2, 6), clip(2, 6));
      page.advance(0.4);
      edit(clip(2, 6), clip(2, 6));
      expect(sources().map(({ stop }) => stop)).toEqual([Infinity, Infinity]);
      edit(clip(2, 6));
      expect(sources()).toHaveLength(2);
      page.advance(0.05);
      expect(heardAt(page.raw.currentTime)).toHaveLength(1);
    });

    it('a clip that is moved takes over from itself with no gap, and on time', () => {
      const zero = playing(3, clip(2, 6), clip(9, 1));
      page.advance(0.4);
      edit(clip(2.5, 6, -0.5), clip(9, 1));
      const [before, after] = sources();
      expect(sources()).toHaveLength(2);
      expect(after.when).toBe(before.stop);
      expect(after.when).toBeGreaterThan(after.startedAt);
      expectGapless(zero, 0.1, (time) => (time < after.when ? 0 : -0.5));
    });

    it('both halves of a split at a place that is about to be heard', () => {
      const zero = playing(3, clip(2, 6));
      page.advance(0.4);
      const at = page.raw.currentTime - zero + 0.015;
      edit(clip(2, at - 2), clip(at, 8 - at));
      expectGapless(zero, 0.1);
    });

    it('a clip that is trimmed and at once put back', () => {
      const zero = playing(3, clip(2, 6));
      page.advance(0.4);
      edit(clip(2, 5));
      edit(clip(2, 6));
      expectGapless(zero, 0.1);
    });

    it('with the wrap of a loop still to be heard: both passes', () => {
      playout.setLoop(true, 2.5, 3.5);
      const zero = playing(3, clip(2, 6));
      page.advance(0.55);
      const wrap = zero + 3.5;
      expect(page.raw.currentTime).toBeLessThan(wrap - 0.03);
      edit(clip(2, 5));
      expectGapless(zero, 0.3, (time) => (time < wrap - 1e-9 ? 0 : -1));
    });

    it('and one that is heard before the handover', () => {
      playout.setLoop(true, 2.5, 3.5);
      const zero = playing(3, clip(2, 6));
      page.advance(0.585);
      const wrap = zero + 3.5;
      expect(page.raw.currentTime).toBeLessThan(wrap);
      expect(page.raw.currentTime).toBeGreaterThan(wrap - 0.02);
      edit(clip(2, 5));
      // Nothing is started for a pass that is over by the handover.
      expect(sources()).toHaveLength(3);
      expectGapless(zero, 0.3, (time) => (time < wrap - 1e-9 ? 0 : -1));
    });

    it('a pause silences a clip that is on its way out', () => {
      playing(3, clip(2, 6));
      page.advance(0.4);
      edit(clip(2, 5));
      playout.pause();
      expect(heardAt(page.raw.currentTime + 0.001)).toEqual([]);
    });

    it('the end of a pass reaches a clip that is on its way out', () => {
      playing(3, clip(2, 6));
      page.advance(0.4);
      edit(clip(2, 5));
      const [before] = sources();
      const end = page.raw.currentTime + 0.005;
      expect(before.stop).toBeGreaterThan(end);
      playout.getTrack('t')!.stopAllSources(end);
      expect(before.stop).toBe(end);
    });

    it('a clip that is gone leaves no gain node on the track', () => {
      playing(3, clip(2, 6));
      page.advance(0.4);
      edit(clip(2, 5));
      const [before, after] = sources();
      expect(before.gain.outputs.size).toBe(1);
      page.advance(0.1);
      before.onended();
      expect(before.gain.outputs.size).toBe(0);
      expect(after.gain.outputs.size).toBe(1);
    });

    it('a clip that is dropped just ahead of the position plays from its start', () => {
      const zero = playing(3, clip(20, 1));
      page.advance(0.4);
      const at = page.raw.currentTime - zero + 0.015;
      edit(clip(20, 1), clip(at, 1));
      expect(sources()).toHaveLength(1);
      expect(sources()[0]).toMatchObject({ offset: at });
      expect(sources()[0].when).toBeCloseTo(zero + at, 9);
    });

    it('a clip that is dropped on the position is on time', () => {
      const zero = playing(3, clip(20, 1));
      page.advance(0.4);
      edit(clip(20, 1), clip(2, 6));
      page.advance(0.05);
      expectGapless(zero, 0.1);
    });

    it('a clip that has not begun is not heard once it is taken off the track', () => {
      const zero = playing(3, clip(3.405, 1), clip(15, 1));
      const at = zero + 3.405;
      page.advance(at - page.raw.currentTime - 0.01);
      expect(sources()).toHaveLength(1);
      edit(clip(15, 1));
      for (let time = page.raw.currentTime; time < at + 0.1; time += QUANTUM / 3) {
        expect(heardAt(time)).toEqual([]);
      }
      expect(sources()[0].gain.outputs.size).toBe(0);
    });

    it('and is heard from its start where it is moved to', () => {
      const zero = playing(3, clip(3.405, 1), clip(15, 1));
      page.advance(zero + 3.405 - page.raw.currentTime - 0.01);
      edit(clip(3.41, 1), clip(15, 1));
      expect(sources()).toHaveLength(2);
      expect(sources()[1].when).toBeCloseTo(zero + 3.41, 9);
      expect(sources()[1].offset).toBe(3.41);
      expect(heardAt(zero + 3.4075)).toEqual([]);
    });

    it('with the wrap of a loop due and not made yet: the next pass has the clip as it was', () => {
      playout.setLoop(true, 2.5, 3.5);
      const zero = playing(3, clip(2, 6));
      page.advance(0.45);
      const wrap = zero + 3.5;
      // The timer is held up: the Transport has not come to the wrap.
      page.raw.currentTime = wrap - 0.01;
      edit(clip(2.4, 5.6));
      expectGapless(zero, 0.3, (time) => (time < wrap - 1e-9 ? 0 : -1));
    });

    it('a track that is built again during a play is on time', () => {
      const zero = playing(3, clip(2, 6));
      page.advance(0.4);
      playout.takeOutTrack('t');
      const [clips, startTime] = fromFirst([clip(2, 6)]);
      playout.addTrack({ clips, track: { ...track, startTime } });
      const { currentTime } = page.raw;
      let count = 0;
      // It goes on as soon as the position has been read.
      Object.defineProperty(page.raw, 'currentTime', {
        get: () => currentTime + (count++ < 1 ? 0 : 2 * QUANTUM),
      });
      playout.resumeTrackMidPlayback('t');
      const { when, startedAt, offset } = sources()[sources().length - 1];
      expect(Math.max(when, startedAt) - zero).toBeCloseTo(offset, 9);
    });
  }
);

it('a clip that begins just before a wrap is heard up to it, whatever leaves the next pass', () => {
  playout.setLoop(true, 2.5, 3.5);
  const zero = playing(3, clip(3, 3, 5), clip(2, 1));
  const wrap = zero + 3.5;
  page.advance(wrap - 0.01 - page.raw.currentTime);
  const before = sources().length;
  playout.replaceTrackClips('t', ...fromFirst([clip(3, 3, 5), clip(3.495, 1)]));
  expect(sources()).toHaveLength(before + 1);
  expect(sources()[before].offset).toBeCloseTo(3.495, 9);
  expect(sources()[before].when).toBeCloseTo(wrap - 0.005, 9);
  expect(sources()[before].stop).toBeCloseTo(wrap, 9);
});

it('a clip that begins where the one it replaces ends of itself is heard from its start', () => {
  const zero = playing(3, clip(2, 1.41), clip(20, 1));
  page.advance(zero + 3.4 - page.raw.currentTime);
  playout.replaceTrackClips('t', ...fromFirst([clip(3.41, 1), clip(20, 1)]));
  expect(sources()).toHaveLength(2);
  expect(sources()[1].offset).toBe(3.41);
  expect(sources()[1].when).toBeCloseTo(zero + 3.41, 9);
});

it('a clip that begins exactly at the position loses nothing', () => {
  const zero = playing(3, clip(20, 1));
  page.advance(0.4);
  const at = page.raw.currentTime - zero;
  playout.replaceTrackClips('t', ...fromFirst([clip(at, 1), clip(20, 1)]));
  expect(sources()).toHaveLength(1);
  expect(sources()[0].offset).toBeCloseTo(at, 9);
});

it('is handed over further ahead on a context with large buffers', () => {
  Object.assign(page.raw, { baseLatency: 0.1 });
  playing(3, clip(2, 6));
  page.advance(0.4);
  playout.replaceTrackClips('t', ...fromFirst([clip(2, 5)]));
  expect(sources()[1].when).toBeCloseTo(page.raw.currentTime + 0.12, 4);
});

describe('a clip that is on its way out', () => {
  /** An edit, and then what `silence` does to the source that leaves. */
  const leave = (silence: () => void) => {
    playing(3, clip(2, 6));
    page.advance(0.4);
    playout.replaceTrackClips('t', ...fromFirst([clip(2, 5)]));
    const [before] = sources();
    const disconnect = vi.spyOn(before.gain, 'disconnect');
    silence();
    return disconnect;
  };

  it('is off the track at once when the play stops', () => {
    const disconnect = leave(() => playout.pause());
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('is forgotten when it has ended: a later stop does not touch it', () => {
    const disconnect = leave(() => {
      page.advance(0.1);
      sources()[0].onended();
      playout.pause();
    });
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});

describe('a clip whose event comes late, from a timer that was held up', () => {
  /** A clip from 3.2 s on, `seconds` long, in a play from 3 s; its event comes `late`. */
  const startLate = (seconds: number, late: number) => {
    playout.addTrack({ clips: [clip(0, seconds, 3.2)], track: { ...track, startTime: 3.2 } });
    const zero = page.raw.currentTime + LOOKAHEAD - 3;
    playout.play(undefined, 3);
    page.raw.currentTime = zero + 3.2 + late;
    page.context.emit('tick');
    return zero;
  };

  it('starts as far in as it is late: in step with the others, and ends on time', () => {
    const zero = startLate(1, 0.15);
    const [{ when, startedAt, offset, duration }] = sources();
    expect(Math.max(when, startedAt)).toBeCloseTo(zero + 3.35, 9);
    expect(offset).toBeCloseTo(3.35, 9);
    expect(duration).toBeCloseTo(0.85, 9);
  });

  it('is not started when it is over by then', () => {
    startLate(0.1, 0.15);
    expect(sources()).toHaveLength(0);
  });

  it('on time it starts at its own place, with not so much as a rounding error', () => {
    playout.addTrack({ clips: [clip(0, 1, 3.2)], track: { ...track, startTime: 3.2 } });
    playout.play(undefined, 3);
    page.advance(0.3);
    expect(sources()[0]).toMatchObject({ offset: 3.2, duration: 1 });
  });
});

describe('a clip whose event came late sounds no longer than the pass it is in', () => {
  // Its end is 10 ms before the end of the pass, or at it, or after it.
  it.each([
    ['loop', 3.49],
    ['loop', 3.5],
    ['loop', 3.6],
    ['bounded play', 3.49],
    ['bounded play', 3.5],
  ])('a %s, a clip up to %d s', (kind, clipEnd) => {
    if (kind === 'loop') playout.setLoop(true, 2.5, 3.5);
    playout.addTrack({ clips: [clip(0, clipEnd - 3.2, 3.2)], track: { ...track, startTime: 3.2 } });
    const zero = page.raw.currentTime + LOOKAHEAD - 3;
    playout.play(undefined, 3, kind === 'loop' ? undefined : 0.5);
    page.advance(0.1);
    // The timer is held up until 50 ms after the clip's start.
    page.raw.currentTime = zero + 3.25;
    page.context.emit('tick');
    expect(sources()).toHaveLength(1);
    page.advance(0.2);
    expect(heardAt(zero + 3.485)).toEqual([expect.closeTo(3.485, 9)]);
    expect(sources()[0].stop).toBeCloseTo(zero + 3.5, 9);
  });

  it('one that is on time is told the end of the pass, too, though it ends just before it', () => {
    playout.setLoop(true, 2.5, 3.5);
    const zero = playing(3, clip(2, 1.4999));
    page.advance(0.55);
    expect(sources()[0].stop).toBeCloseTo(zero + 3.5, 9);
  });

  it('and it ends on time: an edit has nothing to take over from after that', () => {
    playout.addTrack({ clips: [clip(0, 0.3, 3.2)], track: { ...track, startTime: 3.2 } });
    const zero = page.raw.currentTime + LOOKAHEAD - 3;
    playout.play(undefined, 3);
    page.advance(0.1);
    page.raw.currentTime = zero + 3.25;
    page.context.emit('tick');
    page.raw.currentTime = zero + 3.495;
    playout.replaceTrackClips('t', ...fromFirst([clip(3.2, 0.29), clip(3.503, 1)]));
    const [before, after] = sources();
    expect(before.when + before.duration).toBeCloseTo(zero + 3.5, 9);
    expect(after).toMatchObject({ offset: 3.503 });
    expect(after.when).toBeCloseTo(zero + 3.503, 9);
  });
});

describe('at the wrap of a loop that is about to be heard', () => {
  it('a clip that is deleted is not heard after it, whatever else plays up to there', () => {
    playout.setLoop(true, 2.5, 3.5);
    // The one spans the loop's start, the other its end.
    const [deleted, kept] = [clip(2, 1), clip(3.1, 6)];
    const zero = playing(3.05, deleted, kept);
    const wrap = zero + 3.5;
    page.advance(wrap - 0.01 - page.raw.currentTime);
    expect(heardAt(wrap + 0.001)).toEqual([expect.closeTo(2.501, 6)]);
    playout.replaceTrackClips('t', ...fromFirst([kept]));
    for (let time = wrap; time < wrap + 0.1; time += QUANTUM / 3) {
      expect(heardAt(time)).toEqual([]);
    }
  });

  it('a deleted clip that begins where another one ends is not heard', () => {
    const zero = playing(3, clip(2, 1.405), clip(3.405, 1), clip(20, 1));
    page.advance(zero + 3.395 - page.raw.currentTime);
    expect(sources()).toHaveLength(2);
    playout.replaceTrackClips('t', ...fromFirst([clip(20, 1)]));
    expect(heardAt(zero + 3.404)).toHaveLength(1);
    for (let time = zero + 3.4051; time < zero + 3.45; time += QUANTUM / 3) {
      expect(heardAt(time)).toEqual([]);
    }
  });
});

it.each([4, 12, 15, 18])('edits %i ms apart leave no gap between them', (apart) => {
  const zero = playing(3, clip(2, 6));
  page.advance(0.4);
  const from = page.raw.currentTime;
  for (let i = 0; i < 40; i++) {
    playout.replaceTrackClips('t', ...fromFirst([clip(2, i % 2 ? 6 : 5)]));
    expectGapless(zero, 0.05);
    page.raw.currentTime += apart / 1000;
  }
  for (let time = from; time < page.raw.currentTime + 0.1; time += QUANTUM / 3) {
    expect(heardAt(time)).toEqual([expect.closeTo(time - zero, 6)]);
  }
});

it('edits in a loop leave no gain node on the track', () => {
  playout.setLoop(true, 2.5, 3.5);
  playing(3, clip(2.7, 6));
  const createGain = vi.spyOn(page.raw, 'createGain');
  const ended = new Set<unknown>();
  const endWhatIsOver = () => {
    for (const source of sources()) {
      if (ended.has(source) || source.stop > page.raw.currentTime) continue;
      ended.add(source);
      source.onended();
    }
  };
  for (let i = 0; i < 80; i++) {
    page.advance(0.04);
    endWhatIsOver();
    playout.replaceTrackClips('t', ...fromFirst([clip(2.7, i % 2 ? 6 : 5)]));
  }
  page.advance(0.05);
  endWhatIsOver();
  const connected = createGain.mock.results.filter(
    ({ value }) => (value as { outputs: Set<unknown> }).outputs.size > 0
  );
  expect(createGain.mock.results.length).toBeGreaterThan(80);
  // That of the pass that is heard, and of the next one once it is scheduled.
  expect(connected.length).toBeLessThanOrEqual(2);
});

describe('a track that is removed while it plays through an effects chain of the app', () => {
  it.each([
    ['removed alone', false],
    ['the chain disconnected before', true],
  ])('%s: is silent at once, a clip on its way out included', (_, isDisconnected) => {
    playing(3, clip(2, 6), clip(1, 7));
    const chain = page.raw.createGain() as { outputs: Set<unknown> };
    playout.connectTrackEffects('t', chain as never, chain as never);
    page.advance(0.4);
    playout.replaceTrackClips('t', [clip(2, 6)], 0);
    if (isDisconnected) playout.disconnectTrackEffects('t');
    playout.removeTrack('t');
    const now = page.raw.currentTime;
    expect(sources().map(({ stop }) => stop)).toEqual([now, now]);
    expect(chain.outputs.size).toBe(0);
  });
});
