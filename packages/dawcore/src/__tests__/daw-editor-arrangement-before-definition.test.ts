/**
 * `editor.arrangement` set while <daw-editor> was not defined yet (#981): the
 * value is an own property of the plain element. The upgrade's connect sends
 * it through the setter; as a plain accessor it stayed shadowed, so
 * `editor.arrangement` returned the value while the editor played its own
 * arrangement (a reviewer's run on #989). An invalid value is reported and
 * the editor plays its own arrangement (maintainer's choice, #989): replayed
 * in Lit's first update instead, its TypeError stopped every update.
 *
 * A file of its own: <daw-editor> is defined partway through, and a
 * definition cannot be undone (skill unit-testing).
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { createArrangement, type Arrangement } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';
import '../elements/daw-track';
import type { DawEditorElement } from '../elements/daw-editor';
import { makeFakeAdapter } from './helpers/editor-harness';

const reported: unknown[] = [];
let handed: Arrangement;
let good: DawEditorElement;
let bad: DawEditorElement;
/** Set before the definition with the arrangement, in either order. */
const withTime: { editor: DawEditorElement; time: Arrangement['musicalTime'] }[] = [];
let withCallbacks: DawEditorElement;
let setInUpdate: DawEditorElement;
const SEVENTY: Arrangement['musicalTime'] = {
  tempos: [{ tick: 0, bpm: 70, interpolation: 'step' }],
  meters: [{ tick: 0, numerator: 7, denominator: 8 }],
};
let badAdapter: ReturnType<typeof makeFakeAdapter>['adapter'];

/** A plain <daw-editor> with one page track, in the document. */
function plainEditor(): DawEditorElement {
  const editor = document.createElement('daw-editor') as DawEditorElement;
  editor.innerHTML = '<daw-track name="Page"></daw-track>';
  document.body.appendChild(editor);
  return editor;
}

beforeAll(async () => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('reportError', (error: unknown) => reported.push(error));
  expect(customElements.get('daw-editor')).toBeUndefined();
  handed = createArrangement({
    tracks: [{ ...createTrack({ name: 'Handed', clips: [] }), id: 'handed-1' }],
  });
  good = plainEditor();
  (good as unknown as { arrangement: unknown }).arrangement = handed;
  bad = plainEditor();
  badAdapter = makeFakeAdapter().adapter;
  (bad as unknown as { adapter: unknown }).adapter = badAdapter;
  (bad as unknown as { arrangement: unknown }).arrangement = { not: 'an arrangement' };

  for (const time of [SEVENTY, { tempos: [], meters: [] }]) {
    for (const isArrangementFirst of [true, false]) {
      const editor = plainEditor();
      const arrangement = createArrangement({ musicalTime: time });
      if (isArrangementFirst) Object.assign(editor, { arrangement });
      Object.assign(editor, { bpm: 90, timeSignature: [3, 4] });
      if (!isArrangementFirst) Object.assign(editor, { arrangement });
      withTime.push({ editor, time });
    }
  }
  withCallbacks = plainEditor();
  Object.assign(withCallbacks, {
    bpm: 90,
    secondsToTicks: (seconds: number) => seconds,
    ticksToSeconds: (ticks: number) => ticks,
  });
  setInUpdate = plainEditor();
  Object.assign(setInUpdate, {
    arrangement: createArrangement({ musicalTime: SEVENTY }),
    firstUpdated(this: DawEditorElement) {
      this.bpm = 50;
    },
  });

  await import('../elements/daw-editor');
  await good.updateComplete;
  await bad.updateComplete;
});

afterAll(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('editor.arrangement set before <daw-editor> is defined', () => {
  it('a valid one is the arrangement the editor plays', () => {
    expect(Object.prototype.hasOwnProperty.call(good, 'arrangement')).toBe(false);
    expect(good.arrangement).toBe(handed);
    // The handed-in arrangement is played alone: the page's track waits.
    expect(good.tracks.map((t) => t.trackId)).toEqual(['handed-1']);
  });

  it('an invalid one is reported, and the editor plays its own arrangement', () => {
    expect(reported).toHaveLength(1);
    expect(reported[0]).toBeInstanceOf(TypeError);
    expect(Object.prototype.hasOwnProperty.call(bad, 'arrangement')).toBe(false);
    expect(bad.tracks.map((t) => t.name)).toEqual(['Page']);
  });

  it('an invalid one stops nothing else: the editor renders and takes its adapter', async () => {
    expect(bad.hasUpdated).toBe(true);
    expect(bad.adapter).toBe(badAdapter);
    expect(bad.engine).not.toBeNull();
    bad.requestUpdate();
    await expect(bad.updateComplete).resolves.toBe(true);
  });

  it('keeps its own tempo and time signature: what the page set is on the own one', () => {
    expect(withTime).toHaveLength(4);
    for (const { editor, time } of withTime) {
      expect(editor.arrangement.musicalTime).toEqual(time);
      expect(editor.bpm).toBe(time.tempos[0]?.bpm ?? 120);
      editor.arrangement = null as unknown as Arrangement;
      expect([editor.bpm, editor.timeSignature]).toEqual([90, [3, 4]]);
    }
  });

  it('a bpm set once the element is defined is on the one played', () => {
    const [{ editor }] = withTime;
    editor.arrangement = createArrangement({ musicalTime: SEVENTY });
    editor.bpm = 90;
    expect(editor.arrangement.musicalTime.tempos[0].bpm).toBe(90);
    // From the end of its first update on.
    expect(setInUpdate.arrangement.musicalTime.tempos[0].bpm).toBe(50);
  });

  it('with both tick callbacks a bpm set before the definition is only shown', () => {
    expect(withCallbacks.bpm).toBe(90);
    expect(withCallbacks.arrangement.musicalTime.tempos).toEqual([]);
  });

  it('after the upgrade, an invalid value throws to the caller', () => {
    expect(() => {
      (bad as unknown as { arrangement: unknown }).arrangement = { not: 'an arrangement' };
    }).toThrow(TypeError);
  });
});
