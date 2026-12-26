import './helpers/realTone';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Tone from 'tone';
import { createToneAdapter } from '../TonePlayoutAdapter';
import { heard, newEditor, newPage, steady, type Page } from './helpers/song';

/** The adapter's `ppqn` is Tone's PPQ, so an app counts in the ticks of the clips. */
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
const warnings = () => warn.mock.calls.splice(0).map((args: unknown[]) => String(args[0]));

describe('an adapter with a ppqn', () => {
  it.each([
    [480, 90],
    [960, 97.31],
    [1000, 120],
  ])('%s: parts in ticks are on the clips of those ticks', async (ppqn, bpm) => {
    const { engine } = await newEditor(page, steady(bpm), { ppqn });
    const { transport } = page;
    expect(transport.PPQ).toBe(ppqn);
    const text: number[] = [];
    const object: number[] = [];
    const quarters: number[] = [];
    transport.schedule((time) => text.push(time), `${3 * ppqn}i`);
    transport.schedule((time) => object.push(time), Tone.Ticks(3 * ppqn));
    transport.schedule((time) => quarters.push(time), '0:3:0');
    engine.play(0);
    page.advance(3);
    const clip = heard(page).find(({ beat }) => beat === 3);
    for (const fired of [text, object, quarters]) {
      expect(fired).toEqual([expect.closeTo(clip?.when ?? NaN, 6)]);
    }
  });

  it('keeps what the app has set of the swing, the loop and the bpm', () => {
    const { transport } = page;
    transport.bpm.value = 100;
    transport.swingSubdivision = '16n';
    transport.setLoopPoints('1:0:0', '2:0:0');
    createToneAdapter({ ppqn: 960 });
    expect(transport.PPQ).toBe(960);
    expect(transport.bpm.value).toBeCloseTo(100, 9);
    expect(transport.swingSubdivision).toBe('16n');
    expect(transport.toTicks(transport.loopStart)).toBe(4 * 960);
    expect(transport.toTicks(transport.loopEnd)).toBe(8 * 960);
  });

  it.each([undefined, null])('%s: Tone’s PPQ is not touched', (ppqn) => {
    page.transport.PPQ = 480;
    const adapter = createToneAdapter({ ppqn: ppqn as undefined });
    expect(page.transport.PPQ).toBe(480);
    expect(adapter.ppqn).toBe(192);
  });
});

describe('a Transport that already counts in another PPQ', () => {
  it.each<[string, () => void]>([
    ['an event', () => page.transport.schedule(() => {}, '1:0:0')],
    ['a loop', () => new Tone.Loop(() => {}, '4n').start(0)],
    ['a play', () => page.transport.start()],
  ])(
    'is left as it is with %s on it, with one warning; the clips are on the beat',
    async (_, use) => {
      use();
      const { engine, adapter } = await newEditor(page, steady(90), { ppqn: 960 });
      expect(page.transport.PPQ).toBe(192);
      expect(adapter.ppqn).toBe(960);
      const texts = warnings();
      expect(texts).toHaveLength(1);
      expect(texts[0]).toContain('960');
      expect(texts[0]).toContain('192');
      page.transport.stop();
      const app: number[] = [];
      page.transport.schedule((time) => app.push(time), `${3 * 192}i`);
      engine.play(0);
      page.advance(3);
      const clip = heard(page).find(({ beat }) => beat === 3);
      expect(app).toEqual([expect.closeTo(clip?.when ?? NaN, 6)]);
    }
  );

  it('a second adapter with the same ppqn changes nothing', async () => {
    const { engine } = await newEditor(page, steady(90), { ppqn: 960 });
    createToneAdapter({ ppqn: 960 }).dispose();
    engine.play(0);
    page.advance(3);
    expect(page.transport.PPQ).toBe(960);
    expect(heard(page)).toHaveLength(5);
  });

  it('one with another is refused while the first is in use, also with no track', async () => {
    const { engine } = await newEditor(page, steady(90), { ppqn: 960, tracks: 0 });
    createToneAdapter({ ppqn: 480 });
    expect(page.transport.PPQ).toBe(960);
    expect(warnings()).toHaveLength(1);
    engine.dispose();
    createToneAdapter({ ppqn: 480 });
    expect(page.transport.PPQ).toBe(480);
  });

  it('a ppqn Tone could not keep up with stays the adapter’s own', () => {
    const adapter = createToneAdapter({ ppqn: 1_000_000 });
    expect(adapter.ppqn).toBe(1_000_000);
    expect(page.transport.PPQ).toBe(192);
    expect(warnings()).toHaveLength(1);
  });

  it('an app that sets the PPQ itself: the clips go on, and the beats of new parts are theirs', async () => {
    const { engine } = await newEditor(page, steady(120));
    engine.play(0);
    page.advance(1.23);
    page.transport.PPQ = 480;
    page.advance(0.1);
    const app: number[] = [];
    page.transport.schedule((time) => app.push(time), '0:6:0');
    page.advance(3);
    const clips = heard(page);
    clips.forEach(({ beat, when }) => expect(when).toBeCloseTo(clips[0].when + beat / 2, 9));
    expect(clips.map(({ beat }) => beat)).toEqual(clips.map((_, i) => i));
    expect(app).toEqual([expect.closeTo(clips[6].when, 6)]);
  });
});
