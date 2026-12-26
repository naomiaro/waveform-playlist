import './helpers/realTone';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Tone from 'tone';
import { tempoOf } from '@waveform-playlist/core';
import { songTempo } from '../songTempo';
import {
  appBeats,
  heard,
  newEditor,
  newPage,
  PPQN,
  steady,
  tempos,
  type Page,
} from './helpers/song';

/**
 * Tone's Transport runs at the song's tempo: what an app schedules on it in
 * beats is on the beats of the clips. Real Tone.js; the clips' own times are
 * those of their buffer sources.
 */
let page: Page;
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  page = await newPage();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  expect(warn.mock.calls).toEqual([]);
  warn.mockRestore();
});
/** The warnings of a test that expects some. */
const warnings = () => warn.mock.calls.splice(0).map((args: unknown[]) => String(args[0]));

const LOOKAHEAD = 0.1;
const beat = (n: number) => n * PPQN;
const expectSameTimes = (
  clips: { beat: number; when: number }[],
  app: { beat: number; time: number }[],
  digits = 6
) => {
  expect(app.map((event) => event.beat)).toEqual(clips.map((clip) => clip.beat));
  app.forEach(({ time }, i) => expect(time).toBeCloseTo(clips[i].when, digits));
};

describe('an app event on a beat is heard with the clip there', () => {
  it.each([
    ['one tempo', steady(90)],
    ['one that is no whole number', steady(97.31)],
    ['a step', tempos({ tick: 0, bpm: 120 }, { tick: beat(4), bpm: 60 })],
  ])('%s', async (_, time) => {
    const { engine } = await newEditor(page, time);
    const app = appBeats(page);
    engine.play(0);
    page.advance(6);
    expect(app.length).toBeGreaterThan(6);
    expectSameTimes(heard(page), app);
  });

  it('a glide, within 0.05 ms', async () => {
    const glide = tempos(
      { tick: 0, bpm: 80 },
      { tick: beat(16), bpm: 160, interpolation: 'linear' }
    );
    const { engine } = await newEditor(page, glide);
    const app = appBeats(page);
    engine.play(0);
    page.advance(9);
    expect(app.length).toBeGreaterThan(14);
    app.forEach(({ time }, i) => expect(Math.abs(time - heard(page)[i].when)).toBeLessThan(5e-5));
  });

  // More changes of the bpm than the last 1000, which any other param of Tone keeps.
  it('a glide of two minutes', async () => {
    const glide = tempos(
      { tick: 0, bpm: 60 },
      { tick: beat(180), bpm: 120, interpolation: 'linear' }
    );
    const { engine } = await newEditor(page, glide, { beats: 170 });
    const app = appBeats(page, 170);
    engine.play(0);
    page.advance(115);
    expect(app.length).toBeGreaterThan(150);
    app.forEach(({ time }, i) => expect(Math.abs(time - heard(page)[i].when)).toBeLessThan(5e-5));
  });

  it('a play from a place between two ticks', async () => {
    const { engine } = await newEditor(page, steady(90));
    const app = appBeats(page);
    engine.play(1.00123);
    page.advance(3);
    expect(app[0].beat).toBe(2);
    expectSameTimes(heard(page), app);
  });

  it.each([
    ['on beats', 2, 4],
    ['between two ticks', 2.0013, 4.0021],
  ])('a loop whose ends are %s, which does not get longer', async (_, from, to) => {
    const { engine } = await newEditor(page, steady(90));
    const app = appBeats(page);
    const at = (beats: number) => (beats * 60) / 90;
    engine.setLoopRegion(at(from), at(to));
    engine.setLoopEnabled(true);
    engine.play(at(from));
    page.advance(10);
    const thirds = heard(page).filter((clip) => clip.beat === 3);
    expect(thirds.length).toBeGreaterThan(6);
    thirds.forEach(({ when }, i) => {
      expect(when - thirds[0].when).toBeCloseTo((i * (to - from) * 60) / 90, 9);
    });
    const appThirds = app.filter((event) => event.beat === 3);
    expectSameTimes(thirds, appThirds);
  });

  // The part of a tick that is left at the end is more than one at the start.
  it('a loop that ends slower than it starts, the event on its first beat too', async () => {
    const slower = tempos({ tick: 0, bpm: 160 }, { tick: beat(2), bpm: 40 });
    const { engine } = await newEditor(page, slower, { ppqn: 192 });
    const app = appBeats(page);
    // Two beats of 0.375 s, and 10.1 ticks of 1/128 s.
    engine.setLoopRegion(0, 0.75 + 10.1 / 128);
    engine.setLoopEnabled(true);
    engine.play(0);
    page.advance(5);
    const clips = heard(page);
    expect(clips.filter((clip) => clip.beat === 0).length).toBeGreaterThan(4);
    expect(app.map((event) => event.beat)).toEqual(clips.map((clip) => clip.beat));
    app.forEach(({ time }, i) => expect(Math.abs(time - clips[i].when)).toBeLessThan(1 / 128));
  });

  it('a loop whose tempo changes: the app’s events go back with it', async () => {
    const { engine, arrangement } = await newEditor(page, steady(120));
    const app = appBeats(page);
    engine.setLoopRegion(1, 2);
    engine.setLoopEnabled(true);
    engine.play(1);
    page.advance(0.32);
    // Little enough to be caught up with, and the Transport is not started again.
    arrangement.setMusicalTime(steady(126));
    page.advance(4);
    expect(warnings()).toEqual([]);
    const later = (time: number) => time > 11;
    const clips = heard(page).filter(({ when }) => later(when));
    expect(clips.length).toBeGreaterThan(5);
    expectSameTimes(
      clips,
      app.filter(({ time }) => later(time))
    );
  });

  it('a loop from between two ticks: an event on the tick before is not in it', async () => {
    const { engine } = await newEditor(page, steady(120));
    const app = appBeats(page);
    const start = 1 + 0.5 / (2 * PPQN);
    engine.setLoopRegion(start, start + 0.9);
    engine.setLoopEnabled(true);
    engine.play(start);
    page.advance(3);
    expect(new Set(app.map((event) => event.beat))).toEqual(new Set([3]));
  });

  // The adapter is told seconds, so the engine tells it a new loop: another user may not.
  it.each([
    ['near', steady(122)],
    ['far', steady(60)],
    ['later in the loop', tempos({ tick: 0, bpm: 120 }, { tick: beat(3), bpm: 60 })],
  ])('a loop that keeps its seconds at a new tempo, %s', async (_, time) => {
    const { adapter, engine } = await newEditor(page, steady(120));
    engine.dispose({ keepAdapter: true });
    const loop: number[] = [];
    page.transport.on('loop', (at: number) => loop.push(at));
    adapter.setLoop?.(true, 1, 2);
    adapter.play(1);
    page.advance(0.3);
    adapter.setMusicalTime?.(time);
    page.advance(4);
    const start = 10 + 0.1;
    expect(loop).toHaveLength(4);
    loop.forEach((at, i) => expect(Math.abs(at - (start + i + 1))).toBeLessThan(0.0012));
  });

  it('a small change does not start the Transport again, which would stop an app’s loop', async () => {
    const { engine, arrangement } = await newEditor(page, steady(120));
    engine.play(0);
    page.advance(0.4);
    const started = vi.fn();
    page.transport.on('start', started);
    page.transport.on('stop', started);
    arrangement.setMusicalTime(steady(121));
    page.advance(1);
    expect(started).not.toHaveBeenCalled();
  });

  it('a new tempo: Tone runs at half to twice the song’s while it catches up', async () => {
    const { engine, arrangement } = await newEditor(page, steady(120));
    for (const bpm of [126, 100, 131, 70, 64, 150, 149]) {
      engine.play(0);
      page.advance(1.1);
      arrangement.setMusicalTime(steady(bpm));
      for (let i = 0; i < 20; i++) {
        expect(page.transport.bpm.value).toBeGreaterThanOrEqual(bpm / 2 - 1e-6);
        expect(page.transport.bpm.value).toBeLessThanOrEqual(bpm * 2 + 1e-6);
        page.advance(0.02);
      }
      page.advance(0.3);
      expect(page.transport.bpm.value).toBeCloseTo(bpm, 9);
    }
  });

  it.each([
    [0, 2.05],
    [0.55, 2.5],
  ])(
    'few ticks in a beat: an app’s events stay with the clips, loop %s to %s',
    async (from, to) => {
      const { engine } = await newEditor(page, steady(120), { ppqn: 4 });
      const app = appBeats(page);
      engine.setLoopRegion(from, to);
      engine.setLoopEnabled(true);
      engine.play(from);
      page.advance(10);
      // Right after a wrap Tone is up to a tick off; it is where the song is again by now.
      const others = (list: { beat: number }[]) => list.filter(({ beat: n }) => n === 3);
      const clips = others(heard(page)) as ReturnType<typeof heard>;
      expect(clips.length).toBeGreaterThan(3);
      expectSameTimes(clips, others(app) as typeof app);
    }
  );

  it('a play from a hair before the loop’s end goes on after it', async () => {
    const { engine } = await newEditor(page, steady(120));
    const app = appBeats(page);
    engine.setLoopRegion(1, 2);
    engine.setLoopEnabled(true);
    engine.play(2 - 2e-9);
    page.advance(1.3);
    expect(heard(page).map((clip) => clip.beat)).toEqual([4, 5, 6]);
    expectSameTimes(heard(page), app);
  });

  it('a clip a hair before the loop’s end is not started for nothing', async () => {
    const { engine } = await newEditor(page, steady(120));
    engine.setLoopRegion(1, 2 + 4e-9);
    engine.setLoopEnabled(true);
    engine.play(1);
    page.advance(2.5);
    expect(
      new Set(page.raw.sources.map(({ buffer }) => (buffer as never as { beat: number }).beat))
    ).toEqual(new Set([2, 3]));
  });

  it('a new tempo while it plays', async () => {
    const { engine, arrangement } = await newEditor(page, steady(120));
    const app = appBeats(page);
    engine.play(0);
    page.advance(1.23);
    arrangement.setMusicalTime(steady(75));
    page.advance(5);
    // The place keeps its seconds, so Tone's beat jumps: from there on they agree.
    const later = heard(page).filter((clip) => clip.when > 11.4);
    expect(later.length).toBeGreaterThan(4);
    expectSameTimes(
      later,
      app.filter((event) => event.time > 11.4)
    );
  });

  it('a later tempo that changes leaves an app’s loop as it is', async () => {
    const { engine, arrangement } = await newEditor(page, steady(120));
    const loop: number[] = [];
    new Tone.Loop((time) => loop.push(time), '4n').start(0);
    engine.play(0);
    page.advance(1.23);
    arrangement.setMusicalTime(tempos({ tick: 0, bpm: 120 }, { tick: beat(4), bpm: 60 }));
    page.advance(4);
    const start = loop[0];
    [0, 0.5, 1, 1.5, 2, 3, 4, 5].forEach((at, i) => expect(loop[i] - start).toBeCloseTo(at, 9));
  });
});

