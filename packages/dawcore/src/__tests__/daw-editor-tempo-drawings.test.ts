// The notes and the spectrogram of a clip under a changing tempo: <daw-editor>
// gives the spectrogram the segments its waveform is cut in, counted in seconds,
// and the notes the pixel of each beat.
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

const TEMPOS = [
  { tick: 0, bpm: 120 },
  { tick: 960, bpm: 60 },
];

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
  // The tempo that plays, which the page's callbacks draw.
  editor.arrangement.setMusicalTime({ tempos: TEMPOS, meters: [] });
  const times = { start, offset, duration: 2, sourceDuration: 3 };
  const midiNotes = [{ midi: 60, name: 'C4', startBeat: 2, durationBeats: 0.2, velocity: 1 }];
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
  it('get a segment for each tempo, in seconds from the start of the clip, and even beats', async () => {
    const { roll, spectrogram, registered } = await mounted();
    const expected: ClipSegment[] = [
      { start: 0, end: 0.5, pixelStart: 0, pixelEnd: 240 },
      { start: 0.5, end: 2, pixelStart: 240, pixelEnd: 600 },
    ];
    expect([0, 1, 2].map(roll().pixelAtBeat!)).toEqual([0, 240, 480]);
    expect(spectrogram().segments).toEqual(expected);
    expect(registered.map(({ segments }) => segments)).toEqual([expected]);
  });

  it('count from the clip, wherever it is and whatever part of its source it plays', async () => {
    const { roll, spectrogram } = await mounted({ start: 0.25, offset: 0.7 });
    const pixelAt = segmentPixel(spectrogram().segments!);
    expect([0, 0.25, 1.25, 2].map((at) => +pixelAt(at).toFixed(6))).toEqual([0, 120, 360, 540]);
    // At 120 bpm the clip starts 1.4 beats into its notes.
    expect([1.4, 2.4].map((beat) => +roll().pixelAtBeat!(beat).toFixed(6))).toEqual([0, 240]);
  });

  it('are the same function until the zoom, the tempo or the clip changes', async () => {
    const { editor, notes, roll, settled } = await mounted();
    let last = roll().pixelAtBeat;
    editor.requestUpdate();
    await settled();
    expect(roll().pixelAtBeat).toBe(last);
    const changes = [
      () => (editor.ticksPerPixel = 8),
      () => editor.arrangement.setMusicalTime({ tempos: [{ tick: 0, bpm: 90 }], meters: [] }),
      () => editor.arrangement.trimClip(notes.id, 'right', -0.5),
    ];
    for (const change of changes) {
      change();
      await settled();
      expect(roll().pixelAtBeat).not.toBe(last);
      last = roll().pixelAtBeat;
    }
  });

  it('keep one list for a clip that was edited, and none for one that is gone', async () => {
    const { editor, notes, audio, settled } = await mounted({ start: 1 });
    expect([editor._keptSegments.size, editor._keptBeats.size]).toEqual([1, 1]);
    for (const delta of [0.3, 0.7, 1.1]) {
      editor.arrangement.moveClip(notes.id, delta);
      await settled();
    }
    // The undo history holds the clip as it was before each move.
    expect([editor._keptSegments.size, editor._keptBeats.size]).toEqual([1, 1]);
    editor._peakPipeline.keepOnly.mockClear();
    editor.arrangement.removeClip(notes.id);
    await settled();
    expect([editor._keptSegments.size, editor._keptBeats.size]).toEqual([1, 0]);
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
    /** What the arrangement's own audio clip gets at these times. */
    const segmentsAt = (start: number, duration: number) =>
      editor._secondsSegments({ start, duration });
    const drawnSegments = () => spectrogram().segments;
    /** The pixels of two beats of the notes, and the width they are drawn over. */
    const beatsAt = (start: number, duration: number) => {
      const [from, to] = [start, start + duration].map((at) => editor._secondsToTicks(at) / 4);
      return [0 - from, 480 - from, to - from].map(Math.round);
    };
    const drawnBeats = () => {
      const { pixelAtBeat, length } = roll();
      return [pixelAtBeat!(0), pixelAtBeat!(2), length].map(Math.round);
    };
    const box = (id: string) =>
      editor.shadowRoot.querySelector(`[data-clip-option="${id}"]`) as HTMLElement;
    const key = (id: string, type: string, name: string) =>
      box(id).dispatchEvent(new KeyboardEvent(type, { key: name, code: name, bubbles: true }));
    const both = [
      [notes, drawnBeats, beatsAt],
      [audio, drawnSegments, segmentsAt],
    ] as const;
    for (const [{ id }, drawn, at] of both) {
      const whole = drawn();
      box(id).focus();
      key(id, 'keydown', ']');
      await settled();
      const step = editor._clips.edit.delta;
      expect(step).toBeGreaterThan(0);
      expect(drawn()).toEqual(at(step, 2 - step));
      key(id, 'keydown', 'Escape');
      await settled();
      expect(drawn()).toEqual(whole);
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
    for (const [{ id, start = 0, duration = 0 }, drawn, at] of both) {
      const whole = drawn();
      for (const [edge, by] of edges) {
        const handle = box(id).querySelector(`[data-boundary-edge=${edge}]`)!;
        handle.dispatchEvent(pointer('pointerdown', 300));
        timeline.dispatchEvent(pointer('pointermove', 300 + by));
        // 24 px are 96 ticks: 0.05 s at the start, 0.1 s at the end.
        const expected =
          edge === 'left' ? at(start + 0.05, duration - 0.05) : at(start, duration - 0.1);
        expect(drawn()).toEqual(expected);
        expect(drawn()).not.toEqual(whole);
        timeline.dispatchEvent(pointer('pointercancel', 300 + by));
        expect(drawn()).toEqual(whole);
      }
    }
  });

  it.each([
    ['cut at each tempo', true],
    ['of one zoom', false],
  ])('stay where a held drag shows them in any render, with peaks %s', async (_, isCut) => {
    const { editor, notes, audio, roll, spectrogram, settled } = await mounted();
    Object.assign(editor, { interactiveClips: true, clipHeaders: true });
    // A waveform beside them: its peaks are cut again too.
    const wave = createClipFromSeconds({
      start: 0,
      duration: 2,
      sourceDuration: 3,
      audioBuffer: makeAudioBuffer(3, 48000),
    });
    editor.arrangement.addTrack(createTrack({ name: 'w', clips: [wave] }));
    // Peaks that say which part of the clip they are of.
    const peaksOf = ({ start, duration }: { start: number; duration: number }) => ({
      data: [{ bits: 16, length: Math.round(duration * 480), data: [new Int16Array(4)] }],
      length: Math.round(duration * 480),
      ...(isCut && { segments: [{ start, duration }] }),
    });
    editor._clipSources.set(wave.id, {});
    editor._peaksData = new Map([[wave.id, peaksOf(wave)]]);
    vi.spyOn(editor, '_tempoPeaks').mockImplementation((times) =>
      isCut ? peaksOf(times as AudioClip) : undefined
    );
    vi.spyOn(editor, '_cutPeaks').mockImplementation((_id, _source, times) =>
      peaksOf(times as AudioClip)
    );
    editor.requestUpdate();
    await settled();
    const waveform = () => editor.shadowRoot.querySelector('daw-waveform');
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
    const drawn = (id: string) => {
      const { style } = editor.shadowRoot.querySelector(`[data-clip-option="${id}"]`);
      const { pixelAtBeat, length } = roll();
      return {
        box: [style.left, style.width],
        beats: [0, 1, 2].map((beat) => Math.round(pixelAtBeat!(beat))),
        length,
        segments: spectrogram().segments,
        wave: [waveform().length, waveform().segments, waveform().peaks],
      };
    };
    for (const { id } of [notes, audio, wave]) {
      for (const [grip, by] of [
        ['.clip-header', 100],
        ['[data-boundary-edge=left]', 24],
        ['[data-boundary-edge=right]', -24],
      ] as const) {
        const box = editor.shadowRoot.querySelector(`[data-clip-option="${id}"]`);
        const whole = drawn(id);
        box.querySelector(grip).dispatchEvent(pointer('pointerdown', 300));
        timeline.dispatchEvent(pointer('pointermove', 300 + by));
        const held = drawn(id);
        expect(held).not.toEqual(whole);
        editor.requestUpdate();
        await settled();
        expect(drawn(id)).toEqual(held);
        timeline.dispatchEvent(pointer('pointercancel', 300 + by));
        await settled();
        expect(drawn(id)).toEqual(whole);
      }
    }
    // The stub of the pipeline has no peaks for a clip that was dropped.
    if (!isCut) return;
    // A drop after such a render: the element has the peaks of the clip there is.
    const handle = `[data-clip-option="${wave.id}"] [data-boundary-edge=left]`;
    editor.shadowRoot.querySelector(handle).dispatchEvent(pointer('pointerdown', 300));
    timeline.dispatchEvent(pointer('pointermove', 324));
    editor.requestUpdate();
    await settled();
    const held = drawn(wave.id);
    timeline.dispatchEvent(pointer('pointerup', 324));
    await settled();
    expect(waveform().length).toBe(held.wave[0]);
  });

  describe('a held box is the one of the drop', () => {
    /** Drags the clip at `start` by `px`; its box while it is held, and after the drop. */
    async function dragged(grip: string, start: number, px: number, samplesPerPixel: number) {
      const { editor, notes, roll, settled } = await mounted({ start });
      const time = { scaleMode: 'temporal', samplesPerPixel };
      Object.assign(editor, { interactiveClips: true, clipHeaders: true, ...time });
      await settled();
      const box = () => editor.shadowRoot.querySelector(`[data-clip-option="${notes.id}"]`);
      const timeline = editor.shadowRoot.querySelector('.timeline') as HTMLElement;
      timeline.setPointerCapture ??= () => {};
      const send = (target: Element, type: string, clientX: number) =>
        target.dispatchEvent(
          new PointerEvent(type, {
            clientX,
            pointerId: 1,
            isPrimary: true,
            bubbles: true,
            composed: true,
          })
        );
      const drawn = () => ({
        left: parseFloat(box().style.left),
        width: parseFloat(box().style.width),
        beats: [roll().pixelAtBeat!(0), roll().pixelAtBeat!(2)],
      });
      send(box().querySelector(grip), 'pointerdown', 500);
      send(timeline, 'pointermove', 500 + px);
      const held = drawn();
      send(timeline, 'pointerup', 500 + px);
      await settled();
      const dropped = drawn();
      document.body.innerHTML = '';
      return { held, dropped };
    }

    it('to the pixel, of an audio clip that is moved over even bars', async () => {
      const { editor, audio, settled } = await mounted({ start: 2 / 1920 });
      Object.assign(editor, { secondsToTicks: undefined, ticksToSeconds: undefined });
      const view = { interactiveClips: true, clipHeaders: true, ticksPerPixel: 4.3 };
      Object.assign(editor, view);
      editor.arrangement.setMusicalTime({ tempos: [{ tick: 0, bpm: 120 }], meters: [] });
      await settled();
      const left = () =>
        editor.shadowRoot.querySelector(`[data-clip-option="${audio.id}"]`).style.left;
      const timeline = editor.shadowRoot.querySelector('.timeline') as HTMLElement;
      timeline.setPointerCapture ??= () => {};
      const pointer = (type: string, clientX: number) =>
        new PointerEvent(type, {
          clientX,
          pointerId: 1,
          isPrimary: true,
          bubbles: true,
          composed: true,
        });
      for (let px = 5; px <= 16; px++) {
        const header = `[data-clip-option="${audio.id}"] .clip-header`;
        editor.shadowRoot.querySelector(header).dispatchEvent(pointer('pointerdown', 500));
        timeline.dispatchEvent(pointer('pointermove', 500 + px));
        const held = left();
        timeline.dispatchEvent(pointer('pointerup', 500 + px));
        await editor.updateComplete;
        expect(left()).toBe(held);
        editor.undo();
        await editor.updateComplete;
      }
    });

    it('and its fades are measured from the tick it is on, by the callbacks of the page', async () => {
      const { editor, audio, settled } = await mounted({ start: 1.5 });
      Object.assign(editor, { interactiveClips: true, clipHeaders: true });
      // Another tempo than the song's: tick 2880 is at 2.5 s here, where a second has 1920 ticks.
      editor.secondsToTicks = (s: number) => (s < 2 ? s * 960 : 1920 + (s - 2) * 1920);
      editor.ticksToSeconds = (t: number) => (t < 1920 ? t / 960 : 2 + (t - 1920) / 1920);
      editor.arrangement.setMusicalTime({ tempos: [{ tick: 0, bpm: 120 }], meters: [] });
      const track = editor.arrangement
        .getTracks()
        .find(({ clips }: { clips: { id: string }[] }) => clips[0].id === audio.id);
      const clip = { ...audio, start: 1.5, startTick: 2880, fadeIn: { duration: 0.25 } };
      editor.arrangement.updateTrack(track.id, { ...track, clips: [clip] });
      editor.fades = true;
      await settled();
      const box = editor.shadowRoot.querySelector(`[data-clip-option="${audio.id}"]`);
      expect(box.style.left).toBe('720px');
      expect(box.querySelector('svg.clip-fade').style.width).toBe('120px');
    });

    it.each(['.clip-header', '[data-boundary-edge="left"]', '[data-boundary-edge="right"]'])(
      'with its fades, of an audio clip held by %s over even bars',
      async (grip) => {
        const { editor, audio, settled } = await mounted({ start: 2 / 1920, offset: 0.5 });
        Object.assign(editor, { secondsToTicks: undefined, ticksToSeconds: undefined });
        const view = { interactiveClips: true, clipHeaders: true, ticksPerPixel: 4.3 };
        Object.assign(editor, view);
        const track = editor.arrangement
          .getTracks()
          .find(({ clips }: { clips: { id: string }[] }) => clips[0].id === audio.id);
        const fades = { fadeIn: { duration: 0.4 }, fadeOut: { duration: 0.4 } };
        editor.arrangement.updateTrack(track.id, { ...track, clips: [{ ...audio, ...fades }] });
        editor.fades = true;
        await settled();
        const box = () => editor.shadowRoot.querySelector(`[data-clip-option="${audio.id}"]`);
        const drawn = () =>
          [...box().querySelectorAll('svg.clip-fade')].map(
            (fade) => (fade as SVGElement).style.width
          );
        expect(drawn()).toHaveLength(2);
        const timeline = editor.shadowRoot.querySelector('.timeline') as HTMLElement;
        timeline.setPointerCapture ??= () => {};
        const pointer = (type: string, clientX: number) =>
          new PointerEvent(type, {
            clientX,
            pointerId: 1,
            isPrimary: true,
            bubbles: true,
            composed: true,
          });
        for (let px = 5; px <= 60; px++) {
          box().querySelector(grip).dispatchEvent(pointer('pointerdown', 500));
          timeline.dispatchEvent(pointer('pointermove', 500 + px));
          const held = drawn();
          timeline.dispatchEvent(pointer('pointerup', 500 + px));
          await editor.updateComplete;
          expect([px, drawn()]).toEqual([px, held]);
          editor.undo();
          await editor.updateComplete;
        }
      }
    );

    it('to the pixel, of a MIDI clip that is moved', async () => {
      for (let i = 1; i <= 12; i++) {
        const { held, dropped } = await dragged('.clip-header', 0.0137 * i, 7 * i, 437);
        expect(held).toEqual(dropped);
      }
    });

    it.each([
      ['left', 500],
      ['right', -500],
    ])('of a trim of the %s edge past the other one in one step', async (edge, px) => {
      for (let i = 1; i <= 6; i++) {
        const grip = `[data-boundary-edge=${edge}]`;
        const { held, dropped } = await dragged(grip, 0.031 * i, px, i % 2 ? 1000 : 7000);
        expect(held).toEqual(dropped);
      }
    });
  });

  it.each([
    [480, 960],
    [undefined, 480],
  ])('are on their box before an adapter: song ppqn %s, editor %i', async (ppqn, own) => {
    const editor: Editor = await mountEditor({
      adapter: null,
      before: (e) => void stubPeakPipeline(e),
    });
    Object.assign(editor, { scaleMode: 'beats', ppqn: own, ticksPerPixel: 4 });
    editor.arrangement.setMusicalTime({ ppqn, tempos: [{ tick: 0, bpm: 120 }], meters: [] });
    const midiNotes = [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 1 }];
    const clip = createMidiClip({ start: 1, duration: 1, midiNotes });
    editor.arrangement.addTrack({ ...createTrack({ name: 'm', clips: [clip] }), kind: 'midi' });
    await tick(3);
    await editor.updateComplete;
    const { pixelAtBeat, length } = editor.shadowRoot.querySelector('daw-piano-roll');
    // A second is two beats.
    expect([pixelAtBeat(0), pixelAtBeat(2)]).toEqual([0, length]);
  });

  it.each([
    [480, 960],
    [undefined, 480],
    [960, 480],
  ])(
    'given in ticks, are on their box before an adapter: song ppqn %s, editor %i',
    async (ppqn, own) => {
      const editor: Editor = await mountEditor({
        adapter: null,
        before: (e) => void stubPeakPipeline(e),
      });
      Object.assign(editor, { scaleMode: 'beats', ppqn: own, ticksPerPixel: 4 });
      editor.arrangement.setMusicalTime({ ppqn, tempos: [{ tick: 0, bpm: 120 }], meters: [] });
      const midiNotes = [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 1 }];
      const beat = ppqn ?? 960;
      const clip = createMidiClip({ startTick: 2 * beat, durationTicks: 2 * beat, midiNotes });
      editor.arrangement.addTrack({ ...createTrack({ name: 'm', clips: [clip] }), kind: 'midi' });
      await tick(3);
      await editor.updateComplete;
      const { pixelAtBeat, length } = editor.shadowRoot.querySelector('daw-piano-roll');
      expect([pixelAtBeat(0), pixelAtBeat(2), length]).toEqual([0, own / 2, own / 2]);
    }
  );

  it("draw the beats by the song's tempo in time mode", async () => {
    const { editor, roll, settled } = await mounted();
    Object.assign(editor, { scaleMode: 'temporal', samplesPerPixel: 480 });
    await settled();
    expect([0, 1, 2].map(roll().pixelAtBeat!)).toEqual([0, 50, 150]);
  });

  it('have no segments in time mode', async () => {
    const { editor, spectrogram, settled } = await mounted();
    Object.assign(editor, { scaleMode: 'temporal' });
    await settled();
    expect(spectrogram().segments).toBeUndefined();
  });

  it('are the same by the tempos of the song as by tick callbacks that say the same', async () => {
    const { editor, spectrogram, settled } = await mounted();
    const byCallbacks = spectrogram().segments;
    expect(byCallbacks).toBeDefined();
    Object.assign(editor, { secondsToTicks: undefined, ticksToSeconds: undefined });
    await settled();
    expect(spectrogram().segments).toEqual(byCallbacks);
  });

  it('follow a tempo after the first, which leaves bpm as it is, and have no segments with one', async () => {
    const { editor, spectrogram, settled } = await mounted();
    Object.assign(editor, { secondsToTicks: undefined, ticksToSeconds: undefined });
    await settled();
    const [before, { bpm }] = [spectrogram().segments, editor];
    const [first, second, ...rest] = TEMPOS;
    const changed = [first, { ...second, bpm: second.bpm * 2 }, ...rest];
    editor.arrangement.setMusicalTime({ tempos: changed, meters: [] });
    await settled();
    expect(editor.bpm).toBe(bpm);
    expect(spectrogram().segments).not.toEqual(before);

    editor.arrangement.setMusicalTime({ tempos: [first], meters: [] });
    await settled();
    expect(spectrogram().segments).toBeUndefined();
  });
});

describe('<daw-editor>: the waveforms at a render', () => {
  it('are given their peaks again: the page can have changed the colour', async () => {
    const editor: Editor = await mountEditor({
      adapter: makeFakeAdapter({ sampleRate: 48000 }).adapter,
      before: (e) => void stubPeakPipeline(e),
    });
    const audioBuffer = makeAudioBuffer(3, 48000);
    const clip = createClipFromSeconds({ start: 0, duration: 2, audioBuffer });
    editor.arrangement.addTrack(createTrack({ name: 'a', clips: [clip] }));
    await tick(3);
    await editor.updateComplete;
    const waveform = editor.shadowRoot.querySelector('daw-waveform');
    const { peaks } = waveform;
    const given = vi.fn();
    Object.defineProperty(waveform, 'peaks', { configurable: true, get: () => peaks, set: given });
    editor.requestUpdate();
    await editor.updateComplete;
    expect(given).toHaveBeenCalledWith(peaks);
  });
});
