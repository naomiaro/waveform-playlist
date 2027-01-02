import type { FakeAudioNode } from './helpers/realTone';
import './helpers/realTone';
import { describe, expect, it } from 'vitest';
import { clipHandoverTime } from '@waveform-playlist/core';
import type { ActiveSources } from '../activeSources';
import { keepLeaving, sourcesToHandover } from '../handover';
import { createToneAdapter, type ToneAdapter } from '../TonePlayoutAdapter';
import { newPage } from './helpers/song';

/**
 * Edits of a playing song that follow each other faster than one takes over from
 * the other, over real Tone.js. An edit is heard from its handover on, so at each
 * moment what sounds is the list of the last edit whose handover has come: all of
 * it, and nothing twice.
 */

/** Far enough apart that a place in the audio names its clip. */
const APART = 1000;
const audioBuffer = { duration: 1e6, numberOfChannels: 1, sampleRate: 48000 } as AudioBuffer;

/** A clip that plays the audio of its own place. Another gain makes it another sound. */
const clip = (name: number) => ({
  id: `clip ${name}`,
  name: '',
  start: 0,
  duration: 18,
  offset: name * APART,
  sourceDuration: 1e6,
  gain: 1,
  audioBuffer,
});
const track = (id: string, ...clips: ReturnType<typeof clip>[]) => ({
  id,
  name: id,
  kind: 'audio' as const,
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
  clips,
});

type Tracks = readonly ReturnType<typeof track>[];
interface Edit {
  /** What the list is after it. `n` makes each one another. */
  readonly next: (tracks: Tracks, n: number) => Tracks;
  readonly tell: (adapter: ToneAdapter, next: Tracks, before: Tracks) => void;
}

const quieter = (tracks: Tracks, n: number): Tracks =>
  tracks.map((t) => ({ ...t, clips: t.clips.map((c) => ({ ...c, gain: 1 - 0.001 * n })) }));
/** The first clip of `a`, or of `b` when `a` has none, goes to the other. */
const moved = (tracks: Tracks): Tracks => {
  const [from, to] = tracks.find((t) => t.id === 'a')?.clips.length ? ['a', 'b'] : ['b', 'a'];
  const [first, ...rest] = tracks.find((t) => t.id === from)?.clips ?? [];
  return tracks.map((t) => {
    if (t.id === from) return { ...t, clips: rest };
    return t.id === to ? { ...t, clips: [...t.clips, first] } : t;
  });
};
const setAll: Edit['tell'] = (adapter, next) => adapter.setTracks(next);
const updateEach: Edit['tell'] = (adapter, next, before) => {
  for (const t of next) if (!before.includes(t)) adapter.updateTrack!(t.id, t);
};

const EDITS: Readonly<Record<string, Edit>> = {
  'setTracks, all changed': { next: quieter, tell: setAll },
  'setTracks, all the same': { next: (tracks) => tracks.map((t) => ({ ...t })), tell: setAll },
  'setTracks, a clip moved': { next: moved, tell: setAll },
  'setTracks, a clip gone': {
    next: (tracks) => tracks.map((t) => (t.id === 'c' ? { ...t, clips: [] } : t)),
    tell: setAll,
  },
  'updateTrack, changed': {
    next: (tracks, n) => [...quieter(tracks.slice(0, 1), n), ...tracks.slice(1)],
    tell: updateEach,
  },
  'updateTrack, a clip moved': { next: moved, tell: updateEach },
  addTrack: {
    next: (tracks, n) => [...tracks, track(`new ${n}`, clip(10 + n))],
    tell: (adapter, next) => adapter.addTrack!(next[next.length - 1]),
  },
  removeTrack: {
    next: (tracks) => tracks.filter((t) => t.id !== 'c'),
    tell: (adapter) => adapter.removeTrack!('c'),
  },
};

const clipsIn = (tracks: Tracks) =>
  tracks.flatMap((t) => t.clips.map((c) => c.offset / APART)).sort((a, b) => a - b);
const leadsOut = (node: unknown, seen = new Set<unknown>()): boolean => {
  const { outputs, context } = node as (typeof FakeAudioNode)['prototype'];
  if (node === context.destination) return true;
  seen.add(node);
  return [...outputs].some((next) => !seen.has(next) && leadsOut(next, seen));
};

const LOOP_START = 0.2;

/** Plays three tracks, and compares what sounds with what the edits say. `wrapsIn`:
 *  a loop goes back to its start so long after the first edit. */
