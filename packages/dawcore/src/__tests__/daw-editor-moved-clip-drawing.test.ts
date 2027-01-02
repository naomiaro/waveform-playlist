// What is drawn in a clip's box is drawn near the view only, by where the drawing is on
// the timeline (`originX`). While the clip is moved that is where the drag shows it (#1427).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createMidiClip, createTrack } from '@waveform-playlist/core';
import type { ClipTrack, TrackClip } from '@waveform-playlist/core';
import { SpectrogramController } from '../controllers/spectrogram-controller';
import {
  makeAudioBuffer,
  makeFakeAdapter,
  mountEditor,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Editor = any;

beforeAll(async () => {
  await import('../index');
});
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {}); // fabricated pointer capture
  for (const method of ['registerClipAudio', 'registerCanvas', 'setClipPart'] as const) {
    vi.spyOn(SpectrogramController.prototype, method).mockImplementation(() => {});
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'transferControlToOffscreen').mockImplementation(
    () => ({}) as OffscreenCanvas
  );
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const pointer = (type: string, clientX: number) =>
  new PointerEvent(type, { clientX, pointerId: 1, isPrimary: true, bubbles: true });

const audioClip = (duration = 2) =>
  createClipFromSeconds({ start: 1, duration, audioBuffer: makeAudioBuffer(3) });
const midiClip = (): TrackClip =>
  createMidiClip({
    start: 1,
    duration: 2,
    midiNotes: [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 1 }],
  }) as TrackClip;

type TrackFields = Partial<Pick<ClipTrack, 'kind' | 'renderMode'>>;
const KINDS: Array<[string, () => TrackClip, TrackFields]> = [
  ['daw-waveform', audioClip, {}],
  ['daw-spectrogram', audioClip, { renderMode: 'spectrogram' }],
  ['daw-piano-roll', midiClip, { kind: 'midi' }],
];
const PRESS = 500;
/** Where the clip is, at 100 px a second. */
const HOME = 100;

/** A clip at 1 s with a header, in an editor of 100 px a second. */
async function mounted(clip: TrackClip, fields: TrackFields = {}) {
  const editor: Editor = await mountEditor({
    adapter: makeFakeAdapter({ sampleRate: 48000 }).adapter,
    before: (e) => {
      stubPeakPipeline(e);
      e.setAttribute('interactive-clips', '');
      e.setAttribute('clip-headers', '');
      e.setAttribute('samples-per-pixel', '480');
    },
  });
  const track = { ...createTrack({ name: 't', clips: [clip] }), ...fields };
  editor.arrangement.addTrack(track);
  const settled = async () => {
    await tick(3);
    await editor.updateComplete;
  };
  await settled();
  const timeline = editor.shadowRoot.querySelector('.timeline') as HTMLElement;
  const send = async (type: string, px: number) => {
    timeline.dispatchEvent(pointer(type, PRESS + px));
    await settled();
  };
  return {
    editor,
    track,
    send,
    async press() {
      const header = editor.shadowRoot.querySelector('.clip-header');
      const down = pointer('pointerdown', PRESS);
      Object.defineProperty(down, 'composedPath', { value: () => [header] });
      editor._pointer.onPointerDown(down);
    },
    async render() {
      editor.requestUpdate();
      await settled();
    },
    /** Where the box is, and where each drawing in it takes itself to be. */
    places(selector: string) {
      const box = editor.shadowRoot.querySelector('.clip-container') as HTMLElement;
      const drawings = [...box.querySelectorAll(selector)] as Array<
        HTMLElement & { originX: number }
      >;
      expect(drawings.length).toBeGreaterThan(0);
      return [parseFloat(box.style.left), ...new Set(drawings.map(({ originX }) => originX))];
    },
  };
}

