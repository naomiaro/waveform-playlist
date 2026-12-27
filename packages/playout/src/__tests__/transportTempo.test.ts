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

  it('a loop from less than a tick after a beat has what is on that beat', async () => {
    const { engine } = await newEditor(page, steady(120));
    const app = appBeats(page);
    const start = 1 + 0.5 / (2 * PPQN);
    engine.setLoopRegion(start, start + 0.9);
    engine.setLoopEnabled(true);
    engine.play(start);
    page.advance(3);
    const clips = heard(page).map((clip) => clip.beat);
    expect(new Set(clips)).toEqual(new Set([2, 3]));
    expect(app.map((event) => event.beat)).toEqual(clips);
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

  it('a new tempo at a pause: the play goes on from its beat', async () => {
    const { engine, arrangement } = await newEditor(page, steady(120));
    const app = appBeats(page);
    engine.play(0);
    page.advance(1.23);
    engine.pause();
    const beats = engine.getCurrentTime() * 2;
    const played = app.length;
    arrangement.setMusicalTime(steady(75));
    const { transport } = page;
    // Tone holds a whole tick at rest.
    expect(Math.abs(transport.ticks / transport.PPQ - beats)).toBeLessThan(1 / transport.PPQ);
    expect(engine.getCurrentTime()).toBeCloseTo((beats * 60) / 75, 7);
    page.advance(0.5);
    engine.play();
    page.advance(5);
    const later = heard(page).filter((clip) => clip.when > 11.7 && clip.offset < 1e-5);
    expect(later.map((clip) => clip.beat)).toEqual([3, 4, 5, 6, 7, 8]);
    expectSameTimes(later, app.slice(played));
  });

  it('a time signature that changes while it plays: the Transport has it, and goes on', async () => {
    const { engine, arrangement } = await newEditor(page, steady(120));
    const app = appBeats(page);
    engine.play(0);
    page.advance(0.4);
    const restarted = vi.fn();
    page.transport.on('start', restarted);
    page.transport.on('stop', restarted);
    arrangement.setMusicalTime({
      ...arrangement.musicalTime,
      meters: [{ tick: 0, numerator: 3, denominator: 4 }],
    });
    expect(page.transport.timeSignature).toBe(3);
    page.advance(3);
    expect(restarted).not.toHaveBeenCalled();
    expectSameTimes(heard(page), app);
  });

  // An engine asks for this only at rest.
  it('tempos the adapter is told while it plays wait for the next play', async () => {
    const { adapter, engine } = await newEditor(page, steady(120));
    engine.dispose({ keepAdapter: true });
    adapter.setMusicalTime?.(steady(120));
    adapter.play(0);
    page.advance(1);
    adapter.setMusicalTime?.(steady(60));
    page.advance(1);
    expect(page.transport.bpm.value).toBeCloseTo(120, 9);
    adapter.stop();
    adapter.play(0);
    page.advance(1);
    expect(page.transport.bpm.value).toBeCloseTo(60, 9);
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

  it('a little off does not start the Transport again: Tone catches up', async () => {
    const { engine } = await newEditor(page, steady(120));
    const loop: number[] = [];
    new Tone.Loop((time) => loop.push(time), '4n').start(0);
    engine.play(0);
    page.advance(0.4);
    const restarted = vi.fn();
    page.transport.on('start', restarted);
    page.transport.on('stop', restarted);
    for (const bpm of [126, 100, 150]) {
      page.transport.bpm.value = bpm;
      for (let i = 0; i < 50; i++) {
        page.advance(0.02);
        // Until it is seen, about 50 ms later, Tone runs at the app's.
        if (i < 5) continue;
        expect(page.transport.bpm.value).toBeGreaterThanOrEqual(60 - 1e-6);
        expect(page.transport.bpm.value).toBeLessThanOrEqual(240 + 1e-6);
      }
      expect(page.transport.bpm.value).toBeCloseTo(120, 9);
    }
    expect(warnings()).toHaveLength(3);
    expect(restarted).not.toHaveBeenCalled();
    expect(loop.length).toBeGreaterThan(5);
    loop.forEach((at, i) => expect(Math.abs(at - loop[0] - i / 2)).toBeLessThan(0.03));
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

  it('is left one tempo by an editor that is gone in the middle of its song', async () => {
    const { engine } = await newEditor(
      page,
      tempos({ tick: 0, bpm: 90 }, { tick: beat(4), bpm: 140 })
    );
    engine.play(0);
    page.advance(1.5);
    engine.dispose();
    page.advance(4);
    expect(page.transport.bpm.value).toBeCloseTo(90, 9);
    await newEditor(page, steady(100));
    expect(warnings()).toEqual([]);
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

type Editor = Awaited<ReturnType<typeof newEditor>>;

describe('an adapter of its own', () => {
  it('that is told null leaves the Transport to the app', async () => {
    const { adapter } = await newEditor(page, steady(90));
    adapter.setMusicalTime!(null);
    page.transport.bpm.value = 140;
    page.advance(0.3);
    expect(page.transport.bpm.value).toBeCloseTo(140, 6);
  });

  it('that is built again after its disposal has the tempo it was told', async () => {
    const { adapter, arrangement } = await newEditor(page, steady(90));
    adapter.dispose();
    page.transport.bpm.value = 140;
    adapter.setTracks(arrangement.getTracks() as never);
    await adapter.init();
    adapter.play(0);
    page.advance(0.3);
    expect(page.transport.bpm.value).toBeCloseTo(90, 6);
    expect(warnings()).toEqual([expect.stringContaining('to 140')]);
    adapter.dispose();
  });
});

describe('an app that runs Tone’s Transport itself', () => {
  it.each([
    ['stopped', (editor: Editor) => editor.engine.stop()],
    ['paused', (editor: Editor) => editor.engine.pause()],
    ['paused through the adapter', (editor: Editor) => editor.adapter.pause()],
    ['paused by the app', () => page.transport.pause()],
  ])('has no loop there from a play of the editor that is %s', async (_, end) => {
    const editor = await newEditor(page, steady(120));
    editor.engine.setLoopRegion(0, 1);
    editor.engine.setLoopEnabled(true);
    editor.engine.play(0);
    page.advance(1.5);
    expect(page.transport.loop).toBe(true);
    end(editor);
    page.advance(0.1);
    expect(page.transport.loop).toBe(false);
  });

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
  const toneBeat = () => page.transport.ticks / page.transport.PPQ;

  it('each rests at its own place', async () => {
    const slow = await newEditor(page, steady(60));
    const fast = await newEditor(page, steady(120));
    slow.adapter.seek(3);
    fast.adapter.seek(5);
    expect([slow, fast].map(({ adapter }) => adapter.getCurrentTime())).toEqual([3, 5]);
    fast.engine.play(1);
    page.advance(1);
    slow.adapter.seek(4);
    expect(slow.adapter.getCurrentTime()).toBe(4);
    expect(fast.adapter.getCurrentTime()).toBeCloseTo(2, 2);
    fast.engine.pause();
    expect(slow.adapter.getCurrentTime()).toBe(4);
  });

  it('goes to the one that told its tempo last, of two that are left', async () => {
    const first = await newEditor(page, steady(60));
    await newEditor(page, steady(80));
    const last = await newEditor(page, steady(120));
    first.arrangement.setMusicalTime(steady(70));
    last.adapter.seek(5);
    last.engine.dispose();
    expect(page.transport.bpm.value).toBeCloseTo(70, 9);
  });

  it('one that goes while another plays changes nothing, whoever told last', async () => {
    const plays = await newEditor(page, steady(60));
    const goes = await newEditor(page, steady(80));
    await newEditor(page, steady(120));
    plays.engine.play(0);
    page.advance(0.5);
    goes.engine.dispose();
    page.advance(0.5);
    expect(page.transport.bpm.value).toBeCloseTo(60, 9);
    expect(plays.adapter.getCurrentTime()).toBeCloseTo(1, 2);
  });

  it('one that goes while the other has it changes nothing', async () => {
    const slow = await newEditor(page, steady(60));
    const fast = await newEditor(page, steady(120));
    fast.adapter.seek(5);
    slow.engine.dispose();
    page.advance(0.1);
    expect(page.transport.bpm.value).toBeCloseTo(120, 9);
    expect(toneBeat()).toBeCloseTo(10, 6);
  });

  it('the Transport is on the beat of the one that moved last, at its tempo', async () => {
    const slow = await newEditor(page, steady(60));
    const fast = await newEditor(page, steady(120));
    fast.adapter.seek(5);
    expect(toneBeat()).toBeCloseTo(10, 6);
    slow.adapter.seek(3);
    expect(toneBeat()).toBeCloseTo(3, 6);
    page.advance(0.1);
    expect(page.transport.bpm.value).toBeCloseTo(60, 9);
  });

  it('goes to the other when the one that has it goes', async () => {
    const slow = await newEditor(page, steady(60));
    const fast = await newEditor(page, steady(120));
    slow.adapter.seek(3);
    fast.adapter.seek(5);
    fast.engine.dispose();
    page.advance(0.1);
    expect(page.transport.bpm.value).toBeCloseTo(60, 9);
    expect(toneBeat()).toBeCloseTo(3, 6);
    page.transport.bpm.value = 150;
    page.advance(0.1);
    expect(page.transport.bpm.value).toBeCloseTo(60, 9);
    expect(warnings()).toEqual([expect.stringContaining('to 150')]);
    slow.engine.dispose();
    page.transport.bpm.value = 150;
    page.advance(0.1);
    expect(page.transport.bpm.value).toBeCloseTo(150, 9);
  });

  it('the one that plays has its tempo and time signature there', async () => {
    const slow = await newEditor(page, steady(60));
    const fast = await newEditor(page, steady(120));
    slow.engine.play(0);
    page.advance(1);
    expect(page.transport.bpm.value).toBeCloseTo(60, 9);
    fast.arrangement.setMusicalTime({
      ...steady(130),
      meters: [{ tick: 0, numerator: 3, denominator: 4 }],
    });
    page.advance(1);
    expect(page.transport.bpm.value).toBeCloseTo(60, 9);
    expect(page.transport.timeSignature).toBe(4);
    fast.engine.dispose();
    page.advance(1);
    expect(page.transport.bpm.value).toBeCloseTo(60, 9);
  });
});
