import './helpers/realTone';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Tone from 'tone';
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

  // Tone keeps the last 1000 changes of its bpm, and counts its ticks from them.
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

  it('gets no warning for what another editor left', async () => {
    const { engine } = await newEditor(page, steady(90));
    engine.dispose();
    await newEditor(page, steady(100));
    expect(page.transport.bpm.value).toBeCloseTo(100, 9);
  });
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
