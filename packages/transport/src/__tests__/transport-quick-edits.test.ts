import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clipHandoverTime, type AudioClip, type ClipTrack } from '@waveform-playlist/core';
import type { Transport } from '../transport';
import { startLead } from '../core/start-lead';
import { RATE, setUp, trackWithClip } from './helpers/playing';

/**
 * Edits that follow each other faster than one takes over from the other. An
 * edit is heard from its handover on, so at each moment what sounds is the list
 * of the last edit whose handover has come: all of it, and nothing twice. That
 * holds for a track that comes in, one that changes its id and one that goes, and
 * where a loop goes back in between.
 */

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** Far enough apart that a place in the audio names its clip. */
const APART = 1000;
const LENGTH = 1000 * APART;
const buffer = { duration: LENGTH, length: LENGTH * RATE, sampleRate: RATE, numberOfChannels: 1 };

/** A clip that plays the audio of its own place. Another gain makes it another sound. */
const clip = (name: number, gain = 1, start = 0): AudioClip =>
  ({
    id: `clip ${name}`,
    start,
    offset: name * APART + start,
    duration: 18,
    sourceDuration: LENGTH,
    gain,
    audioBuffer: buffer,
  }) as unknown as AudioClip;
const track = (id: string, ...clips: AudioClip[]): ClipTrack => ({
  ...trackWithClip(0, 1),
  id,
  clips,
});

type Tracks = readonly ClipTrack[];
interface Edit {
  /** What the list is after it. `n` makes each one another. */
  readonly next: (tracks: Tracks, n: number) => Tracks;
  readonly tell: (transport: Transport, next: Tracks, before: Tracks) => void;
}

const louder = (tracks: Tracks, n: number): Tracks =>
  tracks.map((t) => ({
    ...t,
    clips: t.clips.map((c) => ({ ...c, gain: 1 - 0.001 * n })),
  })) as Tracks;
/** A track under another id keeps the name before the slash. */
const nameOf = ({ id }: ClipTrack) => id.split('/')[0];
const underNewId = (t: ClipTrack, n: number): ClipTrack => ({ ...t, id: `${nameOf(t)}/${n}` });
/** The first clip of `a`, or of `b` when `a` has none, goes to the other. */
const moved = (tracks: Tracks): Tracks => {
  const clipsOf = (id: string) => tracks.find((t) => nameOf(t) === id)?.clips ?? [];
  const [from, to] = clipsOf('a').length > 0 ? ['a', 'b'] : ['b', 'a'];
  const [first, ...rest] = clipsOf(from);
  return tracks.map((t) => {
    if (nameOf(t) === from) return { ...t, clips: rest };
    return nameOf(t) === to ? { ...t, clips: [...t.clips, first] } : t;
  }) as Tracks;
};
const setAll: Edit['tell'] = (transport, next) => transport.setTracks(next);
const updateEach: Edit['tell'] = (transport, next, before) => {
  for (const t of next) if (!before.includes(t)) transport.updateTrack(t.id, t);
};

const EDITS: Readonly<Record<string, Edit>> = {
  'setTracks, all changed': { next: louder, tell: setAll },
  'setTracks, all the same': { next: (tracks) => tracks.map((t) => ({ ...t })), tell: setAll },
  'setTracks, a clip moved': { next: moved, tell: setAll },
  'setTracks, a clip gone': {
    next: (tracks) => tracks.map((t) => (nameOf(t) === 'c' ? { ...t, clips: [] } : t)) as Tracks,
    tell: setAll,
  },
  'updateTrack, changed': {
    next: (tracks, n) => [...louder(tracks.slice(0, 1), n), ...tracks.slice(1)],
    tell: updateEach,
  },
  'updateTrack, a clip moved': { next: moved, tell: updateEach },
  addTrack: {
    next: (tracks, n) => [...tracks, track(`new ${n}`, clip(10 + n))],
    tell: (transport, next) => transport.addTrack(next[next.length - 1]),
  },
  'setTracks, a track comes in': {
    next: (tracks, n) => [...tracks, track(`set ${n}`, clip(10 + n))],
    tell: setAll,
  },
  'setTracks, each under a new id': {
    next: (tracks, n) => tracks.map((t) => underNewId(t, n)),
    tell: setAll,
  },
  'removeTrack and addTrack under a new id': {
    next: ([first, ...rest], n) => [underNewId(first, n), ...rest],
    tell: (transport, [next], [before]) => {
      transport.removeTrack(before.id);
      transport.addTrack(next);
    },
  },
  removeTrack: {
    next: (tracks) => tracks.filter((t) => nameOf(t) !== 'c'),
    tell: (transport, _, before) => {
      for (const t of before) if (nameOf(t) === 'c') transport.removeTrack(t.id);
    },
  },
};

