// The tempo or the zoom changes while the edge of a clip is held: the trim is
// cancelled when the clip's box is then another one.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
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
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

/** 1920 ticks a second, and `later` a second from `from` seconds on. */
function setTempo(editor: Editor, later: number, from = 0.5) {
  const tickOf = from * 1920;
  editor.secondsToTicks = (s: number) => (s < from ? s * 1920 : tickOf + (s - from) * later);
  editor.ticksToSeconds = (t: number) => (t < tickOf ? t / 1920 : from + (t - tickOf) / later);
}

const pointer = (type: string, clientX: number) =>
  new PointerEvent(type, { clientX, pointerId: 1, isPrimary: true, bubbles: true });

/** A clip of 2 s from 0 s, at 4 ticks a pixel: 960 px wide at 120 bpm. */
async function mounted({ callbacks }: { callbacks: boolean }) {
  const editor: Editor = await mountEditor({
    adapter: makeFakeAdapter({ sampleRate: 48000 }).adapter,
    before: (e) => {
      stubPeakPipeline(e);
      e.setAttribute('interactive-clips', '');
      e.setAttribute('clip-headers', '');
    },
  });
  Object.assign(editor, { scaleMode: 'beats', bpm: 120, ticksPerPixel: 4 });
  if (callbacks) setTempo(editor, 1920);
  const clip = createClipFromSeconds({ start: 0, duration: 2, audioBuffer: makeAudioBuffer(3) });
  editor.arrangement.addTrack(createTrack({ name: 't', clips: [clip] }));
  const settled = async () => {
    await tick(3);
    await editor.updateComplete;
  };
  await settled();
  const timeline = editor.shadowRoot.querySelector('.timeline') as HTMLElement;
  const box = () => {
    const { left, width } = (editor.shadowRoot.querySelector('.clip-container') as HTMLElement)
      .style;
    return { left, width };
  };
  const trims = vi.fn();
  editor.addEventListener('daw-clip-trim', trims);
  return {
    editor,
    settled,
    box,
    trims,
    hold(part: 'left' | 'right' | 'header', px: number) {
      const handle = editor.shadowRoot.querySelector(
        part === 'header' ? '.clip-header' : `.clip-boundary[data-boundary-edge="${part}"]`
      );
      const down = pointer('pointerdown', 500);
      Object.defineProperty(down, 'composedPath', { value: () => [handle] });
      editor._pointer.onPointerDown(down);
      timeline.dispatchEvent(pointer('pointermove', 500 + px));
    },
    move: (px: number) => timeline.dispatchEvent(pointer('pointermove', 500 + px)),
    release: (px: number) => timeline.dispatchEvent(pointer('pointerup', 500 + px)),
    duration: () => editor.arrangement.getTracks()[0].clips[0].duration,
  };
}