describe('Tone’s own readings', () => {
  it('has the tempo, the time signature and the beat of the place', async () => {
    const { engine } = await newEditor(page, {
      tempos: [
        { tick: 0, bpm: 120 },
        { tick: beat(4), bpm: 60 },
      ],
      meters: [{ tick: 0, numerator: 6, denominator: 8 }],
    });
    expect(page.transport.bpm.value).toBeCloseTo(120, 9);
    expect(page.transport.timeSignature).toBe(3);
    engine.play(0);
    page.advance(3);
    expect(page.transport.bpm.value).toBeCloseTo(60, 9);
    expect(engine.getCurrentTime()).toBeCloseTo(3, 9);
    const { transport } = page;
    expect(transport.getTicksAtTime(transport.now()) / transport.PPQ).toBeCloseTo(5, 6);
  });

  it('at rest it has those of the place the editor rests at', async () => {
    const time = tempos({ tick: 0, bpm: 120 }, { tick: beat(4), bpm: 60 });
    const { engine } = await newEditor(page, time);
    engine.seek(4);
    expect(page.transport.bpm.value).toBeCloseTo(60, 9);
    expect(page.transport.ticks / page.transport.PPQ).toBeCloseTo(6, 6);
    page.advance(5);
    expect(page.transport.bpm.value).toBeCloseTo(60, 9);
  });
});