async function playing(wrapsIn = Infinity) {
  const { raw, advance } = await newPage();
  const adapter = createToneAdapter();
  await adapter.init();
  let tracks: Tracks = [track('a', clip(1)), track('b', clip(2)), track('c', clip(3))];
  adapter.setTracks(tracks);
  const from = raw.currentTime + 0.5;
  const zero = raw.currentTime + 0.1; // Tone's own lookahead
  const wrapsAt = from + wrapsIn;
  if (wrapsIn < Infinity) adapter.setLoop(true, LOOP_START, wrapsAt - zero);
  adapter.play(0);
  advance(0.5);
  const heardFrom = [{ at: 0, clips: clipsIn(tracks) }];
  let edits = 0;
  const edit = ({ next, tell }: Edit) => {
    const before = tracks;
    tracks = next(before, ++edits);
    // The call gets the same time: it is given out again while it is far enough ahead.
    const at = clipHandoverTime(raw);
    tell(adapter, tracks, before);
    heardFrom.push({ at, clips: clipsIn(tracks) });
  };
  /** Time passes, and no tick of Tone's clock has come yet. */
  const hold = (seconds: number) => void (raw.currentTime += seconds);
  /**
   * With a loop, an edit that is not heard yet when it goes back can be heard from
   * there. What both lists have sounds once all the same, at its place.
   */
  const expectHeard = () => {
    const to = raw.currentTime + 0.1;
    advance(0.1);
    const played = raw.sources
      .filter(({ gain }) => leadsOut(gain))
      .map(({ when, startedAt, offset, duration, stop }) => {
        const start = Math.max(when, startedAt);
        return { start, offset, end: Math.min(stop, start + duration) };
      });
    for (let time = from + 1e-5; time < to; time += 0.0009) {
      if (Math.abs(time - wrapsAt) < 0.0005) continue;
      const at = `at ${((time - from) * 1000).toFixed(1)} ms, wrap at ${wrapsIn * 1000} ms`;
      const last = heardFrom.filter((list) => list.at <= time).length - 1;
      const may = time < wrapsAt ? [heardFrom[last]] : heardFrom.slice(last);
      const sounding = played.filter(({ start, end }) => start <= time && time < end);
      const places = sounding.map(({ start, offset }) => offset + time - start);
      const names = places.map((place) => Math.floor(place / APART));
      const always = [1, 2, 3].filter((name) => may.every(({ clips }) => clips.includes(name)));
      expect(names, at).toEqual(expect.arrayContaining(always));
      expect(new Set(names).size, `${at}, twice: ${names}`).toBe(names.length);
      expect(
        may.flatMap(({ clips }) => clips),
        at
      ).toEqual(expect.arrayContaining(names));
      const wanted = time < wrapsAt ? time - zero : LOOP_START + time - wrapsAt;
      for (const place of places) expect(place % APART, at).toBeCloseTo(wanted, 3);
    }
    adapter.dispose();
  };
  return { edit, hold, advance, expectHeard };
}

const names = Object.keys(EDITS);
const pairs = names.flatMap((first) => names.map((second) => [first, second]));

describe('two edits close to each other', () => {
  it.each(pairs)('%s, then %s', async (first, second) => {
    for (const gap of [0, 4, 8, 12, 16, 20, 24, 28, 34, 40]) {
      const { edit, hold, expectHeard } = await playing();
      edit(EDITS[first]);
      hold(gap / 1000);
      edit(EDITS[second]);
      expectHeard();
    }
  });

  it.each(pairs)('and to the end of a loop: %s, then %s', async (first, second) => {
    for (const gap of [0, 8, 16, 24, 34]) {
      for (const wrapsIn of [0.005, 0.02, 0.035, 0.04, 0.06]) {
        const { edit, hold, expectHeard } = await playing(wrapsIn);
        edit(EDITS[first]);
        hold(gap / 1000);
        edit(EDITS[second]);
        expectHeard();
      }
    }
  });
});

describe('edits at each frame for a second', () => {
  const kinds: [string, readonly string[]][] = [
    ...names.map((name): [string, string[]] => [name, [name]]),
    ['of every kind', names.map((_, i) => names[(i * 3) % names.length])],
  ];
  it.each(kinds)('%s', async (_, kind) => {
    for (const every of [0.008, 0.0167, 0.02, 0.033]) {
      const { edit, advance, expectHeard } = await playing();
      for (let i = 0; i * every < 1; i++) {
        edit(EDITS[kind[i % kind.length]]);
        advance(every);
      }
      expectHeard();
    }
  });
});

it('the sources of a clip that is gone are let go once they have ended', async () => {
  await newPage();
  const times = { startsAt: 1, elapsed: 0, stopsAt: 2 };
  const clipWith = (size: number) =>
    ({ size, timesToHandover: [times] }) as unknown as ActiveSources;
  const first = { ...clipWith(1) } as { size: number };
  keepLeaving(first as ActiveSources);
  keepLeaving(clipWith(1));
  expect(sourcesToHandover()).toHaveLength(2);
  first.size = 0;
  keepLeaving(clipWith(1));
  expect(sourcesToHandover()).toHaveLength(2);
});
