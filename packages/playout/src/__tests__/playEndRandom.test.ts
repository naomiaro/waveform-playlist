import './helpers/realTone';
import { expect, it } from 'vitest';
import { tempoOf, type MusicalTime } from '@waveform-playlist/core';
import { appBeats, heard, newEditor, newPage, PPQN } from './helpers/song';

/**
 * A bounded play whose end is moved at any moment, also while Tone is told to
 * pause and while the sources are told to stop: from its start to the end it has
 * at last every clip is heard once, on time and without a gap, and an app's
 * events with them. Real Tone.js. A failure names its seed and the steps.
 */
const SEEDS = 150;
const BEATS = 80;
/** The time between two updates of Tone's clock, and a little more. */
const UPDATE = 0.052;

function randomOf(seed: number) {
  let state = seed;
  return () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
}

async function run(seed: number) {
  const random = randomOf(seed);
  const page = await newPage();
  const musicalTime: MusicalTime = {
    tempos: [
      { tick: 0, bpm: 150 + random() * 250 },
      ...(random() < 0.4
        ? [{ tick: 8 * PPQN, bpm: 100 + random() * 300, interpolation: 'linear' as const }]
        : []),
    ],
    meters: [],
  };
  const clipSeconds = random() < 0.5 ? 0.02 : 0.14;
  const { engine } = await newEditor(page, musicalTime, { beats: BEATS, clipSeconds });
  const app = appBeats(page, BEATS);
  const { ticksToSeconds } = tempoOf(musicalTime, PPQN);
  const placeOf = (beat: number) => ticksToSeconds(beat * PPQN);

  const from = random() < 0.5 ? placeOf(Math.floor(random() * 6)) : random() * 2;
  let end = from + 0.02 + random() * 0.6;
  const began = page.raw.currentTime + 0.1;
  const steps = [`play ${from} to ${end}`];
  /** Up to where an app's events may have been called. */
  let called = 0;
  /** An end that was heard, between two updates of Tone's, before it moved: silence up to then. */
  let gap: { from: number; to: number } | null = null;
  engine.play(from, end);
  let late = 0;
  for (let step = 0; step < 60; step++) {
    // Also between two updates of Tone's.
    const by = random() * 0.09;
    if (random() < 0.4 && late + by < 0.045) {
      page.raw.currentTime += by;
      late += by;
    } else {
      page.advance(by);
      late = 0;
    }
    await Promise.resolve();
    if (!engine.getState().isPlaying) break;
    if (step > 50 || gap || random() < 0.4) continue;
    // Not behind what is heard: that ends it now.
    const next = engine.getAudibleTime() + 0.001 + random() * 0.3;
    steps.push(`at ${page.raw.currentTime - began + from}: end ${next}`);
    const audible = page.raw.currentTime - began + from;
    if (audible > end) gap = { from: end, to: audible };
    called = Math.max(called, Math.min(end, audible + 0.1 + UPDATE));
    end = next;
    engine.setPlayEnd(end);
  }
  page.advance(1);
  await Promise.resolve();

  const at = `seed ${seed}: ${steps.join(', ')}`;
  expect(engine.getState().isPlaying, at).toBe(false);
  const timeOf = (seconds: number) => began + seconds - from;
  const pieces = heard(page).map(({ beat, when, offset, duration, stop }) => ({
    beat,
    offset,
    when,
    until: Math.min(when + duration, stop),
  }));
  for (let beat = 0; beat < BEATS; beat++) {
    const place = placeOf(beat);
    const isInGap = gap !== null && place < gap.to && place + clipSeconds > gap.from;
    const first = Math.max(place, from);
    const last = Math.min(place + clipSeconds, end);
    const own = pieces.filter((piece) => piece.beat === beat && piece.until - piece.when > 1e-6);
    if (isInGap) {
      own.forEach((piece) =>
        expect(piece.offset, `${at}, clip ${beat} at ${place}`).toBeCloseTo(
          piece.when - timeOf(place),
          6
        )
      );
    } else if (last - first < 1e-6) {
      expect(own, `${at}, clip ${beat} at ${place}`).toEqual([]);
    } else {
      expect(own[0]?.when, `${at}, clip ${beat} at ${place} begins`).toBeCloseTo(timeOf(first), 6);
      expect(own[own.length - 1].until, `${at}, clip ${beat} at ${place} ends`).toBeCloseTo(
        timeOf(last),
        4
      );
      own.forEach((piece, index) => {
        expect(piece.offset, `${at}, clip ${beat} at ${place}`).toBeCloseTo(
          piece.when - timeOf(place),
          6
        );
        if (index > 0) expect(piece.when, `${at}, ${beat}`).toBeCloseTo(own[index - 1].until, 6);
      });
    }
    const times = app.filter((event) => event.beat === beat).map(({ time }) => time - began + from);
    // One tick before the play it is called, and up to an update after an end that has moved.
    const tick = placeOf(beat + 1 / PPQN) - place;
    const isOver = gap !== null && place >= gap.from - tick && place <= gap.to;
    if (isOver) continue;
    if (place < from - tick || place >= Math.max(end, called) + UPDATE) {
      expect(times, `${at}, the app's ${beat} at ${place}`).toEqual([]);
    } else if (place >= from && place < end - tick) {
      expect(times.length, `${at}, the app's ${beat} at ${place}: ${times}`).toBe(1);
      expect(Math.abs(times[0] - place), `${at}, the app's ${beat} at ${place}`).toBeLessThan(
        tick + 1e-5
      );
    }
  }
  engine.dispose();
  return steps.length;
}

it('an end that moves at any moment, in each of 150 seeds', { timeout: 60_000 }, async () => {
  let moves = 0;
  for (let seed = 1; seed <= SEEDS; seed++) moves += (await run(seed * 7919)) - 1;
  expect(moves).toBeGreaterThan(SEEDS * 3);
});
