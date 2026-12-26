// The tempo changes while the edge of a clip is held: the trim is cancelled
// when the change is under the clip, whose box is then another one.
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

  it('a move after a trim is not held to the tempo of the trim', async () => {
    const { editor, settled, hold, release } = await mounted({ callbacks: true });
    hold('right', -48);
    release(-48);
    await settled();
    setTempo(editor, 960);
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
