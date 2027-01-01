import './helpers/realTone';
import { beforeEach, describe, expect, it } from 'vitest';
import { songTempo } from '../songTempo';
import { ToneTrack, type ClipInfo } from '../ToneTrack';
import { newPage, type Page } from './helpers/song';

/**
 * Every clip is started once, by its event on the Transport or by hand, and
 * exactly on time. Real Tone.js at 120 bpm, 384 ticks a second.
 */
const TICKS_PER_SECOND = 384;
const LOOKAHEAD = 0.1;
const seconds = (tick: number) => tick / TICKS_PER_SECOND;

let page: Page;
beforeEach(async () => {
  page = await newPage();
});

const clip = (startTime: number, duration: number, offset = 0): ClipInfo => ({
  buffer: { duration: 60 } as AudioBuffer,
  startTime,
  duration,
  offset,
  gain: 1,
});

function trackOf(...clips: ClipInfo[]): ToneTrack {
  return new ToneTrack({
    clips,
    track: {
      id: 't',
      name: 't',
      gain: 1,
      muted: false,
      soloed: false,
      stereoPan: 0,
      startTime: 0,
      endTime: 60,
    },
  });
}

/** What `TonePlayout.play()` does with one track; returns when the song's 0 is heard. */
function play(track: ToneTrack, from: number): number {
  const time = page.transport.now();
  const startAt = (at: number, place: number) => {
    track.stopAllSources(at);
    track.setScheduleGuardOffset(place);
    track.startMidClipSources(place, at);
  };
  const ends = { onStop: () => {}, onEnd: () => {} };
  const start = { time, seconds: from, loop: null, onPass: startAt, ...ends };
  songTempo().start(track, start);
  startAt(time, from);
  return time - from;
}

type Source = Page['raw']['sources'][number];
const began = ({ when, startedAt }: Source) => Math.max(when, startedAt);
/** Heard at all: not stopped before it began. */
const heard = () => page.raw.sources.filter((source) => source.stop > began(source));
/** Where in the song a source plays the start of its audio, if the song's 0 is at `zero`. */
const audioAt = (source: Source, zero: number) => began(source) - source.offset - zero;

describe('each clip is started once', () => {
  it.each([1000, 1000.25, 1000.49, 1000.5, 1000.51, 1000.75, 1000.99])(
    'a play at its start, tick %s',
    (tick) => {
      const at = seconds(tick);
      const zero = play(trackOf(clip(at, 5)), at);
      page.advance(1);
      expect(heard()).toHaveLength(1);
      expect(heard()[0]).toMatchObject({ offset: 0, duration: 5 });
      expect(audioAt(heard()[0], zero)).toBeCloseTo(at, 9);
    }
  );

  it.each([-1.6, -0.6, -0.01, 0.01, 0.4, 0.6, 1, 1.4, 1.6, 2.2, 5])(
    'a play %s ticks before its start, from any fraction of a tick',
    async (ticks) => {
      for (const from of [1000, 1000.3, 1000.5, 1000.7]) {
        page = await newPage();
        const at = seconds(from + ticks);
        const zero = play(trackOf(clip(at, 5)), seconds(from));
        page.advance(1);
        expect(heard()).toHaveLength(1);
        expect(audioAt(heard()[0], zero)).toBeCloseTo(at, 9);
      }
    }
  );

  // Ticks between the clock's last update and now are still to be visited.
  it('both halves of a split at the position', async () => {
    for (const behind of [0, 0.001, 0.02, 0.05, LOOKAHEAD, 0.12]) {
      page = await newPage();
      const track = trackOf(clip(0, 30));
      const zero = play(track, seconds(1000.3));
      page.advance(0.3);
      page.raw.currentTime += 0.03;
      const at = songTempo().position() - behind;
      const now = page.raw.currentTime;
      track.replaceClips([clip(0, at), clip(at, 30 - at, at)]);
      page.advance(1);
      const after = heard().filter((source) => source.stop > now && source.startedAt >= now);
      const right = after.filter(({ offset }) => offset >= at - 1e-9);
      const left = after.filter(({ offset }) => offset < at - 1e-9);
      expect(right).toHaveLength(1);
      // Nothing is left of the first half once its end has been heard.
      expect(left).toHaveLength(at > now - zero + 1e-9 ? 1 : 0);
      // Each plays the audio of the place it is heard at.
      after.forEach((source) => expect(audioAt(source, zero)).toBeCloseTo(0, 9));
    }
  });

  it('a clip put on a tick the clock has just been through', () => {
    const track = trackOf(clip(0, 1));
    const zero = play(track, seconds(1000.3));
    page.advance(0.5);
    const position = songTempo().position();
    const tick = Math.floor(position * TICKS_PER_SECOND);
    for (const part of [-0.9, 0.01, 0.6, 0.99, 1.2]) {
      page.raw.sources.length = 0;
      const at = seconds(tick + part);
      track.replaceClips([clip(at, 5)]);
      page.advance(0.05);
      expect(heard()).toHaveLength(1);
      expect(audioAt(heard()[0], zero)).toBeCloseTo(at, 9);
      track.replaceClips([]);
    }
  });

  it('a clip the edit leaves alone keeps an event that is still to come', () => {
    const track = trackOf(clip(0, 1), clip(3, 5));
    const zero = play(track, 2.6);
    page.advance(0.25);
    page.raw.currentTime += 0.06;
    track.replaceClips([clip(3, 5), clip(20, 1)]);
    page.advance(1);
    expect(heard()).toHaveLength(1);
    expect(heard()[0].offset).toBe(0);
    expect(audioAt(heard()[0], zero)).toBeCloseTo(3, 9);
  });

  it('a loop back to its start, and one it is inside of', async () => {
    for (const from of [1000, 1000.6]) {
      page = await newPage();
      const track = trackOf(clip(seconds(from), 5), clip(0, 20));
      play(track, seconds(from));
      const loop = { start: seconds(from), end: seconds(from) + 0.4 };
      songTempo().setLoop(track, loop);
      page.advance(0.5);
      const places = heard().map(({ offset }) => Number(offset.toFixed(9)));
      const inside = Number(seconds(from).toFixed(9));
      expect(places).toEqual([0, inside, 0, inside]);
    }
  });
});