describe('<daw-editor>: the tempo changes while an edge is held', () => {
  const changes: Array<[string, boolean, (editor: Editor) => void, string]> = [
    ['bpm', false, (editor) => (editor.bpm = 60), '480px'],
    ['the tempo callbacks', true, (editor) => setTempo(editor, 960), '600px'],
  ];
  for (const [name, callbacks, change, width] of changes) {
    it.each(['left', 'right'] as const)(
      `${name}: the trim of the %s edge is cancelled, and the box is as wide as the clip`,
      async (edge) => {
        const { editor, settled, box, trims, hold, move, release, duration } = await mounted({
          callbacks,
        });
        expect(box().width).toBe('960px');
        const inward = edge === 'left' ? 48 : -48;
        hold(edge, inward);
        expect(box().width).toBe('912px');

        change(editor);
        await settled();
        expect(box()).toEqual({ left: '0px', width });
        expect(editor._clipPointer.isDragging).toBe(false);

        // What the pointer does after it is no trim.
        move(2 * inward);
        release(2 * inward);
        await settled();
        expect(box()).toEqual({ left: '0px', width });
        expect(trims).not.toHaveBeenCalled();
        expect(duration()).toBe(2);
      }
    );
  }

  for (const [name, callbacks, change, width] of changes) {
    it(`${name}: a move is cancelled, and the box is as wide as the clip`, async () => {
      const { editor, settled, box, hold, move, release } = await mounted({ callbacks });
      const moves = vi.fn();
      editor.addEventListener('daw-clip-move', moves);
      hold('header', 48);
      expect(box()).toEqual({ left: '48px', width: '960px' });
      change(editor);
      await settled();
      expect(box()).toEqual({ left: '0px', width });
      // Back where it was pressed: the drag would put the old width back.
      move(0);
      release(0);
      await settled();
      expect(box()).toEqual({ left: '0px', width });
      expect(moves).not.toHaveBeenCalled();
    });
  }

  const zooms: Array<[string, (editor: Editor) => void, (editor: Editor) => void, string, string]> =
    [
      [
        'ticksPerPixel, in beats mode',
        () => {},
        (editor) => (editor.ticksPerPixel = 8),
        '960px',
        '480px',
      ],
      [
        'the attribute ticks-per-pixel',
        () => {},
        (editor) => editor.setAttribute('ticks-per-pixel', '2'),
        '960px',
        '1920px',
      ],
      [
        'samplesPerPixel, in time mode',
        (editor) => Object.assign(editor, { scaleMode: 'temporal', samplesPerPixel: 100 }),
        (editor) => (editor.samplesPerPixel = 200),
        '960px',
        '480px',
      ],
      [
        'the scale mode',
        (editor) => (editor.samplesPerPixel = 200),
        (editor) => (editor.scaleMode = 'temporal'),
        '960px',
        '480px',
      ],
    ];
  for (const [name, before, zoom, width, after] of zooms) {
    it.each(['left', 'right'] as const)(
      `a zoom by ${name}: the trim of the %s edge is cancelled`,
      async (edge) => {
        const page = await mounted({ callbacks: false });
        const { editor, settled, box, trims, hold, move, release, duration } = page;
        before(editor);
        await settled();
        expect(box().width).toBe(width);
        const inward = edge === 'left' ? 48 : -48;
        hold(edge, inward);
        expect(box().width).toBe('912px');
        zoom(editor);
        await settled();
        expect(box()).toEqual({ left: '0px', width: after });
        expect(editor._clipPointer.isDragging).toBe(false);
        move(2 * inward);
        release(2 * inward);
        await settled();
        expect(box()).toEqual({ left: '0px', width: after });
        expect(trims).not.toHaveBeenCalled();
        expect(duration()).toBe(2);
      }
    );
  }

  for (const [name, before, zoom, , after] of zooms) {
    it(`a zoom by ${name}: a move is cancelled`, async () => {
      const { editor, settled, box, hold, move, release } = await mounted({ callbacks: false });
      const moves = vi.fn();
      editor.addEventListener('daw-clip-move', moves);
      before(editor);
      await settled();
      editor.arrangement.clearHistory();
      hold('header', 48);
      expect(box().left).toBe('48px');
      zoom(editor);
      await settled();
      expect(box()).toEqual({ left: '0px', width: after });
      expect(editor._clipPointer.isDragging).toBe(false);
      move(96);
      release(96);
      await settled();
      expect(box()).toEqual({ left: '0px', width: after });
      expect(moves).not.toHaveBeenCalled();
      expect(editor.arrangement.canUndo).toBe(false);
    });
  }

  it('a drag released before the zoom is drawn is cancelled', async () => {
    const page = await mounted({ callbacks: false });
    page.hold('right', -48);
    page.editor.ticksPerPixel = 8;
    page.release(-48);
    await page.settled();
    expect(page.box()).toEqual({ left: '0px', width: '480px' });
    expect(page.trims).not.toHaveBeenCalled();
  });

  it('a zoom that changes nothing on the screen leaves the trim', async () => {
    const { editor, settled, box, trims, hold, release } = await mounted({ callbacks: false });
    hold('right', -48);
    editor.ticksPerPixel = 4;
    await settled();
    // Samples per pixel draw nothing in beats mode.
    editor.samplesPerPixel = 200;
    await settled();
    // There and back before it is drawn.
    editor.ticksPerPixel = 8;
    editor.ticksPerPixel = 4;
    await settled();
    expect(editor._clipPointer.isDragging).toBe(true);
    expect(box().width).toBe('912px');
    release(-48);
    await settled();
    expect(trims).toHaveBeenCalledTimes(1);
  });

  it('a tempo the callbacks do not give moves nothing, and leaves the trim', async () => {
    const { editor, settled, hold } = await mounted({ callbacks: true });
    hold('right', -48);
    const samples = editor.renderSamplesPerPixel;
    editor.bpm = 60;
    await settled();
    expect(editor.renderSamplesPerPixel).not.toBe(samples);
    expect(editor._clipPointer.isDragging).toBe(true);
  });

  it('in time mode, ticks per pixel draw nothing and leave the trim', async () => {
    const { editor, settled, hold } = await mounted({ callbacks: false });
    editor.scaleMode = 'temporal';
    await settled();
    hold('right', -20);
    editor.ticksPerPixel = 8;
    await settled();
    expect(editor._clipPointer.isDragging).toBe(true);
  });

  it('a move after a trim is not held to the tempo of the trim', async () => {
    const { editor, settled, hold, release } = await mounted({ callbacks: true });
    hold('right', -48);
    release(-48);
    await settled();
    setTempo(editor, 960);
    editor.ticksPerPixel = 8;
    await settled();
    expect(editor._clipPointer.isOutdated).toBe(false);
  });

  it('a tempo change after the clip, another meter and a new render leave the trim', async () => {
    const { editor, settled, trims, hold, release, duration } = await mounted({ callbacks: true });
    hold('right', -48);
    setTempo(editor, 960, 2);
    await settled();
    editor.timeSignature = [3, 4];
    await settled();
    editor.requestUpdate();
    await settled();
    expect(editor._clipPointer.isDragging).toBe(true);
    release(-48);
    await settled();
    expect(trims).toHaveBeenCalledTimes(1);
    expect(duration()).toBeCloseTo(1.9, 9);
  });

  it('in time mode, where the tempo moves nothing of the clip, the trim goes on', async () => {
    const { editor, settled, hold } = await mounted({ callbacks: true });
    editor.scaleMode = 'temporal';
    await settled();
    hold('right', -20);
    setTempo(editor, 960);
    await settled();
    expect(editor._clipPointer.isDragging).toBe(true);
  });
});