const clipsIn = (tracks: Tracks) =>
  tracks.flatMap((t) => t.clips.map((c) => Math.floor(c.offset / APART))).sort((a, b) => a - b);

const LOOP_START = 0.2;
/** Inside every clip. */
const PLAYED_FROM = 0.1;

/** Plays three tracks, and compares what sounds with what the edits say. `wrapsIn`:
 *  a loop goes back to its start so long after the first edit. `start`: the
 *  edits follow a play or a seek at once, before it is heard. */
function playing(wrapsIn = Infinity, start?: 'play' | 'seek') {
  const page = setUp(0);
  const wrapsAt = 0.5 + wrapsIn;
  if (wrapsIn < Infinity) {
    page.transport.setLoopSeconds(true, LOOP_START, PLAYED_FROM + wrapsAt - startLead({}));
  }
  let tracks: Tracks = [track('a', clip(1)), track('b', clip(2)), track('c', clip(3))];
  page.transport.setTracks(tracks);
  page.transport.play(PLAYED_FROM);
  if (start !== 'play') page.advanceTo(0.5);
  if (start === 'seek') page.transport.seek(PLAYED_FROM);
  const from = page.context.currentTime;
  const heardFrom: { readonly at: number; readonly clips: number[] }[] = [
    { at: 0, clips: clipsIn(tracks) },
  ];
  const begins = (start ? from : 0) + startLead({});
  let edits = 0;
  const edit = ({ next, tell }: Edit) => {
    const before = tracks;
    tracks = next(before, ++edits);
    // The call gets the same time: it is given out again while it is far enough ahead.
    const at = clipHandoverTime(page.context as unknown as AudioContext);
    tell(page.transport, tracks, before);
    heardFrom.push({ at, clips: clipsIn(tracks) });
  };
  /** Which clips sound, and whether each is at its place. */
  const heard = (time: number) => {
    const place = time < wrapsAt ? PLAYED_FROM + time - begins : LOOP_START + time - wrapsAt;
    return page.played
      .filter((p) => p.start <= time && time < p.end && p.isConnected())
      .map((p) => p.offset + time - p.start)
      .map((at) => (Math.abs((at % APART) - place) < 0.005 ? Math.floor(at / APART) : NaN))
      .sort((a, b) => a - b);
  };
  const expectHeard = (to: number) => {
    const wrong: string[] = [];
    for (let time = from + 1e-5; time < to; time += 0.0007) {
      if ([wrapsAt, begins].some((edge) => Math.abs(time - edge) < 0.0005)) continue;
      const told = heardFrom.filter(({ at }) => at <= time).pop()!;
      const clips = time < begins ? [] : told.clips;
      const sounds = heard(time);
      if (String(sounds) === String(clips)) continue;
      wrong.push(`at ${((time - from) * 1000).toFixed(1)} ms: ${sounds}, not ${clips}`);
    }
    expect(wrong, `wrap at ${wrapsIn * 1000} ms`).toEqual([]);
  };
  return { ...page, edit, expectHeard };
}

