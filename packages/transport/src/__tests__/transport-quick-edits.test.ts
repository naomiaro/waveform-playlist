import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clipHandoverTime, type AudioClip, type ClipTrack } from '@waveform-playlist/core';
import type { Transport } from '../transport';
import { startLead } from '../core/start-lead';
import { RATE, setUp, trackWithClip } from './helpers/playing';

/**
 * Edits that follow each other faster than one takes over from the other. An
 * edit is heard from its handover on, so at each moment what sounds is the list
 * of the last edit whose handover has come: all of it, and nothing twice.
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
/** The first clip of `a`, or of `b` when `a` has none, goes to the other. */
const moved = (tracks: Tracks): Tracks => {
  const clipsOf = (id: string) => tracks.find((t) => t.id === id)?.clips ?? [];
  const [from, to] = clipsOf('a').length > 0 ? ['a', 'b'] : ['b', 'a'];
  const [first, ...rest] = clipsOf(from);
  return tracks.map((t) => {
    if (t.id === from) return { ...t, clips: rest };
    return t.id === to ? { ...t, clips: [...t.clips, first] } : t;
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
    next: (tracks) => tracks.map((t) => (t.id === 'c' ? { ...t, clips: [] } : t)) as Tracks,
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
  removeTrack: {
    next: (tracks) => tracks.filter((t) => t.id !== 'c'),
    tell: (transport) => transport.removeTrack('c'),
  },
};

const clipsIn = (tracks: Tracks) =>
  tracks.flatMap((t) => t.clips.map((c) => Math.floor(c.offset / APART))).sort((a, b) => a - b);

const LOOP_START = 0.2;

/** Plays three tracks, and compares what sounds with what the edits say. `wrapsIn`:
 *  a loop goes back to its start so long after the first edit. */
function playing(wrapsIn = Infinity) {
  const page = setUp(0);
  const wrapsAt = 0.5 + wrapsIn;
  if (wrapsIn < Infinity) {
    page.transport.setLoopSeconds(true, LOOP_START, wrapsAt - startLead({}));
  }
  let tracks: Tracks = [track('a', clip(1)), track('b', clip(2)), track('c', clip(3))];
  page.transport.setTracks(tracks);
  page.transport.play(0);
  page.advanceTo(0.5);
  const from = page.context.currentTime;
  const heardFrom: { readonly at: number; readonly clips: number[] }[] = [
    { at: 0, clips: clipsIn(tracks) },
  ];
  let edits = 0;
  const edit = ({ next, tell }: Edit) => {
    const before = tracks;
    tracks = next(before, ++edits);
    // The call gets the same time: it is given out again while it is far enough ahead.
    const at = clipHandoverTime(page.context as unknown as AudioContext);
    tell(page.transport, tracks, before);
    heardFrom.push({ at, clips: clipsIn(tracks) });
  };
  const heard = (time: number) =>
    page.played
      .filter((p) => p.start <= time && time < p.end && p.isConnected())
      .map((p) => Math.floor((p.offset + time - p.start) / APART))
      .sort((a, b) => a - b);
  /** One that is not yet heard when the next edit comes can wait for that one's handover. */
  const isNew = (name: number) => name > 10;
  const expectHeard = (to: number) => {
    for (let time = from + 1e-5; time < to; time += 0.0007) {
      const { clips } = heardFrom.filter(({ at }) => at <= time).pop()!;
      const sounds = heard(time);
      const at = `at ${((time - from) * 1000).toFixed(1)} ms`;
      expect(
        sounds.filter((name) => !isNew(name)),
        at
      ).toEqual(clips.filter((name) => !isNew(name)));
      expect(new Set(sounds).size, `${at}, twice`).toBe(sounds.length);
      expect(clips, at).toEqual(expect.arrayContaining(sounds));
    }
    expect(heard(to)).toEqual(clipsIn(tracks));
  };
  /**
   * With a loop: an edit that is not heard yet when the loop goes back can be heard
   * from there. What both lists have sounds once all the same, at its place.
   */
  const expectHeardInLoop = (to: number) => {
    for (let time = from + 1e-5; time < to; time += 0.0007) {
      if (Math.abs(time - wrapsAt) < 0.0005) continue;
      const was = heardFrom.filter(({ at }) => at <= time).length - 1;
      const may = time < wrapsAt ? [heardFrom[was]] : heardFrom.slice(was);
      const sounds = heard(time);
      const at = `at ${((time - from) * 1000).toFixed(1)} ms, wrap at ${wrapsIn * 1000} ms`;
      const always = [1, 2, 3].filter((name) => may.every(({ clips }) => clips.includes(name)));
      expect(sounds, at).toEqual(expect.arrayContaining(always));
      expect(new Set(sounds).size, `${at}, twice: ${sounds}`).toBe(sounds.length);
      expect(
        may.flatMap(({ clips }) => clips),
        at
      ).toEqual(expect.arrayContaining(sounds));
      const place = time < wrapsAt ? time - startLead({}) : LOOP_START + time - wrapsAt;
      for (const p of page.played.filter((p) => p.start <= time && time < p.end)) {
        if (p.isConnected()) expect((p.offset + time - p.start) % APART, at).toBeCloseTo(place, 2);
      }
    }
  };
  return { ...page, edit, expectHeard, expectHeardInLoop };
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

describe('two edits close to each other, and to the end of a loop', () => {
  it.each(names.flatMap((first) => names.map((second) => [first, second])))(
    '%s, then %s',
    (first, second) => {
      for (const gap of [0, 8, 16, 24, 34]) {
        for (const wrapsIn of [0.005, 0.012, 0.02, 0.03, 0.04, 0.05, 0.06, 0.08]) {
          const { edit, hold, stall, expectHeardInLoop, context } = playing(wrapsIn);
          edit(EDITS[first]);
          hold(gap / 1000);
          edit(EDITS[second]);
          stall(0.025);
          expectHeardInLoop(context.currentTime + 0.1);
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
        const { edit, hold, stall, expectHeardInLoop, context } = playing(0.035 + later);
        hold(later - 1e-7); // a handover is the next whole sample
        expect(clipHandoverTime(context as unknown as AudioContext)).toBeCloseTo(0.535 + later, 9);
        edit(EDITS[first]);
        hold(gap / 1000);
        edit(EDITS[second]);
        stall(0.025);
        expectHeardInLoop(context.currentTime + 0.1);
      }
    }
  );
});

describe('edits at each frame for a second', () => {
  it.each(names.map((name) => [name]))('%s', (name) => {
    for (const every of [0.008, 0.0167, 0.02, 0.033]) {
      const { edit, stall, expectHeard, context } = playing();
      for (let i = 0; i * every < 1; i++) {
        edit(EDITS[name]);
        stall(every);
      }
      expectHeard(context.currentTime + 0.1);
    }
  });

  it('of every kind, one after the other', () => {
    for (const every of [0.008, 0.0167, 0.02, 0.033]) {
      const { edit, stall, expectHeard, context } = playing();
      for (let i = 0; i * every < 1; i++) {
        edit(EDITS[names[(i * 3) % names.length]]);
        stall(every);
      }
      expectHeard(context.currentTime + 0.1);
    }
  });
});
