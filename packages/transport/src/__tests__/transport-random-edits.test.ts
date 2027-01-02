import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudioClip } from '@waveform-playlist/core';
import { startLead } from '../core/start-lead';
import { RATE, setUp, trackWithClip, type Played } from './helpers/playing';

/**
 * Edits in any order, at any time, over loops of any length: a handover after
 * the last one, what sounds is what the track holds at the position. Some of
 * the plays have an end, which is moved as they go: they end there, and a loop
 * that ends before it goes on.
 */

const LONG = 100000;
const buffer = { duration: LONG, length: LONG * RATE, sampleRate: RATE, numberOfChannels: 1 };
const HANDOVER = 0.037;
/** From a play to its first sound, which begins on the tick nearest to the position. */
const LEAD = startLead({});
/** Closer than this to an edge, a rounding decides which side sounds. */
const EDGE = 0.002;
const SEEDS = 150;
/** A slow machine takes some seconds for them. */
const TIME_LIMIT_MS = 30000;

function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Clips whose places in the buffer do not meet, so that a place names its clip. */
function clipMaker() {
  let made = 0;
  return (start: number, duration: number): AudioClip => {
    const id = made++;
    return {
      id: `c${id}`,
      start,
      offset: 100 + 50 * id,
      duration,
      sourceDuration: LONG,
      gain: 1,
      audioBuffer: buffer,
    } as unknown as AudioClip;
  };
}

type Clips = readonly AudioClip[];

function randomEdit(
  random: () => number,
  clips: Clips,
  position: number,
  make: ReturnType<typeof clipMaker>
): Clips {
  const kind = Math.floor(random() * 7);
  const one = clips[Math.floor(random() * clips.length)];
  if (kind === 0 || !one) {
    return [...clips, make(Math.max(0, position - 1 + random() * 2), 0.1 + random() * 2)];
  }
  const change = (...into: Clips) => clips.flatMap((clip) => (clip === one ? into : [clip]));
  const { start, offset, duration } = one;
  if (kind === 1) return change();
  if (kind === 2) return change({ ...one, start: Math.max(0, start + random() - 0.5) });
  if (kind === 3) {
    const by = Math.min(0.5, duration / 2) * random();
    return change({ ...one, start: start + by, offset: offset + by, duration: duration - by });
  }
  if (kind === 4) return change({ ...one, duration: Math.max(0.05, duration + random() - 0.5) });
  if (kind === 5) {
    const at = position + 0.01 - start;
    if (at < 0.02 || at > duration - 0.02) return clips;
    const { id } = make(0, 0);
    const right = { ...one, id, start: start + at, offset: offset + at, duration: duration - at };
    return change({ ...one, duration: at }, right);
  }
  return change({ ...one, name: `renamed at ${position}` });
}

const byPlace = (places: number[]) => [...places].sort((a, b) => a - b);

const placesHeard = (played: readonly Played[], now: number) =>
  byPlace(played.filter((p) => p.start <= now && now < p.end).map((p) => p.offset + now - p.start));

const placesWanted = (clips: Clips, position: number) =>
  byPlace(
    clips
      .filter((c) => c.start <= position && position < c.start + c.duration)
      .map((c) => c.offset + position - c.start)
  ).map((place) => expect.closeTo(place, 2));

/** Returns how often what sounds was compared with the track. */
function playAndEdit(seed: number, isFresh: boolean): number {
  const random = randomFrom(seed);
  const make = clipMaker();
  const { transport, played, stall, hold } = setUp(0);
  const deliver = (list: Clips) => (isFresh ? list.map((clip) => ({ ...clip })) : list);
  const trackOf = (list: Clips) => ({ ...trackWithClip(0, 1), clips: [...list] });
  let clips: Clips = Array.from({ length: 1 + Math.floor(random() * 4) }, () =>
    make(random() * 5, 0.1 + random() * 3)
  );
  let loopEnds: number[] = [];
  transport.setTracks([trackOf(clips)]);
  if (random() < 0.6) {
    const start = 1 + random() * 2;
    const end = start + (random() < 0.3 ? 0.03 + random() * 0.2 : 0.2 + random());
    transport.setLoopSeconds(true, start, end);
    loopEnds = [start, end];
  }
  const from = random() * 3;
  const randomEnd = (position: number) => {
    const kind = random();
    if (kind < 0.3) return undefined;
    // The end of the loop, for a play of its range.
    if (kind < 0.5 && loopEnds[1] > position + 0.005) return loopEnds[1];
    return position + 0.005 + random();
  };
  let playEnd = random() < 0.5 ? undefined : randomEnd(from + 0.1);
  transport.play(from, playEnd);
  let now = 0;
  let before = from;
  let editedAt = 0;
  let checks = 0;
  for (let step = 0; step < 60; step++) {
    const isTick = random() < 0.5;
    const by = isTick ? 0.025 : random() * 0.012;
    (isTick ? stall : hold)(by);
    now += by;
    if (!transport.isPlaying()) {
      expect(before + by, `seed ${seed}, ended at ${now} s`).toBeGreaterThan(playEnd! - EDGE);
      expect(placesHeard(played, now)).toEqual([]);
      return checks;
    }
    const position = transport.getCurrentTime();
    const [, loopEnd = Infinity] = loopEnds;
    const isLooping = playEnd === undefined || playEnd > loopEnd + EDGE;
    if (isLooping && before < loopEnd - EDGE) {
      expect(position, `seed ${seed}, loop at ${now} s`).toBeLessThan(loopEnd + EDGE);
    }
    if (random() < 0.45) {
      clips = deliver(randomEdit(random, clips, position, make));
      if (random() < 0.2) transport.setTracks([trackOf(clips)]);
      else transport.updateTrack('track', trackOf(clips));
      editedAt = now;
    }
    if (random() < 0.1) {
      const start = Math.max(0, position - random());
      const end = position + 0.005 + random() * 0.5;
      const isOn = random() < 0.7;
      transport.setLoopSeconds(isOn, start, end);
      loopEnds = isOn ? [start, end] : [];
      // Close to a wrap all begins again, as far ahead as a play.
      editedAt = now + LEAD;
    }
    if (random() < 0.06) {
      const hasEnded = playEnd !== undefined && playEnd <= position;
      const next = randomEnd(position);
      transport.setPlayEnd(next);
      // A play that has come to its end is not made longer.
      if (hasEnded) expect(transport.isPlaying(), `seed ${seed}, ${now} s`).toBe(false);
      else playEnd = next;
    }
    before = position;
    // The play is over, and the next tick says so.
    if (playEnd !== undefined && position > playEnd - EDGE) continue;
    const edges = [...loopEnds, ...clips.flatMap((c) => [c.start, c.start + c.duration])];
    if (now < LEAD - EDGE)
      expect([position, placesHeard(played, now)]).toEqual([expect.closeTo(from, 9), []]);
    if (now < LEAD + EDGE || now - editedAt < HANDOVER) continue;
    if (edges.some((edge) => Math.abs(edge - position) < EDGE)) continue;
    checks++;
    expect(placesHeard(played, now), `seed ${seed}, ${now} s`).toEqual(
      placesWanted(clips, position)
    );
  }
  transport.stop();
  return checks;
}

describe('Transport: many edits of a track that plays', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['the clips it leaves are the same objects', false],
    ['every clip is a new object', true],
  ])('leave what the track holds: %s', { timeout: TIME_LIMIT_MS }, (_, isFresh) => {
    let checks = 0;
    for (let seed = 1; seed <= SEEDS; seed++) checks += playAndEdit(seed, isFresh);
    expect(checks).toBeGreaterThan(600);
  });
});
