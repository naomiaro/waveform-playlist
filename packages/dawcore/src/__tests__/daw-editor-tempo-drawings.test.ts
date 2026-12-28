// The notes and the spectrogram of a clip under a changing tempo: <daw-editor>
// gives both the segments its waveform is cut in, counted in seconds.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createMidiClip, createTrack } from '@waveform-playlist/core';
import type { AudioClip, ClipSegment } from '@waveform-playlist/core';
import type { CanvasRegistration } from '@dawcore/spectrogram';
import { SpectrogramController } from '../controllers/spectrogram-controller';
import type { DawPianoRollElement } from '../elements/daw-piano-roll';
import type { DawSpectrogramElement } from '../elements/daw-spectrogram';
import { segmentPixel } from './helpers/segment-pixel';
import {
  makeAudioBuffer,
  makeFakeAdapter,
  mountEditor,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';

beforeAll(async () => {
  await import('../index');
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

/** 1920 ticks a second, and `later` a second from tick 960 on. */
function setTempo(editor: Editor, later: number) {
  editor.secondsToTicks = (s: number) => (s < 0.5 ? s * 1920 : 960 + (s - 0.5) * later);
  editor.ticksToSeconds = (t: number) => (t < 960 ? t / 1920 : 0.5 + (t - 960) / later);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Editor = any;

/** A track of notes and one drawn as a spectrogram, each with a clip of 2 s, in beats mode. */
async function mounted({ start = 0, offset = 0 } = {}) {
  const registered: CanvasRegistration[] = [];
  vi.spyOn(SpectrogramController.prototype, 'registerClipAudio').mockImplementation(() => {});
  vi.spyOn(SpectrogramController.prototype, 'registerCanvas').mockImplementation(
    (reg) => void registered.push(reg)
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'transferControlToOffscreen').mockImplementation(
    () => ({}) as OffscreenCanvas
  );
  const editor: Editor = await mountEditor({
    adapter: makeFakeAdapter({ sampleRate: 48000 }).adapter,
    before: (e) => void stubPeakPipeline(e),
  });
  Object.assign(editor, { scaleMode: 'beats', bpm: 120, ticksPerPixel: 4 });
  setTempo(editor, 960);
  const times = { start, offset, duration: 2, sourceDuration: 3 };
  const midiNotes = [{ midi: 60, name: 'C4', time: 1, duration: 0.1, velocity: 1 }];
  const notes = createMidiClip({ start, offset, duration: 2, midiNotes });
  const audio = createClipFromSeconds({ ...times, audioBuffer: makeAudioBuffer(3, 48000) });
  editor.arrangement.addTrack({ ...createTrack({ name: 'm', clips: [notes] }), kind: 'midi' });
  const track = createTrack({ name: 's', clips: [audio] });
  editor.arrangement.addTrack(track);
  await editor.updateTrack(track.id, { renderMode: 'spectrogram' });
  const settled = async () => {
    await tick(3);
    await editor.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 40)); // the frame that registers
  };
  await settled();
  const find = <T extends Element>(name: string) => editor.shadowRoot.querySelector(name) as T;
  return {
    editor,
    notes,
    audio,
    registered,
    settled,
    roll: () => find<DawPianoRollElement>('daw-piano-roll'),
    spectrogram: () => find<DawSpectrogramElement>('daw-spectrogram'),
  };
}

describe('<daw-editor>: notes and a spectrogram under a changing tempo', () => {
  it('get a segment for each tempo, in seconds from the start of the clip', async () => {
    const { roll, spectrogram, registered } = await mounted();
    const expected: ClipSegment[] = [
      { start: 0, end: 0.5, pixelStart: 0, pixelEnd: 240 },
      { start: 0.5, end: 2, pixelStart: 240, pixelEnd: 600 },
    ];
    expect(roll().segments).toEqual(expected);
    expect(spectrogram().segments).toEqual(expected);
    expect(registered.map(({ segments }) => segments)).toEqual([expected]);
  });

  it('count from the clip, wherever it is and whatever part of its source it plays', async () => {
    const { roll, spectrogram } = await mounted({ start: 0.25, offset: 0.7 });
    for (const { segments } of [roll(), spectrogram()]) {
      const pixelAt = segmentPixel(segments!);
      expect([0, 0.25, 1.25, 2].map((at) => +pixelAt(at).toFixed(6))).toEqual([0, 120, 360, 540]);
    }
  });

  it('are the same list until the zoom, the tempo or the clip changes', async () => {
    const { editor, notes, roll, settled } = await mounted();
    let last = roll().segments;
    editor.requestUpdate();
    await settled();
    expect(roll().segments).toBe(last);
    const changes = [
      () => (editor.ticksPerPixel = 8),
      () => setTempo(editor, 3840),
      () => editor.arrangement.trimClip(notes.id, 'right', -0.5),
    ];
    for (const change of changes) {
      change();
      await settled();
      expect(roll().segments).not.toEqual(last);
      last = roll().segments;
    }
  });

  it('keep one list for a clip that was edited, and none for one that is gone', async () => {
    const { editor, notes, audio, settled } = await mounted({ start: 1 });
    expect(editor._keptSegments.size).toBe(2);
    for (const delta of [0.3, 0.7, 1.1]) {
      editor.arrangement.moveClip(notes.id, delta);
      await settled();
    }
    // The undo history holds the clip as it was before each move.
    expect(editor._keptSegments.size).toBe(2);
    editor._peakPipeline.keepOnly.mockClear();
    editor.arrangement.removeClip(notes.id);
    await settled();
    expect(editor._keptSegments.size).toBe(1);
    expect(editor._peakPipeline.keepOnly).toHaveBeenLastCalledWith(new Set([audio.id]));
  });

  it('make no new canvases for a move at one tempo', async () => {
    const { editor, audio, registered, spectrogram, settled } = await mounted({ start: 1 });
    registered.length = 0;
    const before = spectrogram().segments;
    const starts = new Set<number>();
    for (const delta of [0.3, 0.7, 1.1]) {
      editor.arrangement.moveClip(audio.id, delta);
      await settled();
      const [clip] = editor.arrangement.getTracks()[1].clips as AudioClip[];
      starts.add(clip.start);
    }
    expect(starts.size).toBe(3);
    expect(spectrogram().segments).not.toBe(before); // of another clip object
    expect(registered).toEqual([]);
    setTempo(editor, 1000);
    await settled();
    expect(registered).toHaveLength(1);
  });

  it('follow a trim, by a held key and by the handle', async () => {
    const { editor, notes, audio, roll, spectrogram, settled } = await mounted();
    Object.assign(editor, { interactiveClips: true });
    await settled();
    const whole = spectrogram().segments;
    /** What the arrangement's own clip gets at these times. */
    const at = (start: number, duration: number) => editor._secondsSegments({ start, duration });
    const box = (id: string) =>
      editor.shadowRoot.querySelector(`[data-clip-option="${id}"]`) as HTMLElement;
    const key = (id: string, type: string, name: string) =>
      box(id).dispatchEvent(new KeyboardEvent(type, { key: name, code: name, bubbles: true }));
    const both = [
      [notes, roll],
      [audio, spectrogram],
    ] as const;
    for (const [{ id }, drawn] of both) {
      box(id).focus();
      key(id, 'keydown', ']');
      await settled();
      const step = editor._clips.edit.delta;
      expect(step).toBeGreaterThan(0);
      expect(drawn().segments).toEqual(at(step, 2 - step));
      key(id, 'keydown', 'Escape');
      await settled();
      expect(drawn().segments).toEqual(whole);
    }

    const pointer = (type: string, clientX: number) =>
      new PointerEvent(type, {
        clientX,
        pointerId: 1,
        isPrimary: true,
        bubbles: true,
        composed: true,
      });
    const timeline = editor.shadowRoot.querySelector('.timeline') as HTMLElement;
    timeline.setPointerCapture ??= () => {};
    const edges = [
      ['left', 24],
      ['right', -24],
    ] as const;
    for (const [{ id, start = 0, duration = 0 }, drawn] of both) {
      for (const [edge, by] of edges) {
        const handle = box(id).querySelector(`[data-boundary-edge=${edge}]`)!;
        handle.dispatchEvent(pointer('pointerdown', 300));
        timeline.dispatchEvent(pointer('pointermove', 300 + by));
        // 24 px are 96 ticks: 0.05 s at the start, 0.1 s at the end.
        const expected =
          edge === 'left' ? at(start + 0.05, duration - 0.05) : at(start, duration - 0.1);
        expect(drawn().segments).toEqual(expected);
        expect(drawn().segments).not.toEqual(whole);
        timeline.dispatchEvent(pointer('pointercancel', 300 + by));
        expect(drawn().segments).toEqual(whole);
      }
    }
  });

  it.each([
    ['in time mode', { scaleMode: 'temporal' }],
    ['with no tick callbacks', { secondsToTicks: undefined, ticksToSeconds: undefined }],
  ])('have no segments %s', async (_name, props) => {
    const { editor, roll, spectrogram, settled } = await mounted();
    Object.assign(editor, props);
    await settled();
    expect(roll().segments).toBeUndefined();
    expect(spectrogram().segments).toBeUndefined();
  });
});