describe('an app that sets Tone’s tempo itself', () => {
  const setBpm: [string, () => void][] = [
    ['bpm.value', () => (page.transport.bpm.value = 150)],
    ['bpm.rampTo', () => page.transport.bpm.rampTo(150, 0.5)],
    ['a change ahead of time', () => page.transport.bpm.setValueAtTime(150, '+1')],
  ];

  it.each(setBpm)(
    '%s while it plays: the song’s tempo is put back, with one warning',
    async (_, set) => {
      const { engine } = await newEditor(page, steady(90), { beats: 40 });
      const app = appBeats(page, 40);
      engine.play(0);
      page.advance(2);
      set();
      page.advance(4);
      expect(page.transport.bpm.value).toBeCloseTo(90, 9);
      set();
      page.advance(8);
      const texts = warnings();
      expect(texts).toHaveLength(1);
      expect(texts[0]).toContain('arrangement.setMusicalTime()');
      expect(texts[0]).toMatch(/150|1[0-4]\d/);
      // The clips do not notice it, and each is started once.
      const clips = heard(page);
      clips.forEach(({ beat: n, when }) =>
        expect(when).toBeCloseTo(clips[0].when + (n * 60) / 90, 9)
      );
      expect(clips.map((clip) => clip.beat)).toEqual(clips.map((_, i) => i));
      const later = (time: number) => time > 21;
      expectSameTimes(
        clips.filter((clip) => later(clip.when)),
        app.filter((event) => later(event.time)),
        5
      );
    }
  );

  it.each([15, 900])('a tempo as far off as %s: no clip is lost or doubled', async (bpm) => {
    const { engine } = await newEditor(page, steady(240), { beats: 60 });
    engine.play(0);
    for (let i = 0; i < 20; i++) {
      page.advance(0.37);
      page.transport.bpm.value = bpm;
    }
    expect(warnings()).toHaveLength(1);
    const clips = heard(page);
    expect(clips.map((clip) => clip.beat)).toEqual(clips.map((_, i) => i));
    clips.forEach(({ beat: n, when }) => expect(when).toBeCloseTo(clips[0].when + n / 4, 9));
  });

  it('in a loop as well', async () => {
    const { engine } = await newEditor(page, steady(120));
    engine.setLoopRegion(0, 1);
    engine.setLoopEnabled(true);
    engine.play(0);
    for (let i = 0; i < 30; i++) {
      page.advance(0.23);
      page.transport.bpm.value = i % 2 ? 30 : 400;
    }
    expect(warnings()).toHaveLength(2);
    const clips = heard(page);
    clips.forEach(({ beat: n, when }, i) => {
      expect(n).toBe(i % 2);
      expect(when).toBeCloseTo(clips[0].when + i / 2, 9);
    });
  });

  it('at the end of a loop: the clips before the end play', async () => {
    const { engine } = await newEditor(page, steady(120));
    engine.setLoopRegion(0, 1.01);
    engine.setLoopEnabled(true);
    engine.play(0);
    page.advance(0.98);
    page.transport.bpm.value = 5;
    page.advance(1);
    expect(warnings()).toHaveLength(1);
    expect(heard(page).map((clip) => clip.beat)).toEqual([0, 1, 2, 0, 1]);
  });

  it('and a page that stands still then: no clip is left out', async () => {
    const { engine } = await newEditor(page, steady(120));
    engine.play(0);
    page.advance(0.3);
    page.transport.bpm.value = 5;
    page.raw.currentTime += 0.8;
    page.context.emit('tick');
    page.advance(1);
    expect(warnings()).toHaveLength(1);
    expect(heard(page).map((clip) => clip.beat)).toEqual([0, 1, 2, 3, 4]);
  });

  // Tone takes two times this close for one.
  it.each([-4e-7, 4e-7])('not when a step of a glide is %s s from an update', async (off) => {
    const glide = tempos(
      { tick: 0, bpm: 60 },
      { tick: beat(16), bpm: 180, interpolation: 'linear' }
    );
    const { engine } = await newEditor(page, glide);
    const start = page.transport.now();
    engine.play(0);
    const cancel = vi.spyOn(page.transport.bpm, 'cancelScheduledValues');
    for (let i = 1; i < 60; i++) {
      page.raw.currentTime = start - LOOKAHEAD + i * 0.05 + off;
      page.context.emit('tick');
    }
    expect(cancel).not.toHaveBeenCalled();
  });

  it('ahead of time: it is taken back before it is heard', async () => {
    const { engine } = await newEditor(page, steady(120));
    const app = appBeats(page);
    engine.play(0);
    page.advance(1.02);
    page.transport.bpm.setValueAtTime(300, '+1.45');
    page.advance(3);
    expect(warnings()).toHaveLength(1);
    expectSameTimes(heard(page), app);
  });

  it('while the editor is at rest too', async () => {
    await newEditor(page, steady(90));
    page.transport.bpm.value = 150;
    page.advance(0.1);
    expect(page.transport.bpm.value).toBeCloseTo(90, 9);
    expect(warnings()).toHaveLength(1);
  });

  it('is told that a tempo it had set before the editor is replaced', async () => {
    page.transport.bpm.value = 140;
    await newEditor(page, steady(90));
    expect(page.transport.bpm.value).toBeCloseTo(90, 9);
    expect(warnings()[0]).toContain('140');
  });

  it('may, once the editor is gone', async () => {
    const { engine } = await newEditor(page, steady(90));
    engine.play(0);
    page.advance(1);
    engine.dispose();
    expect(page.transport.state).toBe('stopped');
    expect(page.transport.bpm.value).toBeCloseTo(90, 9);
    page.transport.bpm.value = 150;
    page.advance(3);
    expect(page.transport.bpm.value).toBeCloseTo(150, 9);
    await newEditor(page, steady(100));
    expect(warnings()[0]).toContain('150');
  });

  it('may, once the adapter is gone', async () => {
    const { adapter, engine } = await newEditor(page, steady(90));
    engine.dispose({ keepAdapter: true });
    adapter.setMusicalTime?.(steady(90));
    adapter.dispose();
    page.transport.bpm.value = 150;
    page.advance(1);
    expect(page.transport.bpm.value).toBeCloseTo(150, 9);
  });

  it('gets no warning for what another editor left', async () => {
    const { engine } = await newEditor(page, steady(90));
    engine.dispose();
    await newEditor(page, steady(100));
    expect(page.transport.bpm.value).toBeCloseTo(100, 9);
  });
});