describe('<daw-editor>: the clips stop being editable while one is held', () => {
  for (const part of ['left', 'right', 'header'] as const) {
    const inward = part === 'right' ? -48 : 48;

    it(`interactiveClips switched off: the drag is cancelled (${part})`, async () => {
      const { editor, settled, box, hold, move, release } = await mounted({ callbacks: false });
      editor.arrangement.clearHistory();
      const before = box();
      hold(part, inward);
      expect(box()).not.toEqual(before);
      editor.interactiveClips = false;
      await settled();
      expect(box()).toEqual(before);
      expect(editor._clipPointer.isActive).toBe(false);
      move(2 * inward);
      release(2 * inward);
      await settled();
      expect(box()).toEqual(before);
      expect(editor.arrangement.canUndo).toBe(false);
    });

    it(`switched off between the press and its first move: no drag starts (${part})`, async () => {
      const { editor, settled, box, hold, move, release } = await mounted({ callbacks: false });
      editor.arrangement.clearHistory();
      const before = box();
      hold(part, 0);
      expect(editor._clipPointer.isActive).toBe(true);
      editor.removeAttribute('interactive-clips');
      await settled();
      move(inward);
      release(inward);
      await settled();
      expect(box()).toEqual(before);
      expect(editor.arrangement.canUndo).toBe(false);
    });

    it(`released while the page hides the editor: nothing is stored (${part})`, async () => {
      const { editor, settled, box, hold, release } = await mounted({ callbacks: false });
      editor.arrangement.clearHistory();
      const before = box();
      hold(part, inward);
      const element = editor.shadowRoot.querySelector('.clip-container');
      element.checkVisibility = () => false;
      release(inward);
      await settled();
      expect(box()).toEqual(before);
      expect(editor._clipPointer.isActive).toBe(false);
      expect(editor.arrangement.canUndo).toBe(false);
    });
  }
});
