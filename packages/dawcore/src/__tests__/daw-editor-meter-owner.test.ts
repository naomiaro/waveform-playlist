/* eslint-disable @typescript-eslint/no-explicit-any */
// `timeSignature` and `meterEntries` ask the owner of the time signatures, the
// arrangement: they reach the adapter, and a change from anywhere is what the
// editor draws and reads. `bpm` follows the arrangement the same way.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NativePlayoutAdapter } from '@dawcore/transport';
import type { MeterEntry } from '@waveform-playlist/core';
import { createArrangement, type Arrangement } from '@waveform-playlist/engine';
import { mountEditor, stubPeakPipeline, tick } from './helpers/editor-harness';
import { native } from './helpers/native-adapter';

beforeAll(async () => {
  await import('../elements/daw-editor');
});
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
const editors: HTMLElement[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const meter = (tick: number, numerator: number, denominator: number): MeterEntry => ({
  tick,
  numerator,
  denominator,
});
const THREE_FOUR = [meter(0, 3, 4)];
const CHANGING = [meter(0, 4, 4), meter(3840, 7, 8)];

async function mount(
  options: {
    adapter?: NativePlayoutAdapter | null;
    arrangement?: Arrangement;
    set?: Record<string, unknown>;
  } = {}
) {
  const { adapter = native(), arrangement, set = {} } = options;
  const editor: any = await mountEditor({
    adapter: adapter as any,
    before: (e: any) => {
      stubPeakPipeline(e);
      if (arrangement) e.arrangement = arrangement;
      Object.assign(e, set);
    },
  });
  editors.push(editor);
  return { editor, adapter: adapter as NativePlayoutAdapter };
}

async function reinsert(editor: any, adapter = native()) {
  const parent = editor.parentNode;
  editor.remove();
  await tick(2);
  editor.adapter = adapter;
  parent.appendChild(editor);
  await tick(2);
  return adapter;
}

describe('a meter the page sets', () => {
  it('reaches the adapter and the arrangement, set before or after the engine is built', async () => {
    const { editor, adapter } = await mount({ set: { timeSignature: [3, 4] } });
    expect(editor.arrangement.musicalTime.meters).toEqual(THREE_FOUR);
    expect(adapter.transport.getMeter()).toEqual({ numerator: 3, denominator: 4 });
    editor.meterEntries = CHANGING;
    expect(editor.arrangement.musicalTime.meters).toEqual(CHANGING);
    expect(adapter.transport.getMeter(3840 as never)).toEqual({ numerator: 7, denominator: 8 });
    expect(editor.timeSignature).toEqual([4, 4]);
    editor.meterEntries = THREE_FOUR;
    expect(editor.arrangement.musicalTime.meters).toEqual(THREE_FOUR);
    editor.timeSignature = null;
    expect(editor.arrangement.musicalTime.meters).toEqual([meter(0, 4, 4)]);
    expect(editor.arrangement.musicalTime.tempos).toEqual([]);
  });

  it('is not asked for when the page set none', async () => {
    const { editor } = await mount();
    expect(editor.arrangement.musicalTime.meters).toEqual([]);
    expect(editor.timeSignature).toEqual([4, 4]);
    expect(editor.meterEntries).toBeUndefined();
  });

  it('gives way to a later one of the arrangement, over a new engine too', async () => {
    const { editor } = await mount({ set: { timeSignature: [3, 4] } });
    const seven = [meter(0, 7, 8)];
    editor.arrangement.setMusicalTime({ tempos: [], meters: seven });
    expect(editor.timeSignature).toEqual([7, 8]);
    const next = await reinsert(editor);
    expect(editor.arrangement.musicalTime.meters).toEqual(seven);
    expect(next.transport.getMeter()).toEqual({ numerator: 7, denominator: 8 });
  });

  it('a swap: an arrangement keeps its own, and is at 4/4 when it has none', async () => {
    const { editor, adapter } = await mount({ set: { timeSignature: [3, 4] } });
    const other = createArrangement({
      musicalTime: { tempos: [], meters: [meter(0, 7, 4)] },
    });
    editor.arrangement = other;
    expect(editor.timeSignature).toEqual([7, 4]);
    expect(other.musicalTime.meters).toEqual([meter(0, 7, 4)]);
    editor.arrangement = createArrangement();
    expect(editor.timeSignature).toEqual([4, 4]);
    expect(adapter.transport.getMeter()).toEqual({ numerator: 4, denominator: 4 });
  });

  it('gives way to an arrangement that is cleared: 4/4 is drawn and counted, over a new engine too', async () => {
    const { editor, adapter } = await mount({ set: { timeSignature: [3, 4] } });
    const clear = () =>
      editor.arrangement.setMusicalTime({ ...editor.arrangement.musicalTime, meters: [] });
    clear();
    expect(editor.timeSignature).toEqual([4, 4]);
    expect(adapter.transport.getMeter()).toEqual({ numerator: 4, denominator: 4 });
    const next = await reinsert(editor);
    expect(editor.timeSignature).toEqual([4, 4]);
    expect(next.transport.getMeter()).toEqual({ numerator: 4, denominator: 4 });
    // A list that was cleared does not come back with a time signature.
    editor.meterEntries = CHANGING;
    clear();
    expect(editor.meterEntries).toBeUndefined();
    editor.timeSignature = [6, 4];
    expect(editor.arrangement.musicalTime.meters).toEqual([meter(0, 6, 4)]);
    expect(editor.timeSignature).toEqual([6, 4]);
  });

  it('timeSignature does not bring back a list of the page that was replaced', async () => {
    const { editor, adapter } = await mount({ set: { meterEntries: CHANGING } });
    editor.arrangement.setMusicalTime({ tempos: [], meters: [meter(0, 7, 4)] });
    expect(editor.meterEntries).toBeUndefined();
    editor.meterEntries = null; // there is no list to clear
    expect(editor.timeSignature).toEqual([7, 4]);
    editor.meterEntries = CHANGING;
    editor.arrangement.setMusicalTime({ tempos: [], meters: [meter(0, 7, 4)] });
    editor.timeSignature = [6, 4];
    expect(editor.arrangement.musicalTime.meters).toEqual([meter(0, 6, 4)]);
    expect(adapter.transport.getMeter(3840 as never)).toEqual({ numerator: 6, denominator: 4 });
    expect(editor.timeSignature).toEqual([6, 4]);
    expect(editor.meterEntries).toBeUndefined();
  });

  it('out of the page, the last one wins too: of the page, or of the app', async () => {
    const { editor } = await mount();
    const parent = editor.parentNode;
    const seven = { tempos: [], meters: [meter(0, 7, 4)] };
    editor.remove();
    await tick(2);
    editor.arrangement.setMusicalTime(seven);
    editor.timeSignature = [3, 4];
    editor.adapter = native();
    parent.appendChild(editor);
    await tick(2);
    expect(editor.arrangement.musicalTime.meters).toEqual(THREE_FOUR);
    editor.remove();
    await tick(2);
    editor.timeSignature = [5, 4];
    editor.arrangement.setMusicalTime(seven);
    editor.adapter = native();
    parent.appendChild(editor);
    await tick(2);
    expect(editor.arrangement.musicalTime.meters).toEqual(seven.meters);
  });

  it('that an adapter cannot count is not named when the arrangement has its own', async () => {
    const { editor } = await mount({ set: { timeSignature: [5, 32] } });
    editor.arrangement.setMusicalTime({ tempos: [], meters: [meter(0, 7, 4)] });
    warn.mockClear();
    await reinsert(editor, native({ ppqn: 100 }));
    expect(editor.timeSignature).toEqual([7, 4]);
    expect(warn.mock.calls.flat().join(' ')).not.toContain('timeSignature');
  });

  it('timeSignature does not replace several time signatures, whoever set them', async () => {
    const { editor } = await mount();
    editor.meterEntries = CHANGING;
    editor.timeSignature = [3, 4];
    expect(editor.arrangement.musicalTime.meters).toEqual(CHANGING);
    expect(String(warn.mock.calls[0][0])).toMatch(/timeSignature \[3, 4\] ignored: .*meterEntries/);
    // Nor asked of the next engine: it was refused.
    warn.mockClear();
    await reinsert(editor);
    expect(warn).not.toHaveBeenCalled();
    expect(editor.arrangement.musicalTime.meters).toEqual(CHANGING);
    expect(editor.timeSignature).toEqual([4, 4]);
    editor.meterEntries = THREE_FOUR;
    expect(editor.arrangement.musicalTime.meters).toEqual(THREE_FOUR);
  });

  it('what is read can be set again: no warning, and nothing changes', async () => {
    const tempos = [120, 60].map((bpm, i) => ({
      tick: i * 3840,
      bpm,
      interpolation: 'step' as const,
    }));
    const arrangement = createArrangement({ musicalTime: { tempos, meters: CHANGING } });
    const { editor } = await mount({ arrangement });
    const before = arrangement.musicalTime;
    const { bpm, timeSignature, meterEntries } = editor;
    Object.assign(editor, { bpm, timeSignature, meterEntries });
    expect(arrangement.musicalTime).toBe(before);
    expect(warn).not.toHaveBeenCalled();
  });

  it('one time signature after several: the list is cleared first', async () => {
    const { editor } = await mount();
    editor.meterEntries = CHANGING;
    editor.meterEntries = undefined;
    editor.timeSignature = [6, 4];
    expect(editor.arrangement.musicalTime.meters).toEqual([meter(0, 6, 4)]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a list that starts with the time signature there was is drawn', async () => {
    const { editor } = await mount({ set: { timeSignature: [4, 4], scaleMode: 'beats' } });
    editor.setAttribute('timescale', '');
    await editor.updateComplete;
    const updated = vi.spyOn(editor, 'updated');
    editor.meterEntries = CHANGING;
    await editor.updateComplete;
    expect(updated.mock.calls.some(([map]: any) => map.has('meterEntries'))).toBe(true);
    expect(editor.shadowRoot.querySelector('daw-ruler').meterEntries).toEqual(CHANGING);
  });

  it('meterEntries cleared clears a list set elsewhere too', async () => {
    const { editor } = await mount();
    editor.arrangement.setMusicalTime({ tempos: [], meters: CHANGING });
    editor.meterEntries = null;
    expect(editor.arrangement.musicalTime.meters).toEqual([meter(0, 4, 4)]);
  });

  it('nor at a build: an arrangement with several keeps them, with a warning', async () => {
    const arrangement = createArrangement({ musicalTime: { tempos: [], meters: CHANGING } });
    const { editor } = await mount({ arrangement, set: { timeSignature: [3, 4] } });
    expect(editor.meterEntries).toEqual(CHANGING);
    expect(
      warn.mock.calls.some(([text]: unknown[]) =>
        /timeSignature \[3, 4\] ignored/.test(String(text))
      )
    ).toBe(true);
    warn.mockClear();
    await reinsert(editor);
    expect(warn).not.toHaveBeenCalled(); // refused once, it is not asked for again
  });

  it('leaves the tempo as it is', async () => {
    const { editor } = await mount();
    editor.engine.setTempo(90);
    editor.remove();
    await tick(2);
    editor.timeSignature = [3, 4];
    editor.adapter = native();
    document.body.appendChild(editor);
    await tick(2);
    expect(editor.bpm).toBe(90);
    expect(editor.arrangement.musicalTime.meters).toEqual(THREE_FOUR);
  });
});

describe('a meter set elsewhere', () => {
  it('on the arrangement is what the editor reads and draws', async () => {
    const { editor } = await mount();
    const updated = vi.spyOn(editor, 'requestUpdate');
    editor.arrangement.setMusicalTime({ tempos: [], meters: THREE_FOUR });
    expect(editor.timeSignature).toEqual([3, 4]);
    expect(editor.meterEntries).toBeUndefined();
    expect(editor._meterEntries).toEqual(THREE_FOUR);
    expect(updated).toHaveBeenCalledWith('timeSignature', [4, 4]);
    expect(editor.timeSignature).toBe(editor.timeSignature);
  });

  it('several of them read as meterEntries, and the first as timeSignature', async () => {
    const { editor } = await mount();
    const meters = [meter(0, 3, 4), meter(5760, 7, 8)];
    editor.arrangement.setMusicalTime({ tempos: [], meters });
    expect(editor.meterEntries).toEqual([meter(0, 3, 4), meter(5760, 7, 8)]);
    expect(editor.timeSignature).toEqual([3, 4]);
  });
});

describe('an arrangement with tempos and time signatures, before an engine', () => {
  it('is what bpm, timeSignature and meterEntries read', async () => {
    const arrangement = createArrangement({
      musicalTime: { tempos: [{ tick: 0, bpm: 90 }], meters: THREE_FOUR },
    });
    const { editor } = await mount({ adapter: null, arrangement });
    expect(editor.bpm).toBe(90);
    expect(editor.timeSignature).toEqual([3, 4]);
    arrangement.setMusicalTime({ tempos: [{ tick: 0, bpm: 70 }], meters: CHANGING });
    expect(editor.bpm).toBe(70);
    expect(editor.meterEntries).toEqual(CHANGING);
    expect(editor.meterEntries).toBe(arrangement.musicalTime.meters);
  });

  describe('a list written for another ppqn than the adapter counts in', () => {
    const shifted = () =>
      warn.mock.calls
        .map(([text]: any) => String(text))
        .filter((text: string) => /other bars/.test(text));
    const LATER = [meter(0, 4, 4), meter(3840, 3, 4)];

    it('keeps its ticks, with a warning', async () => {
      const { editor } = await mount({
        adapter: native({ ppqn: 480 }),
        set: { meterEntries: LATER },
      });
      expect(editor.meterEntries).toEqual(LATER);
      expect(shifted()).toHaveLength(1);
      expect(shifted()[0]).toMatch(/at ppqn 960 .*at ppqn 480, the engine's/);
      await reinsert(editor, native({ ppqn: 1920 })); // converted from here on
      expect(shifted()).toHaveLength(1);
      expect(editor.meterEntries).toEqual([meter(0, 4, 4), meter(15360, 3, 4)]);
    });

    it('set between two engines it is converted, without a warning', async () => {
      const { editor } = await mount();
      editor.remove();
      await tick(2);
      editor.meterEntries = LATER;
      editor.adapter = native({ ppqn: 480 });
      document.body.appendChild(editor);
      await tick(2);
      expect(editor.meterEntries).toEqual([meter(0, 4, 4), meter(1920, 3, 4)]);
      expect(shifted()).toEqual([]);
    });

    it('also when a tempo came after it, and when another arrangement was played first', async () => {
      const { editor } = await mount({ adapter: null, set: { meterEntries: LATER, bpm: 90 } });
      editor.arrangement = createArrangement();
      editor.adapter = native({ ppqn: 480 });
      await tick(2);
      expect(shifted()).toEqual([]);
      editor.arrangement = null;
      await tick(2);
      expect(editor.meterEntries).toEqual(LATER);
      expect(shifted()).toHaveLength(1);
    });

    it('it was written for the ppqn the page had, also once the attribute is removed', async () => {
      for (const [ppqn, warnings] of [
        [480, 0],
        [960, 1],
      ]) {
        warn.mockClear();
        const { editor } = await mount({ adapter: null, set: { ppqn: 480, meterEntries: LATER } });
        editor.ppqn = null; // what a removed attribute sets
        expect(editor.ppqn).toBe(960);
        editor.adapter = native({ ppqn });
        await tick(2);
        expect(editor.meterEntries).toEqual(LATER);
        expect(shifted()).toHaveLength(warnings);
      }
    });

    it('also when the page gives the list the arrangement has', async () => {
      const arrangement = createArrangement({ musicalTime: { tempos: [], meters: LATER } });
      await mount({ adapter: native({ ppqn: 480 }), arrangement, set: { meterEntries: LATER } });
      expect(shifted()).toHaveLength(1);
    });

    it('also when the ppqn is the one of an engine before, kept for an adapter with an invalid one', async () => {
      const { editor } = await mount({ adapter: null, set: { meterEntries: LATER } });
      editor.arrangement = createArrangement();
      editor.adapter = native({ ppqn: 480 });
      await tick(2);
      editor.remove();
      await tick(2);
      const adapter = native({ ppqn: 480 });
      Object.defineProperty(adapter, 'ppqn', { value: 0 });
      editor.arrangement = null;
      editor.adapter = adapter;
      document.body.appendChild(editor);
      await tick(2);
      expect(editor.ppqn).toBe(480);
      expect(editor.meterEntries).toEqual(LATER);
      expect(shifted()).toHaveLength(1);
    });

    it('no warning for a list a listener put in the place of the one of the page', async () => {
      const { editor } = await mount({ adapter: null });
      const { arrangement } = editor;
      const others = [meter(0, 5, 4), meter(4800, 3, 4)];
      const stop = arrangement.subscribe(() => {
        stop();
        arrangement.setMusicalTime({ tempos: [], meters: others });
      });
      editor.meterEntries = LATER;
      editor.adapter = native({ ppqn: 480 });
      await tick(2);
      expect(editor.meterEntries).toEqual(others);
      expect(shifted()).toEqual([]);
    });

    it.each([
      ['the page set that ppqn before it', 480, { ppqn: 480, meterEntries: LATER }],
      ['the page set that ppqn after it', 480, { meterEntries: LATER, ppqn: 480 }],
      ['the adapter counts in the same', 960, { meterEntries: LATER }],
      ['there is one time signature', 480, { timeSignature: [3, 4] }],
      ['it is left out, which has a warning of its own', 1000, { meterEntries: LATER }],
    ])('no warning when %s', async (_when, ppqn, set) => {
      await mount({ adapter: native({ ppqn }), set });
      expect(shifted()).toEqual([]);
    });

    it('no warning for a list on an arrangement, whose ticks are the ones of the adapter', async () => {
      const arrangement = createArrangement({ musicalTime: { tempos: [], meters: LATER } });
      await mount({ adapter: native({ ppqn: 480 }), arrangement, set: { ppqn: 960 } });
      expect(shifted()).toEqual([]);
    });
  });

  it('after an engine they are read in ticks of the ppqn of the page, which has to count them', async () => {
    const arrangement = createArrangement({ musicalTime: { tempos: [], meters: CHANGING } });
    const { editor } = await mount({ arrangement });
    editor.remove();
    await tick(2);
    editor.ppqn = 1; // an eighth is half a tick
    expect(editor.ppqn).toBe(960);
    editor.ppqn = 1000;
    expect(editor.ppqn).toBe(1000);
    expect(editor.meterEntries).toBe(editor.meterEntries); // one list, not one for each read
    const [, seven] = editor.meterEntries;
    expect(seven).toEqual(meter(4000, 7, 8));
    expect([editor.meterEntries, seven].every(Object.isFrozen)).toBe(true);
    // Given in the ticks they are read in.
    editor.meterEntries = [meter(0, 4, 4), meter(8000, 7, 8)];
    expect(arrangement.musicalTime.meters).toEqual([meter(0, 4, 4), meter(7680, 7, 8)]);
    editor.meterEntries = [meter(0, 4, 4), meter(4000, 7, 8)];
    editor.adapter = native({ ppqn: 1000 });
    document.body.appendChild(editor);
    await tick(2);
    expect(editor.ppqn).toBe(1000);
    expect(editor.meterEntries).toEqual([meter(0, 4, 4), meter(4000, 7, 8)]);
  });

  it('gives way to what the page set after it', async () => {
    const arrangement = createArrangement({
      musicalTime: { tempos: [{ tick: 0, bpm: 90 }], meters: THREE_FOUR },
    });
    const { editor } = await mount({
      adapter: null,
      arrangement,
      set: { bpm: 100, timeSignature: [5, 4] },
    });
    expect(editor.bpm).toBe(100);
    expect(editor.timeSignature).toEqual([5, 4]);
  });
});

describe('bpm', () => {
  it('follows the arrangement; a tempo set on the transport itself is refused', async () => {
    const { editor, adapter } = await mount();
    expect(() => adapter.transport.setTempo(60)).toThrow(/arrangement\.setMusicalTime/);
    expect(editor.bpm).toBe(120);
    editor.arrangement.setMusicalTime({ tempos: [{ tick: 0, bpm: 75 }], meters: [] });
    expect(editor.bpm).toBe(75);
    expect(adapter.transport.getTempo()).toBe(75);
  });
});
