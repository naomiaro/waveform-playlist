import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clipHandoverTime, type AudioClip, type ClipTrack } from '@waveform-playlist/core';
import { startLead } from '../core/start-lead';
import { RATE, setUp, trackWithClip, type Played } from './helpers/playing';

/**
 * Edits of two tracks in any order, at any time, over loops of any length: what
 * sounds is what the tracks hold at the position, and until an edit takes over
 * what they held before it. Some of the plays have an end, which is moved as
 * they go: they end there, and a loop that ends before it goes on. The tempo
 * changes, which moves the loop. In some of them the metronome clicks.
 */

const LONG = 100000;
const buffer = { duration: LONG, length: LONG * RATE, sampleRate: RATE, numberOfChannels: 1 };
/** An edit takes over at most this much later. */
const HANDOVER = 0.037;
/** From a play to its first sound, which begins on the tick nearest to the position. */
const LEAD = startLead({});
/** Closer than this to an edge, a rounding decides which side sounds. */
const EDGE = 0.002;
const STEPS = 60;
/** How long a click sounds. */
const CLICK = 0.04;
const SEEDS = 1000;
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
type Lists = readonly [Clips, Clips];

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

/** Takes a clip of one track to the other. */
function moveClip(random: () => number, [a, b]: Lists): Lists {
  const isFromA = random() < 0.5;
  const from = isFromA ? a : b;
  const one = from[Math.floor(random() * from.length)];
  const rest = from.filter((clip) => clip !== one);
  const to = [...(isFromA ? b : a), ...(one ? [one] : [])];
  return isFromA ? [rest, to] : [to, rest];
}

const isClick = ({ offset }: Played) => offset === undefined;
const heardNow = (played: readonly Played[], now: number) =>
  played.filter((p) => p.start <= now && now < p.end);
const byPlace = (places: number[]) => [...places].sort((a, b) => a - b);
const placesHeard = (played: readonly Played[], now: number) =>
  byPlace(
    heardNow(played, now)
      .filter((p) => !isClick(p))
      .map((p) => p.offset + now - p.start)
  );

const placeIn = (clip: AudioClip, position: number) => clip.offset + position - clip.start;
const placesWanted = (clips: Clips, position: number) =>
  byPlace(
    clips
      .filter((c) => c.start <= position && position < c.start + c.duration)
      .map((c) => placeIn(c, position))
  ).map((place) => expect.closeTo(place, 2));

const near = (a: number, b: number, by: number) => Math.abs(a - b) < by;