describe.each(KINDS)('<daw-editor>: a moved clip, drawn by <%s>', (selector, makeClip, fields) => {
  it('the drawing is where the drag shows the clip, also after a render', async () => {
    const page = await mounted(makeClip(), fields);
    expect(page.places(selector)).toEqual([HOME, HOME]);
    await page.press();
    await page.send('pointermove', 250);
    expect(page.places(selector)).toEqual([HOME + 250, HOME + 250]);
    await page.render();
    expect(page.places(selector)).toEqual([HOME + 250, HOME + 250]);
    await page.send('pointermove', 400);
    expect(page.places(selector)).toEqual([HOME + 400, HOME + 400]);
  });

  it.each([
    ['a cancel', 'pointercancel', 250, HOME],
    ['a drop where it was', 'pointerup', 0, HOME],
    ['a drop', 'pointerup', 250, HOME + 250],
  ])('%s, with and without a render during the drag', async (_, end, px, place) => {
    for (const rendersDuringDrag of [false, true]) {
      const page = await mounted(makeClip(), fields);
      await page.press();
      await page.send('pointermove', 250);
      if (rendersDuringDrag) await page.render();
      await page.send(end, px);
      expect(page.places(selector)).toEqual([place, place]);
      await page.render();
      expect(page.places(selector)).toEqual([place, place]);
      // And once more to the place of the last render during the drag.
      await page.press();
      await page.send('pointermove', HOME + 250 - place || 40);
      await page.send('pointerup', HOME + 250 - place || 40);
      const last = place === HOME ? HOME + 250 : place + 40;
      expect(page.places(selector)).toEqual([last, last]);
      page.editor.remove();
    }
  });
});

describe('<daw-editor>: a drawing that is made while its clip is moved', () => {
  it('is where the drag shows the clip', async () => {
    const page = await mounted(audioClip());
    await page.press();
    await page.send('pointermove', 250);
    page.editor.updateTrack(page.track.id, { renderMode: 'spectrogram' });
    await page.render();
    expect(page.places('daw-spectrogram')).toEqual([HOME + 250, HOME + 250]);
    await page.send('pointercancel', 250);
    expect(page.places('daw-spectrogram')).toEqual([HOME, HOME]);
  });

  it('a length between two units of time is no trim: the waveform moves with its box', async () => {
    const page = await mounted({ ...audioClip(), duration: 1.2345678912345 });
    await page.press();
    await page.send('pointermove', 250);
    await page.render();
    expect(page.places('daw-waveform')).toEqual([HOME + 250, HOME + 250]);
  });
});

describe('<daw-editor>: an edge that is held', () => {
  it.each([
    // The stubbed peaks cannot be cut again: the waveform stays where it was.
    ['daw-waveform', audioClip, {}, HOME],
    ['daw-spectrogram', audioClip, { renderMode: 'spectrogram' }, null],
    ['daw-piano-roll', midiClip, { kind: 'midi' }, null],
  ] as Array<[string, () => TrackClip, TrackFields, number | null]>)(
    '%s: the drawing is where it is on the timeline, also after a render',
    async (selector, makeClip, fields, place) => {
      const page = await mounted(makeClip(), fields);
      const handle = page.editor.shadowRoot.querySelector(
        '.clip-boundary[data-boundary-edge="left"]'
      );
      const down = pointer('pointerdown', PRESS);
      Object.defineProperty(down, 'composedPath', { value: () => [handle] });
      page.editor._pointer.onPointerDown(down);
      // The first move of a drag renders the editor, the second does not.
      for (const px of [50, 70]) {
        await page.send('pointermove', px);
        expect(page.places(selector)).toEqual([HOME + px, place ?? HOME + px]);
      }
      await page.render();
      expect(page.places(selector)).toEqual([HOME + 70, place ?? HOME + 70]);
      await page.send('pointercancel', 70);
      expect(page.places(selector)).toEqual([HOME, HOME]);
      await page.render();
      expect(page.places(selector)).toEqual([HOME, HOME]);
    }
  );
});
