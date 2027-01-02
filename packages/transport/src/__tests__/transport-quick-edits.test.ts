import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clipHandoverTime, type AudioClip, type ClipTrack } from '@waveform-playlist/core';
import type { Transport } from '../transport';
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

/** Plays three tracks, and compares what sounds with what the edits say. */
function playing() {
  const page = setUp(0);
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