/** Returns how often what sounds was compared with the tracks. */
function playAndEdit(seed: number, isFresh: boolean): number {
  const random = randomFrom(seed);
  const make = clipMaker();
  const { context, transport, played, stall, hold } = setUp(0);
  const deliver = (list: Clips) => (isFresh ? list.map((clip) => ({ ...clip })) : list);
  const tracksOf = (lists: Lists): ClipTrack[] =>
    lists.map((clips, i) => ({ ...trackWithClip(0, 1), id: 'ab'[i], clips: [...clips] }));
  const randomClips = () =>
    Array.from({ length: 1 + Math.floor(random() * 2) }, () =>
      make(random() * 5, 0.1 + random() * 3)
    );
  let lists: Lists = [randomClips(), randomClips()];
  let loopEnds: number[] = [];
  let bpm = 120;
  const randomPlace = (place: number) =>
    random() < 0.3 ? (Math.ceil((place * bpm) / 60 + 0.01) * 60) / bpm : place;
  const setLoop = (isOn: boolean, start: number, end: number) => {
    transport.setLoopSeconds(isOn, start, end);
    loopEnds = isOn ? [start, end] : [];
  };
  transport.setTracks(tracksOf(lists));
  const hasClicks = random() < 0.5;
  transport.setMetronomeEnabled(hasClicks);
  if (random() < 0.6) {
    const start = 1 + random() * 2;
    setLoop(true, start, start + (random() < 0.3 ? 0.03 + random() * 0.2 : 0.2 + random()));
  }
  const from = random() * 3;
  const randomEnd = (position: number) => {
    const kind = random();
    if (kind < 0.3) return undefined;
    // The end of the loop, for a play of its range.
    if (kind < 0.5 && loopEnds[1] > position + 0.005) return loopEnds[1];
    return randomPlace(position + 0.005 + random());
  };
  let playEnd = random() < 0.5 ? undefined : randomEnd(from + 0.1);
  transport.play(from, playEnd);
  let now = 0;
  let before = from;
  /** What is heard from when on; the last one is how the tracks are. */
  let heardFrom = [{ at: 0, lists }];
  /** Clips an edit has put at the position. One that is edited again before it
   *  is heard waits for that edit too. */
  let waiting = new Set<string>();
  /** All may begin again until then. */
  let quietUntil = LEAD + EDGE;
  /** Clicks that are scheduled keep the time of the old tempo, and of the old loop. */
  let clicksFrom = 0.25;
  let checks = 0;
  const say = (what: string) => `seed ${seed}, ${what} at ${now} s`;
  const isLoopingFrom = (position: number) => {
    const [, loopEnd = -Infinity] = loopEnds;
    return position < loopEnd - EDGE && (playEnd === undefined || playEnd > loopEnd + EDGE);
  };
  const edit = (position: number) => {
    const old = lists;
    const [a, b] = old;
    const kind = random();
    if (kind < 0.2) lists = moveClip(random, old);
    else if (kind < 0.6) lists = [randomEdit(random, a, position, make), b];
    else lists = [a, randomEdit(random, b, position, make)];
    lists = [deliver(lists[0]), deliver(lists[1])];
    const at = clipHandoverTime(context as unknown as AudioContext);
    const tracks = tracksOf(lists);
    if (random() < 0.25) transport.setTracks(tracks);
    else if (random() < 0.1) {
      transport.removeTrack('a');
      transport.addTrack(tracks[0]);
      if (b !== lists[1]) transport.updateTrack('b', tracks[1]);
    } else {
      tracks.forEach((track, i) => {
        if (old[i] !== lists[i]) transport.updateTrack(track.id, track);
      });
    }
    // Before all begins there is nothing to take over from.
    if (now < quietUntil) quietUntil = at + EDGE;
    heardFrom = [...heardFrom, { at, lists }];
    const isAt = ({ start, duration }: AudioClip, time: number) =>
      start < time && time < start + duration;
    const were = old
      .flat()
      .filter((clip) => isAt(clip, position - EDGE) && isAt(clip, position + HANDOVER));
    const arrived = lists
      .flat()
      .filter((clip) => isAt(clip, position + HANDOVER) && !were.some(({ id }) => id === clip.id));
    waiting = new Set([...waiting, ...arrived.map(({ id }) => id)]);
  };
  /** All may begin again, as the tracks are, or an edit still has to take over. */
  const beginAgain = () => {
    const { at } = heardFrom[heardFrom.length - 1];
    quietUntil = Math.max(at, now + LEAD) + EDGE;
  };
  const changeTempo = (position: number) => {
    const wasLooping = isLoopingFrom(position);
    const oldEnd = loopEnds[1];
    const ticks = loopEnds.map((seconds) => transport.timeToTick(seconds));
    bpm = 90 + Math.round(random() * 90);
    transport.setTempo(bpm);
    loopEnds = ticks.map((tick) => transport.tickToTime(tick));
    const [start, end] = loopEnds;
    const after = transport.getCurrentTime();
    const isEdge = [oldEnd, end].some(
      (edge) => near(edge, position, EDGE) || near(edge, playEnd ?? -1, EDGE)
    );
    if (isEdge) return after;
    if (wasLooping && position > end && !(playEnd !== undefined && playEnd < end + EDGE)) {
      expect(after, say('into the loop')).toBeGreaterThan(start - EDGE);
      expect(after, say('into the loop')).toBeLessThan(end);
    } else {
      expect(after, say('the same position')).toBeCloseTo(position, 3);
    }
    return after;
  };

  for (let step = 0; step < STEPS; step++) {
    const isTick = random() < 0.5;
    const by = isTick ? 0.025 : random() * 0.012;
    (isTick ? stall : hold)(by);
    now += by;
    if (!transport.isPlaying()) {
      expect(before + by, say('ended')).toBeGreaterThan(playEnd! - EDGE);
      expect(placesHeard(played, now)).toEqual([]);
      return checks;
    }
    let position = transport.getCurrentTime();
    const isEither = [before, playEnd].some((time) => near(time ?? -1, loopEnds[1], EDGE));
    if (isLoopingFrom(before)) {
      expect(position, say('loop')).toBeLessThan(loopEnds[1] + EDGE);
    } else if (!isEither && now > LEAD + 0.05) {
      // It goes on, but for a start that waits.
      expect(position, say('no loop')).toBeGreaterThan(before - EDGE);
      if (isTick && playEnd !== undefined) {
        expect(position, say('no end')).toBeLessThan(playEnd + EDGE);
      }
    }
    if (random() < 0.45) edit(position);
    if (random() < 0.1) {
      const end = randomPlace(position + 0.005 + random() * 0.5);
      setLoop(random() < 0.7, Math.max(0, position - random()), end);
      beginAgain();
      clicksFrom = Math.max(clicksFrom, now + 0.1);
    }
    if (random() < 0.06) {
      const hasEnded = playEnd !== undefined && playEnd <= position;
      const next = randomEnd(position);
      transport.setPlayEnd(next);
      // A play that has come to its end is not made longer.
      if (hasEnded) expect(transport.isPlaying(), say('over')).toBe(false);
      else playEnd = next;
    }
    if (random() < 0.05 && now > LEAD && transport.isPlaying()) {
      position = changeTempo(position);
      beginAgain();
      clicksFrom = now + 0.3;
    }
    before = position;
    // The play is over, and the next tick says so.
    if (playEnd !== undefined && position > playEnd - EDGE) continue;
    if (now < LEAD - EDGE) {
      expect([position, placesHeard(played, now)]).toEqual([expect.closeTo(from, 9), []]);
    }
    if (now < quietUntil) continue;

    const isAtLoopEdge = loopEnds.some((edge) => near(edge, position, EDGE));
    const isPending = heardFrom[heardFrom.length - 1].at > now - EDGE / 10;
    if (!isPending) {
      heardFrom = heardFrom.slice(-1);
      waiting.clear();
      const clips = lists.flat();
      const edges = clips.flatMap((c) => [c.start, c.start + c.duration]);
      if (!isAtLoopEdge && !edges.some((edge) => near(edge, position, EDGE))) {
        checks++;
        expect(placesHeard(played, now), say('sounds')).toEqual(placesWanted(clips, position));
      }
    } else if (!loopEnds.some((edge) => near(edge, position, HANDOVER + EDGE))) {
      // Each clip that is there all the time is heard once, as the edit says that is heard.
      const isHeard = heardFrom.filter(({ at }) => at <= now);
      heardFrom = [isHeard[isHeard.length - 1], ...heardFrom.slice(isHeard.length)];
      const pending = heardFrom.map((edited) => edited.lists.flat());
      if (near(heardFrom[1]?.at ?? Infinity, now, EDGE)) continue;
      const places = placesHeard(played, now);
      const isSteady = (id: string) =>
        pending.every((clips) =>
          clips.some(
            (c) =>
              c.id === id &&
              c.start < position - HANDOVER - EDGE &&
              position + HANDOVER + EDGE < c.start + c.duration
          )
        );
      for (const clip of pending[0]) {
        const place = placeIn(clip, position);
        // The halves of a split, trimmed over each other, play the same.
        const isOne = pending.every(
          (clips) => clips.filter((c) => near(placeIn(c, position), place, 0.01)).length < 2
        );
        if (!isOne || !isSteady(clip.id)) continue;
        checks++;
        const times = places.filter((heard) => near(heard, place, 0.005)).length;
        if (times > 0) waiting.delete(clip.id);
        if (waiting.has(clip.id)) continue;
        expect(times, say(`${clip.id} between edits`)).toBe(1);
      }
    }
    const beat = position % (60 / bpm);
    const isClickDue = beat < CLICK;
    const isClear = [0, CLICK, 60 / bpm].every((edge) => !near(beat, edge, EDGE));
    const [loopStart = -1, loopEnd = -1] = loopEnds;
    const isByLoop = [loopStart, loopEnd].some((edge) => near(edge, position, CLICK + EDGE));
    if (hasClicks && isClear && !isByLoop && now > Math.max(clicksFrom, quietUntil + CLICK)) {
      expect(heardNow(played, now).filter(isClick), say('clicks')).toHaveLength(isClickDue ? 1 : 0);
    }
  }
  transport.stop();
  return checks;
}

describe('Transport: many edits of tracks that play', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['the clips it leaves are the same objects', false],
    ['every clip is a new object', true],
  ])('leave what the tracks hold: %s', { timeout: TIME_LIMIT_MS }, (_, isFresh) => {
    let checks = 0;
    for (let seed = 1; seed <= SEEDS; seed++) checks += playAndEdit(seed, isFresh);
    expect(checks).toBeGreaterThan(SEEDS * 15);
  });
});