describe('an app that runs Tone’s Transport itself', () => {
  it('a pause of it leaves the position where it is', async () => {
    const { engine } = await newEditor(page, steady(90));
    engine.play(0);
    page.advance(1);
    page.transport.pause();
    page.advance(0.1);
    const position = engine.getCurrentTime();
    page.advance(2);
    expect(engine.getCurrentTime()).toBe(position);
    expect(Math.abs(position - 1)).toBeLessThan(0.1);
  });

  it('a start of it plays the clips at the song’s tempo, on time', async () => {
    await newEditor(page, steady(90));
    const app = appBeats(page);
    page.transport.start();
    page.advance(4);
    expect(app.length).toBeGreaterThan(4);
    expectSameTimes(heard(page), app);
  });
});

// The clock of a browser goes on between two lines of one task, and Tone reads
// it for each half of a conversion: in a glide the two can have two tempos.
it('a clip put into a glide is on its tick, with a clock that moves at every reading', async () => {
  const glide = tempos({ tick: 0, bpm: 60 }, { tick: beat(30), bpm: 180, interpolation: 'linear' });
  const { engine } = await newEditor(page, glide, { beats: 0 });
  let time = page.raw.currentTime;
  Object.defineProperty(page.raw, 'currentTime', {
    get: () => (time += 2e-4),
    set: (value: number) => {
      time = value;
    },
  });
  const { ticksToSeconds } = tempoOf(glide, PPQN);
  const { _scheduledEvents } = page.transport as unknown as {
    _scheduledEvents: Record<string, { event: { time: number } }>;
  };
  engine.play(0);
  for (let i = 0; i < 2000; i++) {
    const song = songTempo();
    const event = song.schedule(ticksToSeconds(beat(25) + i), () => {});
    const [{ event: placed }] = Object.values(_scheduledEvents);
    expect(placed.time).toBe(beat(25) + i);
    song.clear(event);
    if (i % 10 === 0) page.advance(0.01);
  }
});

describe('two editors on Tone’s one Transport', () => {
  it('the one that plays has its tempo there', async () => {
    const slow = await newEditor(page, steady(60));
    const fast = await newEditor(page, steady(120));
    slow.engine.play(0);
    page.advance(1);
    expect(page.transport.bpm.value).toBeCloseTo(60, 9);
    fast.arrangement.setMusicalTime(steady(130));
    page.advance(1);
    expect(page.transport.bpm.value).toBeCloseTo(60, 9);
    fast.engine.dispose();
    page.advance(1);
    expect(page.transport.bpm.value).toBeCloseTo(60, 9);
  });
});
