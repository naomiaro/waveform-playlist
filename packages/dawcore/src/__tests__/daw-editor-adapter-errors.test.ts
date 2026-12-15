// #1224: a playout adapter that throws after the arrangement made a change.
// The change stands (ruling on #1130), and the page hears of it with
// `daw-error` (`operation: 'adapter'`), as for a track that enters, a
// `<daw-clip>` the page moves or a split (#1130, #1227). A user's drag or
// trim then sends its own event, as for a change that worked.
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import { isLoadingClip } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';
import {
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  settle,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';
import type { FakeAdapter } from './helpers/editor-harness';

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

type Editor = HTMLElement & {
  _pointer: { onPointerDown(e: PointerEvent): void };
  _clipPointer: { onPointerCancel(e: PointerEvent): void };
  _arrangement: Arrangement;
  _childObserver: MutationObserver | null;
  adapter: unknown;
  updateComplete: Promise<boolean>;
  updateTrack(trackId: string, partial: Record<string, unknown>): void;
  addClip(trackId: string, config: Record<string, unknown>): Promise<string>;
  undo(): void;
  redo(): void;
};

const SR = 48000;
const SPP = 1024;

/** One track, clip A at 0-1 s and clip B at 2-3 s, loaded. */
async function setup(): Promise<{
  editor: Editor;
  fake: FakeAdapter;
  pipeline: Record<string, Mock>;
  trackId: string;
  a: string;
}> {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok', '/c.wav': 'ok' });
  const fake = makeFakeAdapter({ sampleRate: SR });
  let pipeline: Record<string, Mock> = {};
  const mounted = await mountEditor({
    adapter: fake.adapter,
    before: (e) => {
      pipeline = stubPeakPipeline(e);
      e.setAttribute('interactive-clips', '');
      e.setAttribute('clip-headers', '');
      e.setAttribute('samples-per-pixel', String(SPP));
    },
    html:
      '<daw-track name="T"><daw-clip src="/a.wav" start="0" duration="1"></daw-clip>' +
      '<daw-clip src="/b.wav" start="2" duration="1"></daw-clip></daw-track>',
  });
  const editor = mounted as unknown as Editor;
  editors.push(editor);
  await settle(mounted);
  await editor.updateComplete;
  const trackId = editor._arrangement.getTracks()[0].id;
  const a = (editor.querySelector('daw-clip') as unknown as { clipId: string }).clipId;
  return { editor, fake, pipeline, trackId, a };
}

/** The adapter throws on every track call from now on. */
function adapterDown(fake: FakeAdapter): Error {
  const down = new Error('adapter down');
  const fail = () => {
    throw down;
  };
  for (const method of [
    'setTracks',
    'addTrack',
    'removeTrack',
    'updateTrack',
    'setTrackVolume',
    'setTrackPan',
    'setTrackMute',
    'setTrackSolo',
  ]) {
    (fake.adapter[method] as Mock).mockImplementation(fail);
  }
  return down;
}

function record(editor: HTMLElement): Array<[string, unknown]> {
  const events: Array<[string, unknown]> = [];
  for (const type of ['daw-error', 'daw-clip-move', 'daw-clip-trim', 'daw-clip-error']) {
    editor.addEventListener(type, (e) => events.push([type, (e as CustomEvent).detail]));
  }
  return events;
}

function clipOf(editor: Editor, clipId: string) {
  for (const t of editor._arrangement.getTracks()) {
    const clip = t.clips.find((c) => c.id === clipId);
    if (clip && !isLoadingClip(clip)) return clip;
  }
  throw new Error('no loaded clip ' + clipId);
}

const pe = (type: string, clientX: number) =>
  new PointerEvent(type, { clientX, pointerId: 1, bubbles: true });

function timeline(editor: Editor): HTMLElement {
  return editor.shadowRoot!.querySelector('.timeline') as HTMLElement;
}

/** Press `target` at x=100 and move the pointer by each delta in turn. */
function press(editor: Editor, target: HTMLElement, deltas: number[]): void {
  const down = pe('pointerdown', 100);
  Object.defineProperty(down, 'composedPath', { value: () => [target] });
  vi.spyOn(console, 'warn').mockImplementation(() => {}); // fabricated pointer capture
  editor._pointer.onPointerDown(down);
  for (const d of deltas) timeline(editor).dispatchEvent(pe('pointermove', 100 + d));
}

function header(editor: Editor, clipId: string): HTMLElement {
  return editor.shadowRoot!.querySelector(
    '.clip-header[data-clip-id="' + clipId + '"]'
  ) as HTMLElement;
}

function boundary(editor: Editor, clipId: string, edge: 'left' | 'right'): HTMLElement {
  return editor.shadowRoot!.querySelector(
    '.clip-boundary[data-clip-id="' + clipId + '"][data-boundary-edge="' + edge + '"]'
  ) as HTMLElement;
}

describe('<daw-editor>: a drag or a trim while the adapter throws (#1224)', () => {
  it('a move stands: daw-error, then daw-clip-move with the delta applied', async () => {
    const { editor, fake, a } = await setup();
    press(editor, header(editor, a), [5, 10]);
    const events = record(editor);
    const down = adapterDown(fake);

    timeline(editor).dispatchEvent(pe('pointerup', 110));

    expect(clipOf(editor, a).start).toBeCloseTo((10 * SPP) / SR, 9);
    expect(events.map(([type]) => type)).toEqual(['daw-error', 'daw-clip-move']);
    expect(events[0][1]).toEqual({ operation: 'adapter', error: down });
    const detail = events[1][1] as { trackId: string; clipId: string; delta: number };
    expect(detail.clipId).toBe(a);
    expect(detail.delta).toBeCloseTo((10 * SPP) / SR, 9);
    // One undo step, as a move that worked.
    expect(editor._arrangement.canUndo).toBe(true);
  });

  it('a trim stands: daw-error, then daw-clip-trim', async () => {
    const { editor, fake, a } = await setup();
    press(editor, boundary(editor, a, 'right'), [-5, -10]);
    const events = record(editor);
    const down = adapterDown(fake);

    timeline(editor).dispatchEvent(pe('pointerup', 90));

    expect(clipOf(editor, a).duration).toBeCloseTo(1 - (10 * SPP) / SR, 9);
    expect(events.map(([type]) => type)).toEqual(['daw-error', 'daw-clip-trim']);
    expect(events[0][1]).toEqual({ operation: 'adapter', error: down });
    expect((events[1][1] as { boundary: string }).boundary).toBe('right');
  });

  it('a move the adapter did not throw on sends no daw-error', async () => {
    const { editor, a } = await setup();
    press(editor, header(editor, a), [5, 10]);
    const events = record(editor);

    timeline(editor).dispatchEvent(pe('pointerup', 110));

    expect(events.map(([type]) => type)).toEqual(['daw-clip-move']);
  });
});

describe('<daw-editor>: updateTrack() while the adapter throws (#1224)', () => {
  it('a mix change stands and is reported with daw-error; every field given is applied', async () => {
    const { editor, fake, trackId } = await setup();
    const events = record(editor);
    const down = adapterDown(fake);

    expect(() => editor.updateTrack(trackId, { volume: 0.5, pan: -0.5 })).toThrow(down);

    const mix = editor._arrangement.getMixer().get(trackId);
    expect(mix?.volume).toBe(0.5);
    expect(mix?.pan).toBe(-0.5);
    // One report for the call.
    expect(events).toEqual([['daw-error', { operation: 'adapter', error: down }]]);
  });

  it('a <daw-track> mix property set is reported the same way', async () => {
    const { editor, fake, trackId } = await setup();
    const events = record(editor);
    const down = adapterDown(fake);
    const trackEl = editor.querySelector('daw-track') as unknown as { muted: boolean };

    expect(() => {
      trackEl.muted = true;
    }).toThrow(down);

    expect(editor._arrangement.getMixer().get(trackId)?.muted).toBe(true);
    expect(events).toEqual([['daw-error', { operation: 'adapter', error: down }]]);
  });

  it('a change the arrangement refuses is not reported as the adapter', async () => {
    const { editor, fake, trackId } = await setup();
    const events = record(editor);
    adapterDown(fake);
    const refusal = new Error('refused');
    vi.spyOn(editor._arrangement, 'setTrackVolume').mockImplementation(() => {
      throw refusal;
    });

    expect(() => editor.updateTrack(trackId, { volume: 0.5 })).toThrow(refusal);

    expect(events).toEqual([]);
  });
});

describe('<daw-editor>: addClip() while the adapter throws (#1224)', () => {
  // A clip whose audio is loaded already (its source is another clip's) is
  // sent to the adapter as the call adds it.
  it('the clip stays; daw-error, no daw-clip-error; the call rejects with the adapter error', async () => {
    const { editor, fake, trackId } = await setup();
    const events = record(editor);
    const down = adapterDown(fake);

    const added = editor.addClip(trackId, { src: '/a.wav', start: 4, duration: 1 });

    await expect(added).rejects.toBe(down);
    expect(editor._arrangement.getTracks()[0].clips).toHaveLength(3);
    expect(events).toEqual([['daw-error', { operation: 'adapter', error: down }]]);
    expect(editor._arrangement.getTracks()[0].clips.every((c) => !isLoadingClip(c))).toBe(true);
  });
});

describe('<daw-editor>: undo() and redo() while the adapter throws (#1224)', () => {
  it('each stands and is reported with daw-error', async () => {
    const { editor, fake, trackId } = await setup();
    editor.updateTrack(trackId, { volume: 0.5 });
    const events = record(editor);
    const down = adapterDown(fake);
    const volume = () => editor._arrangement.getMixer().get(trackId)?.volume;

    expect(() => editor.undo()).toThrow(down);
    expect(volume()).toBe(1);
    expect(() => editor.redo()).toThrow(down);
    expect(volume()).toBe(0.5);

    expect(events).toEqual([
      ['daw-error', { operation: 'adapter', error: down }],
      ['daw-error', { operation: 'adapter', error: down }],
    ]);
  });
});

describe('<daw-editor>: a revert that throws while the editor disconnects (#1224)', () => {
  it('the rest of the teardown runs', async () => {
    const { editor, fake, pipeline, a } = await setup();
    press(editor, header(editor, a), []);
    const broken = new Error('revert failed');
    vi.spyOn(editor._clipPointer, 'onPointerCancel').mockImplementation(() => {
      throw broken;
    });

    editor.remove();
    await tick();

    expect(editor._childObserver).toBeNull();
    expect(pipeline.terminate).toHaveBeenCalled();
    expect(fake.adapter.dispose).toHaveBeenCalled();
    expect(editor.adapter).toBeNull();
    // The revert's error is not lost.
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('revert failed'));
  });

  it('the other drags in progress are cancelled too', async () => {
    const { editor, a } = await setup();
    press(editor, header(editor, a), []);
    vi.spyOn(editor._clipPointer, 'onPointerCancel').mockImplementation(() => {
      throw new Error('revert failed');
    });
    // A track reorder drag by a second pointer.
    const reorder = (editor as unknown as { _trackReorderDrag: object })._trackReorderDrag;
    vi.spyOn(reorder as { isActive: boolean }, 'isActive', 'get').mockReturnValue(true);
    const cancel = vi.spyOn(reorder as { cancel(): void }, 'cancel').mockImplementation(() => {});

    editor.remove();

    expect(cancel).toHaveBeenCalled();
  });
});
