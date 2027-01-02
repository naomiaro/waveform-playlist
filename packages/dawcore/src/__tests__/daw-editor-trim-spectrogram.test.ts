// The edge of a spectrogram clip is held: the picture stays in its place on the
// timeline, and the part that comes free is drawn, both while the edge is held.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createClipFromSeconds,
  createTrack,
  SPECTROGRAM_DRAW_LIMIT_MS,
} from '@waveform-playlist/core';
import type { ClipTrack } from '@waveform-playlist/core';
import type { CanvasRegistration, ClipRegistration } from '@dawcore/spectrogram';
import { SpectrogramController } from '../controllers/spectrogram-controller';
import type { DawSpectrogramElement } from '../elements/daw-spectrogram';
import {
  makeAudioBuffer,
  makeFakeAdapter,
  mountEditor,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';
import { temposOf } from './helpers/song-tempo';
import { evenBars } from './helpers/even-bars';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Editor = any;

beforeAll(async () => {
  await import('../index');
});
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {}); // fabricated pointer capture
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const pointer = (type: string, clientX: number) =>
  new PointerEvent(type, { clientX, pointerId: 1, isPrimary: true, bubbles: true });

/** What was sent for drawing: the clip's part, then the canvases of it. */
interface Sent {
  offset: number;
  duration: number;
  widths: number[];
  onDrawn: Array<() => void>;
}

/** A clip of 2 s (or of `long` seconds) from second 1 of its audio, at 1 s on the timeline, 100 px a second. */
async function mounted({ tempo = false, two = false, long = 0 } = {}) {
  const sent: Sent[] = [];
  const live = new Set<string>();
  const clipsGiven: Array<ReadonlyMap<string, ClipRegistration>> = [];
  vi.spyOn(SpectrogramController.prototype, 'syncClips').mockImplementation(
    (given) => void clipsGiven.push(given)
  );
  const registered: CanvasRegistration[] = [];
  vi.spyOn(SpectrogramController.prototype, 'registerCanvas').mockImplementation(
    (reg: CanvasRegistration) => {
      live.add(reg.canvasId);
      registered.push(reg);
      if (reg.chunkIndex === 0) {
        const { offsetSamples, durationSamples } =
          reg.part ?? clipsGiven[clipsGiven.length - 1].get(reg.clipId)!;
        const [offset, duration] = [offsetSamples, durationSamples].map((n) => n / 48000);
        sent.push({ offset, duration, widths: [], onDrawn: [] });
      }
      const last = sent[sent.length - 1];
      last.widths.push(reg.widthPx);
      last.onDrawn.push(reg.onDrawn!);
    }
  );
  vi.spyOn(SpectrogramController.prototype, 'unregisterCanvas').mockImplementation(
    (id) => void live.delete(id)
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'transferControlToOffscreen').mockImplementation(
    () => ({}) as OffscreenCanvas
  );
  const editor: Editor = await mountEditor({
    adapter: makeFakeAdapter({ sampleRate: 48000 }).adapter,
    before: (e) => {
      stubPeakPipeline(e);
      e.setAttribute('interactive-clips', '');
      e.setAttribute('samples-per-pixel', '480');
    },
  });
  if (tempo) {
    // 100 px a second up to second 2 of the timeline, then 50.
    Object.assign(editor, { ...evenBars(19.2) });
    editor.arrangement.setMusicalTime({ tempos: temposOf(120, [4, 60]), meters: [] });
  }
  const clip = createClipFromSeconds({
    start: 1,
    offset: 1,
    duration: long || 2,
    audioBuffer: makeAudioBuffer(long + 5),
  });
  const other = createClipFromSeconds({ start: 10, duration: 2, audioBuffer: makeAudioBuffer(5) });
  const clips = two ? [clip, other] : [clip];
  editor.arrangement.addTrack({
    ...createTrack({ name: 's', clips }),
    renderMode: 'spectrogram',
  });
  const settled = async () => {
    await tick(3);
    await editor.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 40)); // the frame that registers
  };
  await settled();
  const timeline = editor.shadowRoot.querySelector('.timeline') as HTMLElement;
  const element = () => editor.shadowRoot.querySelector('daw-spectrogram') as DawSpectrogramElement;
  return {
    editor,
    registered,
    sent,
    live,
    settled,
    element,
    elements: () =>
      [...editor.shadowRoot.querySelectorAll('daw-spectrogram')] as DawSpectrogramElement[],
    async drawn() {
      sent[sent.length - 1].onDrawn.forEach((call) => call());
      await settled();
    },
    /** Where the canvases of each picture start on the timeline, the lowest first. */
    places: () =>
      [...element().shadowRoot!.querySelectorAll('canvas')].map((canvas) => {
        const box = element().closest('.clip-container') as HTMLElement;
        return parseFloat(box.style.left) + parseFloat(canvas.style.left);
      }),
    async hold(edge: 'left' | 'right', px: number) {
      const handle = editor.shadowRoot.querySelector(
        `.clip-boundary[data-boundary-edge="${edge}"]`
      );
      const down = pointer('pointerdown', 500);
      Object.defineProperty(down, 'composedPath', { value: () => [handle] });
      editor._pointer.onPointerDown(down);
      timeline.dispatchEvent(pointer('pointermove', 500 + px));
      await settled();
    },
    async move(px: number) {
      timeline.dispatchEvent(pointer('pointermove', 500 + px));
      await settled();
    },
    async release(px: number) {
      timeline.dispatchEvent(pointer('pointerup', 500 + px));
      await settled();
    },
    /** With Alt an edit is ten steps, of a pixel each without a snap. */
    async key(type: 'keydown' | 'keyup', key: string, init: KeyboardEventInit = {}) {
      const option = editor.shadowRoot.querySelector('[role=option]') as HTMLElement;
      if (type === 'keydown' && !init.repeat) option.focus();
      const event = { key, altKey: key !== 'Escape', bubbles: true, composed: true, ...init };
      option.dispatchEvent(new KeyboardEvent(type, event));
      await settled();
    },
    async cancel() {
      timeline.dispatchEvent(pointer('pointercancel', 500));
      await settled();
    },
  };
}

