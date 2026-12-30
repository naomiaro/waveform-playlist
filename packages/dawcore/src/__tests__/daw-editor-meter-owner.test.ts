/* eslint-disable @typescript-eslint/no-explicit-any */
// `timeSignature` and `meterEntries` ask the owner of the time signatures, the
// arrangement: they reach the adapter, and a change from anywhere is what the
// editor draws and reads. `bpm` follows the arrangement the same way.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NativePlayoutAdapter } from '@dawcore/transport';
import type { MeterChange } from '@waveform-playlist/core';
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

const meter = (beat: number, numerator: number, denominator: number): MeterChange => ({
  beat,
  numerator,
  denominator,
});
const THREE_FOUR = [meter(0, 3, 4)];
const CHANGING = [meter(0, 4, 4), meter(4, 7, 8)];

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
      beat: i * 4,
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
    expect(editor.shadowRoot.querySelector('daw-ruler').musicalTime.meters).toEqual(CHANGING);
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
    expect(editor._musicalTime.meters).toEqual(THREE_FOUR);
    expect(updated).toHaveBeenCalledWith('timeSignature', [4, 4]);
    expect(editor.timeSignature).toBe(editor.timeSignature);
  });

  it('several of them read as meterEntries, and the first as timeSignature', async () => {
    const { editor } = await mount();
    const meters = [meter(0, 3, 4), meter(6, 7, 8)];
    editor.arrangement.setMusicalTime({ tempos: [], meters });
    expect(editor.meterEntries).toEqual([meter(0, 3, 4), meter(6, 7, 8)]);
    expect(editor.timeSignature).toEqual([3, 4]);
  });
});

describe('an arrangement with tempos and time signatures, before an engine', () => {
  it('is what bpm, timeSignature and meterEntries read', async () => {
    const arrangement = createArrangement({
      musicalTime: { tempos: [{ beat: 0, bpm: 90 }], meters: THREE_FOUR },
    });
    const { editor } = await mount({ adapter: null, arrangement });
    expect(editor.bpm).toBe(90);
    expect(editor.timeSignature).toEqual([3, 4]);
    arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 70 }], meters: CHANGING });
    expect(editor.bpm).toBe(70);
    expect(editor.meterEntries).toEqual(CHANGING);
    expect(editor.meterEntries).toBe(arrangement.musicalTime.meters);
  });

  it('its beats are the ones of every engine, whatever its adapter counts in', async () => {
    const { editor } = await mount({ set: { meterEntries: CHANGING } });
    for (const ppqn of [480, 1000]) {
      const next = await reinsert(editor, native({ ppqn }));
      expect(editor.meterEntries).toEqual(CHANGING);
      expect(next.transport.getMeter((4 * ppqn) as never)).toEqual({
        numerator: 7,
        denominator: 8,
      });
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it('out of the page it is read as it was given, one frozen list for every read', async () => {
    const arrangement = createArrangement({ musicalTime: { tempos: [], meters: CHANGING } });
    const { editor } = await mount({ arrangement });
    editor.remove();
    await tick(2);
    expect(editor.meterEntries).toEqual(CHANGING);
    expect(editor.meterEntries).toBe(editor.meterEntries);
    expect([editor.meterEntries, editor.meterEntries[1]].every(Object.isFrozen)).toBe(true);
    const later = [meter(0, 4, 4), meter(8, 7, 8)];
    editor.meterEntries = later;
    expect(arrangement.musicalTime.meters).toEqual(later);
  });

  it('gives way to what the page set after it', async () => {
    const arrangement = createArrangement({
      musicalTime: { tempos: [{ beat: 0, bpm: 90 }], meters: THREE_FOUR },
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
    editor.arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 75 }], meters: [] });
    expect(editor.bpm).toBe(75);
    expect(adapter.transport.getTempo()).toBe(75);
  });
});
