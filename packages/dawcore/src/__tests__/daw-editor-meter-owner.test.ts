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
    expect(adapter.musicalTime.meters).toEqual(THREE_FOUR);
    editor.meterEntries = CHANGING;
    expect(adapter.musicalTime.meters).toEqual(CHANGING);
    expect(editor.arrangement.musicalTime.meters).toEqual(CHANGING);
    expect(editor.timeSignature).toEqual([3, 4]);
    editor.meterEntries = null;
    expect(adapter.musicalTime.meters).toEqual(THREE_FOUR);
    editor.timeSignature = null;
    expect(adapter.musicalTime.meters).toEqual([meter(0, 4, 4)]);
    expect(adapter.musicalTime.tempos).toEqual([]);
  });

  it('is not asked for when the page set none', async () => {
    const { editor, adapter } = await mount();
    expect(adapter.musicalTime.meters).toEqual([]);
    expect(editor.timeSignature).toEqual([4, 4]);
    expect(editor.meterEntries).toBeUndefined();
  });

  it('is given to each new engine, as a bpm of the page is', async () => {
    const { editor, adapter } = await mount({ set: { timeSignature: [3, 4] } });
    adapter.transport.setMeter(7, 8);
    expect(editor.timeSignature).toEqual([7, 8]);
    const next = await reinsert(editor);
    expect(next.musicalTime.meters).toEqual(THREE_FOUR);
    expect(editor.timeSignature).toEqual([3, 4]);
  });

  it('timeSignature does not replace several time signatures it did not set', async () => {
    const { editor, adapter } = await mount();
    editor.arrangement.setMusicalTime({ tempos: [], meters: CHANGING });
    editor.timeSignature = [3, 4];
    expect(adapter.musicalTime.meters).toEqual(CHANGING);
    expect(String(warn.mock.calls[0][0])).toMatch(/timeSignature \[3, 4\] ignored: .*meterEntries/);
    // Nor asked of the next engine: it was refused.
    warn.mockClear();
    const next = await reinsert(editor);
    expect(warn).not.toHaveBeenCalled();
    expect(next.musicalTime.meters).toEqual(CHANGING);
    expect(editor.timeSignature).toEqual([4, 4]);
    editor.meterEntries = THREE_FOUR;
    expect(next.musicalTime.meters).toEqual(THREE_FOUR);
  });

  it('meterEntries cleared clears a list set elsewhere too', async () => {
    const { editor, adapter } = await mount();
    editor.arrangement.setMusicalTime({ tempos: [], meters: CHANGING });
    editor.meterEntries = null;
    expect(adapter.musicalTime.meters).toEqual([meter(0, 4, 4)]);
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

  it('does not take the tempo of the next adapter with it', async () => {
    const { editor } = await mount();
    editor.engine.setTempo(90);
    editor.remove();
    await tick(2);
    editor.timeSignature = [3, 4];
    editor.adapter = native({ tempo: 60 });
    document.body.appendChild(editor);
    await tick(2);
    expect(editor.bpm).toBe(60);
    expect(editor.adapter.musicalTime.meters).toEqual(THREE_FOUR);
  });
});

describe('a meter set elsewhere', () => {
  it.each<[string, (editor: any, adapter: NativePlayoutAdapter) => void]>([
    ['on the transport', (_, adapter) => adapter.transport.setMeter(3, 4)],
    ['on the arrangement', (e) => e.arrangement.setMusicalTime({ tempos: [], meters: THREE_FOUR })],
  ])('%s is what the editor reads and draws', async (_name, change) => {
    const { editor, adapter } = await mount();
    const updated = vi.spyOn(editor, 'requestUpdate');
    change(editor, adapter);
    expect(editor.timeSignature).toEqual([3, 4]);
    expect(editor.meterEntries).toBeUndefined();
    expect(editor._meterEntries).toEqual(THREE_FOUR);
    expect(updated).toHaveBeenCalledWith('timeSignature', [4, 4]);
    expect(editor.timeSignature).toBe(editor.timeSignature);
  });

  it('several of them read as meterEntries, and the first as timeSignature', async () => {
    const { editor, adapter } = await mount();
    adapter.musicalTime = { tempos: [], meters: [meter(0, 3, 4), meter(5760, 7, 8)] };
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
  });

  it('refuses a ppqn they cannot use; the ppqn of an adapter counts them in its own ticks', async () => {
    const arrangement = createArrangement({ musicalTime: { tempos: [], meters: CHANGING } });
    const { editor } = await mount({ arrangement });
    editor.remove();
    await tick(2);
    editor.ppqn = 1000;
    expect(editor.ppqn).toBe(960);
    editor.adapter = native({ ppqn: 1000 });
    document.body.appendChild(editor);
    await tick(2);
    expect(editor.ppqn).toBe(1000);
    expect(editor.meterEntries).toEqual([meter(0, 4, 4), meter(4000, 7, 8)]);
  });

  it('gives way to what the page set', async () => {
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
  it('follows a tempo set on the transport itself', async () => {
    const { editor, adapter } = await mount();
    adapter.transport.setTempo(60);
    expect(editor.bpm).toBe(60);
    editor.arrangement.setMusicalTime({ tempos: [{ tick: 0, bpm: 75 }], meters: [] });
    expect(editor.bpm).toBe(75);
    expect(adapter.transport.getTempo()).toBe(75);
  });
});
