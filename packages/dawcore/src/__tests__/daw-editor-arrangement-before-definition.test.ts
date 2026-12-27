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
import { createArrangement, EditorEngine, type Arrangement } from '@waveform-playlist/engine';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import '../elements/daw-track';
import type { DawEditorElement } from '../elements/daw-editor';
import { makeAudioBuffer, makeFakeAdapter } from './helpers/editor-harness';

const reported: unknown[] = [];
let handed: Arrangement;
let good: DawEditorElement;
let bad: DawEditorElement;
/** Set before the definition with the arrangement, in either order. */
const withTime: { editor: DawEditorElement; time: Arrangement['musicalTime'] }[] = [];
let withCallbacks: DawEditorElement;
let setInUpdate: DawEditorElement;
/** The page's own values are the ones of the arrangement handed in with them. */
const sameValues: DawEditorElement[] = [];
let playedAt480: DawEditorElement;
let bothChanging: DawEditorElement;
const shifted: string[] = [];
let setInBuild: DawEditorElement;
let wasUpdatedInBuild: boolean | undefined;
let failedUpdate: DawEditorElement;
const CHANGING = [
  { tick: 0, numerator: 3, denominator: 4 },
  { tick: 5760, numerator: 5, denominator: 4 },
];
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
  for (const [values, musicalTime] of [
    [{ bpm: 70 }, SEVENTY],
    [{ timeSignature: [7, 8] }, SEVENTY],
    [{ meterEntries: CHANGING }, { tempos: [], meters: CHANGING }],
  ] as const) {
    const editor = plainEditor();
    Object.assign(editor, values, { arrangement: createArrangement({ musicalTime }) });
    sameValues.push(editor);
  }
  // Its list and the page's are both changing ones, under an adapter at 480.
  bothChanging = plainEditor();
  // The second one clears the list of its own, which has none.
  for (const [editor, meterEntries] of [
    [bothChanging, CHANGING],
    [plainEditor(), null],
  ] as const) {
    const at480 = makeFakeAdapter().adapter;
    Object.assign(at480, { ppqn: 480 });
    const meters = [
      { tick: 0, numerator: 5, denominator: 4 },
      { tick: 4800, numerator: 3, denominator: 4 },
    ];
    const arrangement = createArrangement({ musicalTime: { tempos: [], meters } });
    Object.assign(editor, { arrangement, meterEntries, adapter: at480 });
  }

  playedAt480 = plainEditor();
  const played = createArrangement();
  new EditorEngine({ arrangement: played, ppqn: 480 }).dispose();
  Object.assign(playedAt480, { arrangement: played, meterEntries: CHANGING });

  setInBuild = plainEditor();
  const { adapter } = makeFakeAdapter();
  const clip = createClipFromSeconds({
    audioBuffer: makeAudioBuffer(2),
    start: 0,
    duration: 1,
  });
  // Called while the engine is built, in Lit's first update.
  (adapter.setTracks as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
    wasUpdatedInBuild = setInBuild.hasUpdated;
    setInBuild.bpm = 55;
  });
  Object.assign(setInBuild, {
    arrangement: createArrangement({
      musicalTime: SEVENTY,
      tracks: [createTrack({ name: 'Song', clips: [clip] })],
    }),
    adapter,
  });

  // Not in the document: the test waits for its first update.
  failedUpdate = document.createElement('daw-editor') as DawEditorElement;
  const meterEntries = new Proxy([], {
    get() {
      throw new Error('a list that cannot be read');
    },
  });
  Object.assign(failedUpdate, { meterEntries });

  const { warn } = console;
  vi.spyOn(console, 'warn').mockImplementation((...given: unknown[]) => {
    if (/other bars/.test(String(given[0]))) shifted.push(String(given[0]));
    else warn(...given);
  });
  await import('../elements/daw-editor');
  await good.updateComplete;
  await bad.updateComplete;
  await setInBuild.updateComplete;
  await bothChanging.updateComplete;
  vi.mocked(console.warn).mockRestore();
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

  it('the own one has them too when they are equal to those of the one played', () => {
    const [tempo, signature, list] = sameValues.map((editor) => {
      editor.arrangement = null as unknown as Arrangement;
      return editor;
    });
    expect(tempo.bpm).toBe(70);
    expect(signature.timeSignature).toEqual([7, 8]);
    expect(list.meterEntries).toEqual(CHANGING);
  });

  it('a list for the own one is not counted in the ppqn of the one played', () => {
    playedAt480.arrangement = null as unknown as Arrangement;
    expect(playedAt480.meterEntries).toEqual(CHANGING);
  });

  it('the page wrote the list of the own one, not the one of the arrangement handed in', async () => {
    expect(shifted).toEqual([]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    bothChanging.arrangement = null as unknown as Arrangement;
    await bothChanging.updateComplete;
    expect(bothChanging.meterEntries).toEqual(CHANGING);
    expect(warn.mock.calls.filter(([text]) => /other bars/.test(String(text)))).toHaveLength(1);
    warn.mockRestore();
  });

  it('a bpm set while the engine is built is on the one played', () => {
    expect(wasUpdatedInBuild).toBe(false); // it was called, in the first update
    expect(setInBuild.arrangement.musicalTime.tempos[0].bpm).toBe(55);
  });

  it('a bpm set after a first update that failed is on the one played', async () => {
    document.body.appendChild(failedUpdate);
    await expect(failedUpdate.updateComplete).rejects.toThrow('cannot be read');
    failedUpdate.arrangement = createArrangement({ musicalTime: SEVENTY });
    failedUpdate.bpm = 50;
    expect(failedUpdate.arrangement.musicalTime.tempos[0].bpm).toBe(50);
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
