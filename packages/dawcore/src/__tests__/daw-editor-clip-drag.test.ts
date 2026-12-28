/**
 * A clip drag shows its change in the view and calls the arrangement once, on
 * release (#848 PR 3, P1): nothing in the arrangement changes while the
 * pointer moves, so a change during a drag always came from outside.
 *
 * The drag goes through the editor's real `PointerHandler` and
 * `ClipPointerHandler`; pointer capture of a fabricated pointer only warns.
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import {
  makeFakeAdapter,
  mountEditor,
  settle,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';
import { songTempoOf } from '@waveform-playlist/engine';
import type { Arrangement } from '@waveform-playlist/engine';
import { toSamples } from './helpers/samples';
import { isLoadingClip } from '@waveform-playlist/core';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
});

type Editor = HTMLElement & {
  _pointer: { onPointerDown(e: PointerEvent): void };
  _clipPointer: { isDragging: boolean };
  _arrangement: Arrangement;
  _reextractClipPeaks(...args: unknown[]): unknown;
  updateComplete: Promise<boolean>;
};

const editors: HTMLElement[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.remove();
  vi.restoreAllMocks();
});

const SR = 48000;
const SPP = 1024;

/** One track, clip A at 0-1 s and clip B at 2-3 s, loaded. */
async function setup(): Promise<{ editor: Editor; a: string; b: string }> {
  stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
  const fake = makeFakeAdapter({ sampleRate: SR });
  const mounted = await mountEditor({
    adapter: fake.adapter,
    before: (e) => {
      stubPeakPipeline(e);
      e.setAttribute('interactive-clips', '');
      e.setAttribute('clip-headers', '');
      e.setAttribute('samples-per-pixel', String(SPP));
    },
    html:
      '<daw-track name="T"><daw-audio-clip src="/a.wav" start="0" duration="1"></daw-audio-clip>' +
      '<daw-audio-clip src="/b.wav" start="2" duration="1"></daw-audio-clip></daw-track>',
  });
  const editor = mounted as unknown as Editor;
  editors.push(editor);
  await settle(mounted);
  await editor.updateComplete;
  const [a, b] = [...editor.querySelectorAll('daw-audio-clip')].map(
    (c) => (c as unknown as { clipId: string }).clipId
  );
  return { editor, a, b };
}

function startOf(editor: Editor, clipId: string): number {
  for (const t of editor._arrangement.getTracks()) {
    const clip = t.clips.find((c) => c.id === clipId);
    if (clip && !isLoadingClip(clip)) return toSamples(clip.start, SR);
  }
  throw new Error('no loaded clip ' + clipId);
}

function header(editor: Editor, clipId: string): HTMLElement {
  const el = editor.shadowRoot!.querySelector(
    '.clip-header[data-clip-id="' + clipId + '"]'
  ) as HTMLElement | null;
  if (!el) throw new Error('no header for ' + clipId);
  return el;
}

function container(editor: Editor, clipId: string): HTMLElement {
  return header(editor, clipId).closest('.clip-container') as HTMLElement;
}

const pe = (type: string, clientX: number) =>
  new PointerEvent(type, { clientX, pointerId: 1, isPrimary: true, bubbles: true });

function timeline(editor: Editor): HTMLElement {
  return editor.shadowRoot!.querySelector('.timeline') as HTMLElement;
}

/** Press the header of `clipId` at x=100 and move the pointer by each delta in turn. */
function drag(editor: Editor, clipId: string, deltas: number[]): void {
  const down = pe('pointerdown', 100);
  const target = header(editor, clipId);
  Object.defineProperty(down, 'composedPath', { value: () => [target] });
  vi.spyOn(console, 'warn').mockImplementation(() => {}); // fabricated pointer capture
  editor._pointer.onPointerDown(down);
  for (const d of deltas) timeline(editor).dispatchEvent(pe('pointermove', 100 + d));
}

function release(editor: Editor, type: 'pointerup' | 'pointercancel', clientX: number): void {
  timeline(editor).dispatchEvent(pe(type, clientX));
}