const GAPS_MS = [0, 4, 8, 12, 16, 20, 24, 28, 34, 40];
const names = Object.keys(EDITS);

describe('two edits close to each other', () => {
  it.each(names.flatMap((first) => names.map((second) => [first, second])))(
    '%s, then %s',
    (first, second) => {
      for (const gap of GAPS_MS) {
        const { edit, hold, expectHeard, context } = playing();
        edit(EDITS[first]);
        hold(gap / 1000);
        edit(EDITS[second]);
        expectHeard(context.currentTime + 0.1);
      }
    }
  );
});

describe.each(['play', 'seek'] as const)(
  'three edits right after a %s, before it is heard',
  (start) => {
    it.each(names.flatMap((first) => names.map((second) => [first, second])))(
      '%s, then %s, then all changed',
      (first, second) => {
        for (const gap of [0, 4, 7, 11, 16]) {
          const { edit, hold, stall, expectHeard, context } = playing(Infinity, start);
          edit(EDITS[first]);
          hold(gap / 1000);
          edit(EDITS[second]);
          hold(gap / 1000);
          edit(EDITS['setTracks, all changed']);
          stall(0.025);
          expectHeard(context.currentTime + 0.1);
        }
      }
    );
  }
);

describe('two edits close to each other, and to the end of a loop', () => {
  it.each(names.flatMap((first) => names.map((second) => [first, second])))(
    '%s, then %s',
    (first, second) => {
      for (const gap of [0, 8, 16, 24, 34]) {
        for (const wrapsIn of [0.005, 0.012, 0.02, 0.03, 0.04, 0.05, 0.06, 0.08]) {
          const { edit, hold, stall, expectHeard, context } = playing(wrapsIn);
          edit(EDITS[first]);
          hold(gap / 1000);
          edit(EDITS[second]);
          stall(0.025);
          expectHeard(context.currentTime + 0.1);
        }
      }
    }
  );
});

describe('two edits, the first of which takes over exactly where a loop goes back', () => {
  it.each(names.flatMap((first) => names.map((second) => [first, second])))(
    '%s, then %s',
    (first, second) => {
      for (const gap of [0, 8, 16, 24, 34]) {
        // So much later that the handover is on a tick, as the end of the loop is.
        const later = 0.8 / 1920;
        const { edit, hold, stall, expectHeard, context } = playing(0.035 + later);
        hold(later - 1e-7); // a handover is the next whole sample
        expect(clipHandoverTime(context as unknown as AudioContext)).toBeCloseTo(0.535 + later, 9);
        edit(EDITS[first]);
        hold(gap / 1000);
        edit(EDITS[second]);
        stall(0.025);
        expectHeard(context.currentTime + 0.1);
      }
    }
  );
});

describe('edits at each frame', () => {
  it.each(names.map((name) => [name]))('%s', (name) => {
    for (const every of [0.008, 0.0167, 0.02, 0.033]) {
      const { edit, stall, expectHeard, context } = playing();
      for (let i = 0; i < 20; i++) {
        edit(EDITS[name]);
        stall(every);
      }
      expectHeard(context.currentTime + 0.1);
    }
  });

  it.each(names.map((name) => [name]))('of every track, after one "%s"', (name) => {
    for (const every of [0.008, 0.0167, 0.02, 0.033]) {
      const { edit, stall, expectHeard, context } = playing();
      edit(EDITS[name]);
      for (let i = 0; i < 20; i++) {
        stall(every);
        edit(EDITS['setTracks, all changed']);
      }
      expectHeard(context.currentTime + 0.1);
    }
  });

  it('of every kind, one after the other', () => {
    for (const every of [0.008, 0.0167, 0.02, 0.033]) {
      const { edit, stall, expectHeard, context } = playing();
      for (let i = 0; i < 40; i++) {
        edit(EDITS[names[(i * 4) % names.length]]);
        stall(every);
      }
      expectHeard(context.currentTime + 0.1);
    }
  });
});