const partOf = ({ offset, duration, widths }: Sent) => [
  +offset.toFixed(6),
  +duration.toFixed(6),
  ...widths,
];

describe('<daw-editor>: the edge of a spectrogram clip is held', () => {
  it.each([
    ['inward', 30, [1.3, 1.7, 170], [100, 130]],
    ['outward', -30, [0.7, 2.3, 230], [100, 70]],
  ])('the left edge moves %s: the picture stays, the new part is drawn', async (...row) => {
    const [, px, part, places] = row;
    const page = await mounted();
    expect(page.sent.map(partOf)).toEqual([[1, 2, 200]]);
    await page.drawn();
    await page.hold('left', px);
    expect(page.places()).toEqual(places);
    expect(partOf(page.sent[1])).toEqual(part);
    expect(page.live.size).toBe(1);
    await page.drawn();
    expect(page.places()).toEqual([places[1]]);
    expect(page.sent).toHaveLength(2);
  });

  it('the old picture stays until the browser shows the new one', async () => {
    const page = await mounted();
    await page.drawn();
    await page.hold('left', 30);
    const frames: FrameRequestCallback[] = [];
    const wait = vi
      .spyOn(globalThis, 'requestAnimationFrame')
      .mockImplementation((callback) => frames.push(callback));
    page.sent[1].onDrawn.forEach((call) => call());
    frames.shift()!(0);
    await page.element().updateComplete;
    expect(page.places()).toEqual([100, 130]);
    frames.shift()!(0);
    await page.element().updateComplete;
    expect(page.places()).toEqual([130]);
    wait.mockRestore();
  });

  it('the right edge moves outward: the part that comes free is drawn', async () => {
    const page = await mounted();
    await page.drawn();
    await page.hold('right', 50);
    expect(partOf(page.sent[1])).toEqual([1, 2.5, 250]);
    expect(page.places()).toEqual([100, 100]);
  });

  it('moves made while a picture is on its way are drawn once it is there', async () => {
    const page = await mounted();
    await page.drawn();
    await page.hold('left', -10);
    await page.move(-20);
    await page.move(-40);
    expect(page.sent).toHaveLength(2);
    expect(page.places()).toEqual([100, 90]);
    await page.drawn();
    expect(partOf(page.sent[2])).toEqual([0.6, 2.4, 240]);
    expect(page.places()).toEqual([90, 60]);
  });

  it('at the release the picture stays', async () => {
    const page = await mounted();
    await page.drawn();
    await page.hold('left', 30);
    await page.drawn();
    await page.release(30);
    expect(page.editor.arrangement.getTracks()[0].clips[0].offset).toBeCloseTo(1.3, 9);
    expect(page.places()[0]).toBe(130);
    await page.drawn();
    expect(page.places()).toEqual([130]);
    expect(partOf(page.sent[page.sent.length - 1])).toEqual([1.3, 1.7, 170]);
  });

  it.each([
    [']', [1.1, 1.9, 190], [1.2, 1.8, 180], [100, 110], [110, 120]],
    ['[', [0.9, 2.1, 210], [0.8, 2.2, 220], [100, 90], [90, 80]],
    ['}', [1, 2.1, 210], [1, 2.2, 220], [100, 100], [100, 100]],
    ['{', [1, 1.9, 190], [1, 1.8, 180], [100, 100], [100, 100]],
  ])('a held key (%s) draws as the pointer does', async (key, first, second, before, after) => {
    const page = await mounted();
    await page.drawn();
    await page.key('keydown', key);
    expect(partOf(page.sent[1])).toEqual(first);
    expect(page.places()).toEqual(before);
    await page.drawn();
    await page.key('keydown', key, { repeat: true });
    expect(partOf(page.sent[2])).toEqual(second);
    expect(page.places()).toEqual(after);
    await page.drawn();
    await page.key('keyup', key);
    expect(page.editor.arrangement.getTracks()[0].clips[0].offset).toBeCloseTo(second[0], 9);
    expect(partOf(page.sent[page.sent.length - 1])).toEqual(second);
    expect(page.places()).toEqual([after[1]]);
  });

  it('Escape on a held key goes back to the clip as it was', async () => {
    const page = await mounted();
    await page.drawn();
    await page.key('keydown', ']');
    await page.drawn();
    await page.key('keydown', 'Escape');
    await page.drawn();
    expect(partOf(page.sent[page.sent.length - 1])).toEqual([1, 2, 200]);
    expect(page.places()).toEqual([100]);
  });

  it.each(['keyup', 'focusout'])(
    'a zoom, then a %s before it is drawn: nothing is stored',
    async (end) => {
      const page = await mounted();
      await page.key('keydown', ']');
      page.editor.samplesPerPixel = 960;
      if (end === 'keyup') await page.key('keyup', ']');
      else page.editor.shadowRoot.activeElement.blur();
      await page.settled();
      expect(page.editor.arrangement.canUndo).toBe(false);
      expect(page.element().style.width).toBe('100px');
    }
  );

  it.each([48_000, 24_000])(
    'new audio at %i Hz while the edge is held is drawn from the held part',
    async (rate) => {
      const page = await mounted();
      await page.drawn();
      await page.hold('left', 30);
      const { arrangement } = page.editor;
      const count = page.registered.length;
      const audioBuffer = makeAudioBuffer(5, rate);
      arrangement.updateTrack(arrangement.getTracks()[0].id, (track: ClipTrack) => ({
        ...track,
        clips: track.clips.map((clip) => ({ ...clip, audioBuffer })),
      }));
      await page.settled();
      // No new canvas: those there are show the held part, which is not in the arrangement yet.
      expect(page.registered).toHaveLength(count);
      const { part } = page.registered[count - 1];
      expect([part?.offsetSamples, part?.durationSamples]).toEqual([1.3 * rate, 1.7 * rate]);
    }
  );

  it('new canvases of another clip are drawn from its own part', async () => {
    const page = await mounted({ two: true });
    await page.drawn();
    await page.hold('left', 30);
    const [, other] = page.elements();
    other.waveHeight = 40;
    await page.settled();
    expect(partOf(page.sent[page.sent.length - 1])).toEqual([0, 2, 200]);
  });

  it('a cancel goes back to the clip as it was', async () => {
    const page = await mounted();
    await page.drawn();
    await page.hold('left', 30);
    await page.drawn();
    await page.cancel();
    await page.drawn();
    expect(partOf(page.sent[page.sent.length - 1])).toEqual([1, 2, 200]);
    expect(page.places()).toEqual([100]);
    expect(page.element().style.width).toBe('200px');
  });

  it('under a changing tempo the picture stays where its audio is', async () => {
    const page = await mounted({ tempo: true });
    expect(partOf(page.sent[0])).toEqual([1, 2, 150]);
    await page.drawn();
    await page.hold('left', 20);
    expect(page.places()).toEqual([100, 120]);
    expect(page.element().segments).toMatchObject([
      { start: 0, pixelStart: 0, pixelEnd: 80 },
      { pixelStart: 80, pixelEnd: 130 },
    ]);
  });

  it('a picture that is never reported as drawn holds the next until the limit', async () => {
    const page = await mounted();
    await page.drawn();
    await page.hold('left', 10);
    await page.move(20);
    expect(page.sent).toHaveLength(2);
    await new Promise((resolve) => setTimeout(resolve, SPECTROGRAM_DRAW_LIMIT_MS));
    await page.settled();
    expect(partOf(page.sent[2])).toEqual([1.2, 1.8, 180]);
    expect(page.places()).toEqual([120]);
  });

  it('the limit is counted anew for each wait', async () => {
    const page = await mounted();
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    await page.hold('left', 10); // waits for the first picture
    await wait(SPECTROGRAM_DRAW_LIMIT_MS / 2);
    await page.move(0); // back: nothing waits
    await page.move(20);
    await wait(SPECTROGRAM_DRAW_LIMIT_MS * 0.7);
    expect(page.sent).toHaveLength(1);
  });

  it.each([
    ['two', 15],
    ['three', 25],
  ])('with %s chunks in view, each stays until its own is on the screen', async (_what, long) => {
    const page = await mounted({ long });
    await page.drawn();
    const canvases = () => [...page.element().shadowRoot!.querySelectorAll('canvas')];
    const old = canvases();
    await page.hold('right', 30);
    const fresh = canvases().slice(old.length);
    const { onDrawn } = page.sent[1];
    expect(onDrawn).toHaveLength(old.length);
    for (let i = onDrawn.length - 1; i >= 0; i--) {
      expect(canvases()).toEqual([...old.slice(0, i + 1), ...fresh]);
      onDrawn[i]();
      await page.settled();
    }
    expect(canvases()).toEqual(fresh);
  });

  it('chunks reported together leave the screen covered at each draw', async () => {
    const page = await mounted({ long: 15 });
    await page.drawn();
    await page.hold('right', 30);
    await page.move(40); // waits
    const { onDrawn } = page.sent[1];
    onDrawn.forEach((call) => call());
    await page.settled();
    // The picture that was reported, and the one now on its way.
    const canvases = [...page.element().shadowRoot!.querySelectorAll('canvas')];
    expect(canvases.map(({ style }) => style.width)).toEqual([
      '1000px',
      '530px',
      '1000px',
      '540px',
    ]);
  });

  it('while a key holds the edge of a clip, another one is drawn from its own part', async () => {
    const page = await mounted({ two: true });
    await page.drawn();
    await page.key('keydown', ']');
    const [, other] = page.elements();
    other.waveHeight = 40;
    await page.settled();
    expect(partOf(page.sent[page.sent.length - 1])).toEqual([0, 2, 200]);
  });

  // Only the first canvas of each picture is drawn before the next move, as the
  // worker draws what is on the screen first: the others never cover an old one.
  it.each([
    ['outward', -1],
    ['inward', 1],
  ])('a long drag %s keeps the canvases of two old pictures at most', async (_what, step) => {
    const page = await mounted({ long: 45 });
    await page.drawn();
    const chunks = page.places().length;
    expect(chunks).toBe(5);
    await page.hold('left', 0);
    let most = 0;
    for (let i = 1; i <= 25; i++) {
      await page.move(i * step * 3);
      most = Math.max(most, page.places().length);
      page.sent[page.sent.length - 1].onDrawn[0]();
      await page.settled();
    }
    expect(page.sent.length).toBeGreaterThan(20);
    expect(most).toBeLessThanOrEqual(3 * chunks);
  });

  it('another zoom keeps nothing', async () => {
    const page = await mounted();
    await page.drawn();
    page.editor.samplesPerPixel = 960;
    await page.editor.updateComplete;
    await page.element().updateComplete;
    // Before the frame that registers the new ones: the worker draws no old one at the new zoom.
    expect(page.live.size).toBe(0);
    await page.settled();
    expect(page.places()).toEqual([50]);
    expect(page.live.size).toBe(1);
  });
});
