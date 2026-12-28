// What places a track's clips when the tempo changes: `<daw-track timebase>`,
// `addTrack` and `updateTrack`, and the editor's `scale-mode` for an audio
// track that does not say.
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import {
  makeAudioBuffer,
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  settle,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';

beforeAll(async () => {
  await import('../index');
});

const editors: HTMLElement[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.remove();
  restoreFetch();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const NOTES = [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 }];
const CLIP = '<daw-audio-clip src="/a.wav" start="2" duration="1"></daw-audio-clip>';

async function mount({ track = '', editor: attributes = {}, adapter = true } = {}) {
  stubFetch({ '/a.wav': 'ok' });
  const editor: any = await mountEditor({
    adapter: adapter ? makeFakeAdapter({ sampleRate: 48000 }).adapter : (null as any),
    before: (e) => {
      stubPeakPipeline(e);
      for (const [name, value] of Object.entries(attributes)) e.setAttribute(name, String(value));
    },
    html: `<daw-track name="T" ${track}>${CLIP}</daw-track>`,
  });
  editors.push(editor);
  await settle(editor);
  const el: any = editor.querySelector('daw-track');
  return { editor, el, held: () => editor.arrangement.getTracks()[0] };
}
const startAfter = (editor: any, bpm: number, index = 0) => {
  editor.bpm = bpm;
  return editor.arrangement.getTracks()[index].clips[0].start;
};
const warnings = () => vi.spyOn(console, 'warn').mockImplementation(() => {});

describe('an audio track goes by its timebase, else by scale-mode', () => {
  it.each([
    ['', 'temporal', 2],
    ['', 'beats', 4],
    ['timebase="ticks"', 'temporal', 4],
    ['timebase="seconds"', 'beats', 2],
  ])('%s in %s: the clip at 2 s is at %d s at half the tempo', async (track, mode, start) => {
    const { editor } = await mount({ track, editor: { 'scale-mode': mode } });
    expect(startAfter(editor, 60)).toBe(start);
  });

  it('a new scale-mode moves nothing; a tempo set next in the same task goes by it', async () => {
    const { editor, held } = await mount();
    editor.scaleMode = 'beats';
    expect(held().clips[0].start).toBe(2);
    expect(startAfter(editor, 60)).toBe(4);
    editor.setAttribute('scale-mode', 'temporal');
    expect(startAfter(editor, 120)).toBe(4);
  });

  it('scale-mode set with no engine counts for the next one', async () => {
    const { editor } = await mount({ adapter: false });
    editor.scaleMode = 'beats';
    editor.adapter = makeFakeAdapter({ sampleRate: 48000 }).adapter;
    await settle(editor);
    expect(startAfter(editor, 60)).toBe(4);
  });

  it('scale-mode still draws the editor again', async () => {
    const { editor } = await mount();
    await editor.updateComplete;
    editor.scaleMode = 'beats';
    expect(editor.isUpdatePending).toBe(true);
  });

  it('an arrangement handed in goes by the scale-mode of the editor that plays it', async () => {
    const { editor } = await mount({ editor: { 'scale-mode': 'beats' } });
    const clip = createClipFromSeconds({ audioBuffer: makeAudioBuffer(9), start: 2, duration: 1 });
    editor.arrangement = createArrangement({ tracks: [createTrack({ name: 't', clips: [clip] })] });
    await tick(2);
    expect(startAfter(editor, 60)).toBe(4);
  });

  it('a MIDI track goes by ticks in both modes', async () => {
    const { editor } = await mount();
    await editor.addTrack({ kind: 'midi', clips: [{ midiNotes: NOTES, start: 2, duration: 1 }] });
    expect(startAfter(editor, 60, 1)).toBe(4);
  });
});

describe('<daw-track timebase>', () => {
  it('is null without one, and what the track enters with', async () => {
    const plain = await mount();
    expect(plain.el.timebase).toBeNull();
    expect('timebase' in plain.held()).toBe(false);
    expect(plain.editor.tracks[0].timebase).toBeNull();
    const ticks = await mount({ track: 'timebase="ticks"' });
    expect(ticks.el.timebase).toBe('ticks');
    expect(ticks.held().timebase).toBe('ticks');
    expect(ticks.editor.tracks[0].timebase).toBe('ticks');
  });

  it('live: a set moves nothing and is one undo step; the attribute stays', async () => {
    const { editor, el, held } = await mount({ track: 'timebase="seconds"' });
    el.timebase = 'ticks';
    expect(held()).toMatchObject({ timebase: 'ticks', clips: [{ start: 2 }] });
    expect(el.getAttribute('timebase')).toBe('seconds');
    editor.undo();
    expect(el.timebase).toBe('seconds');
    expect(editor.canUndo).toBe(false);
    editor.redo();
    expect(el.timebase).toBe('ticks');
    el.timebase = null;
    expect(held().timebase).toBeUndefined();
  });

  it('the same value again is no undo step', async () => {
    const { editor, el } = await mount({ track: 'timebase="ticks"' });
    el.timebase = 'ticks';
    editor.updateTrack(el.trackId, { timebase: 'ticks' });
    expect(editor.canUndo).toBe(false);
  });

  it('a new attribute is a set; removing it leaves the track without one', async () => {
    const { el, held } = await mount();
    el.setAttribute('timebase', 'ticks');
    expect(held().timebase).toBe('ticks');
    el.removeAttribute('timebase');
    expect(held().timebase).toBeUndefined();
  });

  it('a value that is none is ignored with a warning', async () => {
    const warn = warnings();
    const { el, held } = await mount({ track: 'timebase="beats"' });
    expect(held().timebase).toBeUndefined();
    el.timebase = 'Ticks';
    expect(el.timebase).toBeNull();
    expect(warn.mock.calls.map(([text]) => text)).toEqual([
      expect.stringMatching(/<daw-track>: timebase must be 'seconds' or 'ticks', got .*beats/),
      expect.stringMatching(/<daw-track>: timebase must be 'seconds' or 'ticks', got .*Ticks/),
    ]);
  });

  it('a value that is none leaves the one the track has', async () => {
    const warn = warnings();
    const { el, held } = await mount({ track: 'timebase="ticks"' });
    el.timebase = 'beats';
    expect(el.timebase).toBe('ticks');
    expect(held().timebase).toBe('ticks');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("'seconds' on a MIDI track is ignored with a warning, at entry and live", async () => {
    const warn = warnings();
    const { editor } = await mount();
    const el: any = document.createElement('daw-track');
    el.setAttribute('timebase', 'seconds');
    el.kind = 'midi';
    editor.append(el);
    await settle(editor);
    expect(editor.arrangement.getTracks()[1].timebase).toBeUndefined();
    el.timebase = 'seconds';
    expect(el.timebase).toBeNull();
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0][0]).toMatch(/a MIDI track's timebase is 'ticks'/);
  });
});

describe('addTrack() and updateTrack() take a timebase', () => {
  it('addTrack: the track enters with it, and says so while it waits', async () => {
    const { editor } = await mount({ adapter: false });
    void editor.addTrack({ name: 'A', timebase: 'ticks' }).catch(() => {});
    expect(editor.tracks.map((t: any) => [t.name, t.timebase])).toContainEqual(['A', 'ticks']);
    editor.adapter = makeFakeAdapter({ sampleRate: 48000 }).adapter;
    await settle(editor);
    expect(editor.arrangement.getTracks().map((t: any) => t.timebase)).toContain('ticks');
  });

  it('updateTrack: one undo step, on a waiting track too', async () => {
    const { editor, el, held } = await mount();
    editor.updateTrack(el.trackId, { timebase: 'ticks' });
    expect(held().timebase).toBe('ticks');
    editor.undo();
    expect(held().timebase).toBeUndefined();

    const waiting = await mount({ adapter: false });
    waiting.editor.updateTrack(waiting.el.trackId, { timebase: 'ticks' });
    expect(waiting.el.timebase).toBe('ticks');
    void waiting.editor.addTrack({ name: 'B' }).catch(() => {});
    const b = waiting.editor.tracks.find((t: any) => t.name === 'B');
    waiting.editor.updateTrack(b.trackId, { timebase: 'ticks' });
    expect(waiting.editor.tracks.find((t: any) => t.name === 'B').timebase).toBe('ticks');
  });

  it("a bad value and a MIDI track's 'seconds' are ignored with a warning", async () => {
    const warn = warnings();
    const { editor, el, held } = await mount({ track: 'timebase="ticks"' });
    editor.updateTrack(el.trackId, { timebase: 'beats' });
    expect(held().timebase).toBe('ticks');
    await editor.addTrack({ name: 'M', midi: { notes: NOTES }, timebase: 'seconds' });
    expect(editor.arrangement.getTracks()[1].timebase).toBeUndefined();
    expect(warn.mock.calls.map(([text]) => text)).toEqual([
      expect.stringMatching(/editor\.updateTrack: timebase must be/),
      expect.stringMatching(/editor\.addTrack: a MIDI track's timebase is 'ticks'/),
    ]);
  });

  it('on a track that still waits: the same rules, and the call is named', async () => {
    const warn = warnings();
    const { editor, el } = await mount({ track: 'timebase="ticks"', adapter: false });
    editor.updateTrack(el.trackId, { name: 'New' });
    editor.updateTrack(el.trackId, { timebase: 'beats' });
    expect(el.timebase).toBe('ticks');
    void editor.addTrack({ name: 'M', midi: { notes: NOTES } }).catch(() => {});
    const m = editor.tracks.find((t: any) => t.name === 'M');
    editor.updateTrack(m.trackId, { timebase: 'seconds' });
    expect(editor.tracks.find((t: any) => t.name === 'M').timebase).toBeNull();
    el.kind = 'midi';
    editor.updateTrack(el.trackId, { timebase: 'seconds' });
    expect(el.timebase).toBe('ticks');
    expect(warn.mock.calls.map(([text]) => text)).toEqual([
      expect.stringMatching(/editor\.updateTrack: timebase must be/),
      expect.stringMatching(/editor\.updateTrack: a MIDI track's timebase is 'ticks'/),
      expect.stringMatching(/editor\.updateTrack: a MIDI track's timebase is 'ticks'/),
    ]);
  });

  it("a MIDI element declared in 'seconds' is not listed with it while it waits", async () => {
    const { editor } = await mount({ track: 'kind="midi" timebase="seconds"', adapter: false });
    expect(editor.tracks[0]).toMatchObject({ kind: 'midi', timebase: null });
  });
});
