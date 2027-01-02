import type { FakeAudioNode } from './helpers/realTone';
import './helpers/realTone';
import { describe, expect, it } from 'vitest';
import { clipHandoverTime, type AudioClip, type ClipTrack } from '@waveform-playlist/core';
import { createArrangement, EditorEngine } from '@waveform-playlist/engine';
import { createToneAdapter } from '../TonePlayoutAdapter';
import { newPage } from './helpers/song';

/**
 * Edits that follow each other faster than one takes over from the other, as the
 * transport's `transport-quick-edits.test.ts` has them: at each moment what
 * sounds is the list of the last edit whose handover has come, all of it and
 * nothing twice. Real Tone.js, whose play begins its lookahead after the call.
 */
const LOOKAHEAD = 0.1;
/** Far enough apart that a place in the audio names its clip. */
const APART = 1000;
const LENGTH = 1000 * APART;
const LOOP_START = 0.2;
/** Inside every clip. */
const PLAYED_FROM = 0.1;

type Tracks = readonly ClipTrack[];
const clip = (name: number): AudioClip =>
  ({
    id: `clip ${name}`,
    start: 0,
    offset: name * APART,
    duration: 50,
    sourceDuration: LENGTH,
    gain: 1,
    audioBuffer: { duration: LENGTH, numberOfChannels: 1, sampleRate: 48000 },
  }) as unknown as AudioClip;
const track = (id: string, ...clips: AudioClip[]): ClipTrack => ({
  id,
  name: id,
  kind: 'audio',
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
  clips,
});

/** A track under another id keeps the name before the slash. */
const nameOf = ({ id }: ClipTrack) => id.split('/')[0];
const underNewId = (t: ClipTrack, n: number): ClipTrack => ({ ...t, id: `${nameOf(t)}/${n}` });
const clipsIn = (tracks: Tracks) =>
  tracks
    .flatMap((t) => (t.clips as AudioClip[]).map((c) => c.offset / APART))
    .sort((a, b) => a - b);

/** What the list is after an edit. `n` makes each one another. */
const EDITS: Readonly<Record<string, (tracks: Tracks, n: number) => Tracks>> = {
  'all changed': (tracks, n) =>
    tracks.map((t) => ({
      ...t,
      clips: (t.clips as AudioClip[]).map((c) => ({ ...c, gain: 1 - 0.001 * n })),
    })),
  'a clip moved': (tracks) => {
    const clipsOf = (name: string) => tracks.find((t) => nameOf(t) === name)?.clips ?? [];
    const [from, to] = clipsOf('a').length > 0 ? ['a', 'empty'] : ['empty', 'a'];
    const clips = clipsOf(from) as AudioClip[];
    return tracks.map((t) => {
      if (nameOf(t) === from) return { ...t, clips: [] };
      return nameOf(t) === to ? { ...t, clips } : t;
    });
  },
  'a clip gone': (tracks) => tracks.map((t) => (nameOf(t) === 'c' ? { ...t, clips: [] } : t)),
  'a track comes in': (tracks, n) => [...tracks, track(`new ${n}`, clip(10 + n))],
  // With none under its old id it would be another song.
  'all but one under a new id': (tracks, n) =>
    tracks.map((t) => (nameOf(t) === 'b' ? t : underNewId(t, n))),
  'one under a new id': ([first, ...rest], n) => [underNewId(first, n), ...rest],
  'a track goes': (tracks) => tracks.filter((t) => nameOf(t) !== 'c'),
};
const names = Object.keys(EDITS);
const pairs = names.flatMap((first) => names.map((second) => [first, second]));

function randomFrom(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
}

type Way = 'arrangement.setTracks()' | "the adapter's calls";
type Start = 'play' | 'seek' | undefined;

/** Plays three tracks with a clip and one without. `wrapsIn`: a loop goes back so long after the first edit.
 *  `start`: the edits follow a play or a seek at once, before it is heard. */