describe('<daw-editor> clip move previews and commits once (#848)', () => {
  it('a move drag changes nothing in the arrangement until release, then is one moveClip and one undo step', async () => {
    const { editor, a } = await setup();
    const version = editor._arrangement.tracksVersion;
    const left = parseFloat(container(editor, a).style.left) || 0;
    drag(editor, a, [5, 8, 10]);
    expect(editor._arrangement.tracksVersion).toBe(version);
    expect(startOf(editor, a)).toBe(0);
    expect(parseFloat(container(editor, a).style.left)).toBe(left + 10);
    release(editor, 'pointerup', 110);
    expect(startOf(editor, a)).toBe(10 * SPP);
    expect(editor._arrangement.tracksVersion).toBe(version + 1);
    editor._arrangement.undo();
    expect(startOf(editor, a)).toBe(0);
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('a move drag stops at a neighbour, as the release does', async () => {
    const { editor, a } = await setup();
    const left = parseFloat(container(editor, a).style.left) || 0;
    // +100 px is 102400 samples; clip B starts 48000 samples after A ends.
    drag(editor, a, [50, 100]);
    const held = container(editor, a).style.left;
    expect(parseFloat(held)).toBe(left + Math.floor(SR / SPP));
    release(editor, 'pointerup', 200);
    expect(startOf(editor, a)).toBe(SR);
    await editor.updateComplete;
    expect(container(editor, a).style.left).toBe(held);
  });

  it('pointercancel during a move leaves the arrangement as it was and the clip where it was drawn', async () => {
    const { editor, a } = await setup();
    const version = editor._arrangement.tracksVersion;
    const left = parseFloat(container(editor, a).style.left) || 0;
    drag(editor, a, [20]);
    release(editor, 'pointercancel', 120);
    expect(editor._arrangement.tracksVersion).toBe(version);
    expect(startOf(editor, a)).toBe(0);
    expect(parseFloat(container(editor, a).style.left)).toBe(left);
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('Escape during a move leaves the arrangement as it was', async () => {
    const { editor, a } = await setup();
    const version = editor._arrangement.tracksVersion;
    drag(editor, a, [20]);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(editor._clipPointer.isDragging).toBe(false);
    expect(editor._arrangement.tracksVersion).toBe(version);
    expect(startOf(editor, a)).toBe(0);
  });

  it("a page <daw-track> added during a clip drag enters at once and is not part of the drag's undo step", async () => {
    const { editor, a } = await setup();
    stubFetch({ '/c.wav': 'ok' });
    drag(editor, a, [10]);
    const added = document.createElement('daw-track');
    added.setAttribute('name', 'Late');
    editor.appendChild(added);
    await tick(3);
    expect(editor._arrangement.getTracks()).toHaveLength(2);
    release(editor, 'pointerup', 110);
    expect(startOf(editor, a)).toBe(10 * SPP);
    // One undo takes back the move only; the track added meanwhile stays.
    editor._arrangement.undo();
    expect(startOf(editor, a)).toBe(0);
    expect(editor._arrangement.getTracks()).toHaveLength(2);
  });
});

describe('a clip moved over a tempo change in beats mode', () => {
  /** What of clip `id` is drawn: its box, and each waveform's length and stretches. */
  function drawn(editor: Editor, id: string) {
    const box = container(editor, id);
    const waves = [...box.querySelectorAll('daw-waveform')] as Array<
      HTMLElement & { length: number; segments?: unknown; peaks: ArrayLike<number> }
    >;
    return {
      left: parseFloat(box.style.left),
      width: parseFloat(box.style.width),
      waves: waves.map((w) => ({
        length: w.length,
        segments: w.segments,
        peaks: Array.from(w.peaks),
      })),
    };
  }

  /** Clip B (2 to 3 s, beats 4 to 6) under 120 bpm, and 60 bpm from beat 8 (4 s), at 10 ticks per pixel. */
  async function setupBeats(hasCallbacks = false) {
    const { editor, b } = await setup();
    editor.setAttribute('scale-mode', 'beats');
    editor.setAttribute('ticks-per-pixel', '10');
    editor.setAttribute('snap-to', 'off');
    editor._arrangement.setMusicalTime({
      ppqn: 960,
      tempos: [
        { tick: 0, bpm: 120 },
        { tick: 8 * 960, bpm: 60 },
      ],
      meters: [],
    });
    const { secondsToTicks, ticksToSeconds } = songTempoOf(editor._arrangement);
    if (hasCallbacks) Object.assign(editor, { secondsToTicks, ticksToSeconds });
    await settle(editor as never);
    await editor.updateComplete;
    return { editor, b };
  }

  // From 384 px: across the change at 768 px, and past it.
  it.each([
    [300, 'by the tempos of the song', false],
    [600, 'by the tempos of the song', false],
    [300, 'with tick callbacks', true],
    [600, 'with tick callbacks', true],
  ])('is drawn %i px on as the drop leaves it, %s', async (dx, _name, hasCallbacks) => {
    const { editor, b } = await setupBeats(hasCallbacks);
    // Two beats of 96 px.
    expect(drawn(editor, b)).toMatchObject({ left: 384, width: 192 });
    expect(drawn(editor, b).waves).not.toEqual([]);

    drag(editor, b, [10, dx]);
    const held = drawn(editor, b);
    expect(held.left).toBe(384 + dx);
    // A second there is fewer beats than at the start.
    expect(held.width).toBeLessThan(192);

    release(editor, 'pointerup', 100 + dx);
    await tick();
    await editor.updateComplete;
    expect(drawn(editor, b)).toEqual(held);
  });

  it('keeps its peaks where a pixel is a time, and is cut anew over the tempos of even bars', async () => {
    const { editor, b } = await setupBeats();
    const cut = vi.spyOn(editor, '_reextractClipPeaks');
    drag(editor, b, [10, 20]);
    expect(cut).toHaveBeenCalled();
    release(editor, 'pointercancel', 120);

    editor.setAttribute('scale-mode', 'temporal');
    await editor.updateComplete;
    cut.mockClear();
    drag(editor, b, [10, 20]);
    expect(editor._clipPointer.isDragging).toBe(true);
    expect(cut).not.toHaveBeenCalled();
  });

  it('is drawn as before when the drag comes back or is cancelled', async () => {
    const { editor, b } = await setupBeats();
    const before = drawn(editor, b);
    drag(editor, b, [600, 5]);
    expect(drawn(editor, b)).toEqual({ ...before, left: 389 });
    timeline(editor).dispatchEvent(pe('pointermove', 700));
    release(editor, 'pointercancel', 700);
    expect(drawn(editor, b)).toEqual(before);
  });
});