async function playing(way: Way, wrapsIn = Infinity, start?: Start) {
  const page = await newPage();
  const { raw } = page;
  const adapter = createToneAdapter();
  await adapter.init();
  let tracks: Tracks = [
    track('a', clip(1)),
    track('b', clip(2)),
    track('c', clip(3)),
    track('empty'),
  ];
  const arrangement = createArrangement({ tracks });
  const engine = new EditorEngine({ adapter, arrangement });
  const wrapsAt = raw.currentTime + 0.5 + wrapsIn;
  const loopEnd = PLAYED_FROM + 0.5 + wrapsIn - LOOKAHEAD;
  if (wrapsIn < Infinity) adapter.setLoop(true, LOOP_START, loopEnd);
  adapter.play(PLAYED_FROM);
  if (start !== 'play') page.advance(0.5);
  if (start === 'seek') adapter.seek(PLAYED_FROM);
  const from = raw.currentTime;
  const begins = (start ? from : from - 0.5) + LOOKAHEAD;
  const heardFrom = [{ at: 0, clips: clipsIn(tracks) }];
  let edits = 0;
  const edit = (name: string) => {
    const before = tracks;
    tracks = EDITS[name](before, ++edits);
    // The edit gets the same time: it is given out again while it is far enough ahead.
    const at = clipHandoverTime(raw as unknown as AudioContext);
    if (way === 'arrangement.setTracks()') arrangement.setTracks(tracks);
    else {
      const ids = tracks.map(({ id }) => id);
      for (const { id } of before) if (!ids.includes(id)) adapter.removeTrack!(id);
      for (const next of tracks) {
        const was = before.find(({ id }) => id === next.id);
        if (!was) adapter.addTrack!(next);
        else if (was !== next) adapter.updateTrack!(next.id, next);
      }
    }
    heardFrom.push({ at, clips: clipsIn(tracks) });
  };
  const isConnected = (node: unknown, seen = new Set<unknown>()): boolean => {
    const { outputs, context } = node as (typeof FakeAudioNode)['prototype'];
    if (node === context.destination) return true;
    seen.add(node);
    return [...outputs].some((next) => !seen.has(next) && isConnected(next, seen));
  };
  /** Which clips sound, and whether each is at its place. */
  const heard = (time: number) => {
    const place =
      time < wrapsAt
        ? PLAYED_FROM + time - begins
        : LOOP_START + ((time - wrapsAt) % (loopEnd - LOOP_START));
    return raw.sources
      .map((source) => ({ ...source, starts: Math.max(source.when, source.startedAt) }))
      .filter(({ starts, stop, gain }) => starts <= time && time < stop && isConnected(gain))
      .map(({ starts, offset }) => offset + time - starts)
      .map((at) => (Math.abs((at % APART) - place) < 0.002 ? Math.floor(at / APART) : NaN))
      .sort((a, b) => a - b);
  };
  const expectHeard = (to: number) => {
    const wrong: string[] = [];
    for (let time = from + 1e-5; time < to; time += 0.0011) {
      const nextWrap = wrapsAt + loopEnd - LOOP_START;
      if ([wrapsAt, nextWrap, begins].some((edge) => Math.abs(time - edge) < 0.0005)) continue;
      const told = heardFrom.filter(({ at }) => at <= time).pop()!;
      const clips = time < begins ? [] : told.clips;
      const sounds = heard(time);
      if (String(sounds) === String(clips)) continue;
      wrong.push(`at ${((time - from) * 1000).toFixed(1)} ms: ${sounds}, not ${clips}`);
    }
    engine.dispose();
    expect(wrong, `wrap at ${wrapsIn * 1000} ms`).toEqual([]);
  };
  return { ...page, edit, expectHeard };
}

describe.each<[Way]>([['arrangement.setTracks()'], ["the adapter's calls"]])(
  'edits close to each other, by %s',
  (way) => {
    it.each(pairs)('%s, then %s', async (first, second) => {
      for (const gap of [0, 0.008, 0.016, 0.024, 0.034]) {
        const { raw, advance, edit, expectHeard } = await playing(way);
        edit(first);
        advance(gap);
        edit(second);
        expectHeard(raw.currentTime + 0.06);
      }
    });

    it.each(pairs)('near the end of a loop: %s, then %s', async (first, second) => {
      for (const gap of [0, 0.016, 0.03]) {
        for (const wrapsIn of [0.005, 0.02, 0.034, 0.05, 0.06]) {
          const { raw, advance, edit, expectHeard } = await playing(way, wrapsIn);
          edit(first);
          advance(gap);
          edit(second);
          advance(0.05);
          expectHeard(raw.currentTime + 0.06);
        }
      }
    });

    it.each(names)('each 16 ms: %s, and then all changed', async (name) => {
      for (const start of [undefined, 'play', 'seek'] as const) {
        const { raw, advance, edit, expectHeard } = await playing(way, Infinity, start);
        edit(name);
        for (let i = 0; i < 15; i++) {
          advance(0.016);
          edit('all changed');
        }
        expectHeard(raw.currentTime + 0.1);
      }
    });

    it('of every kind, one after the other', async () => {
      for (const every of [0.008, 0.0167, 0.033]) {
        const { raw, advance, edit, expectHeard } = await playing(way);
        for (let i = 0; i < 28; i++) {
          edit(names[(i * 3) % names.length]);
          advance(every);
        }
        expectHeard(raw.currentTime + 0.1);
      }
    });

    it('of any kind, at any time, in a loop of any length', { timeout: 30000 }, async () => {
      for (let seed = 1; seed <= 150; seed++) {
        const random = randomFrom(seed);
        const start = ([undefined, 'play', 'seek'] as const)[Math.floor(random() * 3)];
        // A play from the start is heard before the loop goes back.
        const wrapsIn = start || random() < 0.3 ? Infinity : 0.001 + random() * 0.15;
        const { raw, advance, edit, expectHeard } = await playing(way, wrapsIn, start);
        for (let i = 0; i < 12; i++) {
          edit(names[Math.floor(random() * names.length)]);
          if (random() < 0.8) advance(random() * 0.036);
        }
        expectHeard(raw.currentTime + 0.06);
      }
    });
  }
);
