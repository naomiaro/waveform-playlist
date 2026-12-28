// #1224: a playout adapter that throws after the arrangement made a change.
// The change stands (ruling on #1130), and the page hears of it with
// `daw-error` (`operation: 'adapter'`), as for a track that enters, a
// `<daw-audio-clip>` the page moves or a split (#1130, #1227). A user's drag or
// trim then sends its own event, as for a change that worked. A call that is
// not a load returns normally, as splitAtPlayhead() does (maintainer).
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import { createTrack, isLoadingClip } from '@waveform-playlist/core';
import { createArrangement, type Arrangement } from '@waveform-playlist/engine';
import {
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  settle,
  stubFetch,
  stripControl,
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
  adapter: unknown;
  updateComplete: Promise<boolean>;
  updateTrack(trackId: string, partial: Record<string, unknown>): void;
  addClip(trackId: string, config: Record<string, unknown>): Promise<string>;
  removeTrack(trackId: string): void;
  reorderTrack(trackId: string, toIndex: number): void;
  removeClip(clipId: string): void;
  updateClip(clipId: string, partial: Record<string, unknown>): void;
  undo(): void;
  redo(): void;
};

const SR = 48000;
const SPP = 1024;

const TWO_CLIPS =
  '<daw-track name="T"><daw-audio-clip src="/a.wav" start="0" duration="1"></daw-audio-clip>' +
  '<daw-audio-clip src="/b.wav" start="2" duration="1"></daw-audio-clip></daw-track>';

/** By default one track, clip A at 0-1 s and clip B at 2-3 s, loaded. */
async function setup(html = TWO_CLIPS): Promise<{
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
    html,
  });
  const editor = mounted as unknown as Editor;
  editors.push(editor);
  await settle(mounted);
  await editor.updateComplete;
  const trackId = editor._arrangement.getTracks()[0].id;
  const a =
    (editor.querySelector('daw-audio-clip') as unknown as { clipId: string } | null)?.clipId ?? '';
  return { editor, fake, pipeline, trackId, a };
}

const ADAPTER_CALLS = [
  'setTracks',
  'addTrack',
  'removeTrack',
  'updateTrack',
  'setTrackVolume',
  'setTrackPan',
  'setTrackMute',
  'setTrackSolo',
];

/** The adapter throws on every track call from now on. */
function adapterDown(fake: FakeAdapter): Error {
  const down = new Error('adapter down');
  const fail = () => {
    throw down;
  };
  for (const method of ADAPTER_CALLS) (fake.adapter[method] as Mock).mockImplementation(fail);
  return down;
}

/** Each failure throws an error of its own, as a real adapter does. */
function adapterDownWithNewErrors(fake: FakeAdapter, name = 'down'): Error[] {
  const errors: Error[] = [];
  const fail = () => {
    errors.push(new Error(name + ' ' + String(errors.length + 1)));
    throw errors[errors.length - 1];
  };
  for (const method of ADAPTER_CALLS) (fake.adapter[method] as Mock).mockImplementation(fail);
  return errors;
}

const details = (errors: Error[]) =>
  errors.map((error) => ['daw-error', { operation: 'adapter', error }]);

function record(editor: HTMLElement): Array<[string, unknown]> {
  const events: Array<[string, unknown]> = [];
  for (const type of [
    'daw-error',
    'daw-clip-move',
    'daw-clip-trim',
    'daw-clip-error',
    'daw-track-removed',
  ]) {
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
  new PointerEvent(type, { clientX, pointerId: 1, isPrimary: true, bubbles: true });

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
    const errors = adapterDownWithNewErrors(fake);

    expect(() => editor.updateTrack(trackId, { volume: 0.5, pan: -0.5 })).not.toThrow();

    const mix = editor._arrangement.getMixer().get(trackId);
    expect(mix?.volume).toBe(0.5);
    expect(mix?.pan).toBe(-0.5);
    // One report for each change the adapter threw on, in order, before the call returned.
    expect(errors).toHaveLength(2);
    expect(events).toEqual(details(errors));
    await tick();
    expect(events).toHaveLength(2);
  });

  it('a <daw-track> mix property set is reported the same way', async () => {
    const { editor, fake, trackId } = await setup();
    const events = record(editor);
    const down = adapterDown(fake);
    const trackEl = editor.querySelector('daw-track') as unknown as { muted: boolean };

    expect(() => {
      trackEl.muted = true;
    }).not.toThrow();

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

  // The clip stands with its audio: it is announced as any loaded clip (#1010).
  it('the clip that stands is announced ready, and the call still rejects', async () => {
    const { editor, fake, trackId } = await setup();
    const ready: string[] = [];
    editor.addEventListener('daw-clip-ready', (e) =>
      ready.push((e as CustomEvent<{ clipId: string }>).detail.clipId)
    );
    const down = adapterDown(fake);

    const added = editor.addClip(trackId, { src: '/a.wav', start: 4, duration: 1 });

    await expect(added).rejects.toBe(down);
    const clips = editor._arrangement.getTracks()[0].clips;
    expect(ready).toEqual([clips[clips.length - 1].id]);
  });
});

describe('<daw-editor>: addClip() of a clip whose audio is loaded already (#1010)', () => {
  // The clip is ready during the arrangement call that adds it: an abort a
  // page's daw-clip-ready listener makes then is an abort after the load.
  it('an abort from a daw-clip-ready listener of the page changes nothing', async () => {
    const { editor, trackId } = await setup();
    const caller = new AbortController();
    const onReady = () => caller.abort(new Error('page abort'));
    document.addEventListener('daw-clip-ready', onReady);
    try {
      const add = editor.addClip as unknown as (
        trackId: string,
        config: Record<string, unknown>,
        options: { signal: AbortSignal }
      ) => Promise<string>;
      const clipId = await add.call(
        editor,
        trackId,
        { src: '/a.wav', start: 4, duration: 1 },
        { signal: caller.signal }
      );

      expect(caller.signal.aborted).toBe(true);
      const ids = editor._arrangement.getTracks()[0].clips.map((c) => c.id);
      expect(ids).toContain(clipId);
    } finally {
      document.removeEventListener('daw-clip-ready', onReady);
    }
  });
});

describe('<daw-editor>: a swap from a daw-clip-ready listener during addClip() (#1010)', () => {
  // The clip is ready during the arrangement call that adds it: a swap the
  // page makes then is after the load, and the call resolves.
  it('the call resolves with the clip id', async () => {
    const { editor, trackId } = await setup();
    let swapped = false;
    const onReady = () => {
      if (swapped) return;
      swapped = true;
      (editor as unknown as { arrangement: Arrangement }).arrangement = createArrangement();
    };
    document.addEventListener('daw-clip-ready', onReady);
    try {
      const clipId = await editor.addClip(trackId, { src: '/a.wav', start: 4, duration: 1 });

      expect(swapped).toBe(true);
      expect(typeof clipId).toBe('string');
    } finally {
      document.removeEventListener('daw-clip-ready', onReady);
    }
  });
});

describe('<daw-editor>: addTrack() of audio loaded already while the adapter throws (#1010)', () => {
  // The maintainer's ruling on #1010: the track that stands is announced
  // ready, then daw-error; the call still rejects with the adapter's error.
  it('daw-track-ready, then daw-error; the call rejects and the track stays', async () => {
    const { editor, fake } = await setup();
    const events: string[] = [];
    for (const type of ['daw-track-ready', 'daw-error']) {
      editor.addEventListener(type, () => events.push(type));
    }
    const down = adapterDown(fake);
    const addTrack = (
      editor as unknown as { addTrack(config: Record<string, unknown>): Promise<string> }
    ).addTrack.bind(editor);

    const added = addTrack({ name: 'Z', clips: [{ src: '/a.wav', start: 0, duration: 1 }] });

    await expect(added).rejects.toBe(down);
    expect(editor._arrangement.getTracks()).toHaveLength(2);
    expect(events).toEqual(['daw-track-ready', 'daw-error']);
  });
});

describe('<daw-editor>: undo() and redo() while the adapter throws (#1224)', () => {
  it('each stands and is reported with daw-error', async () => {
    const { editor, fake, trackId } = await setup();
    editor.updateTrack(trackId, { volume: 0.5 });
    const events = record(editor);
    const down = adapterDown(fake);
    const volume = () => editor._arrangement.getMixer().get(trackId)?.volume;

    expect(() => editor.undo()).not.toThrow();
    expect(volume()).toBe(1);
    expect(() => editor.redo()).not.toThrow();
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

describe('<daw-editor>: a user gesture while the adapter throws sends one daw-error (#1224)', () => {
  it('a Mute click in the strip', async () => {
    const { editor, fake, trackId } = await setup();
    const events = record(editor);
    const down = adapterDown(fake);
    const mute = await stripControl(editor, trackId, 'daw-mute-button');

    mute.click();

    expect(editor._arrangement.getMixer().get(trackId)?.muted).toBe(true);
    expect(events).toEqual([['daw-error', { operation: 'adapter', error: down }]]);
  });

  it('Ctrl+Z of <daw-keyboard-shortcuts undo>', async () => {
    const { editor, fake, trackId } = await setup(
      TWO_CLIPS + '<daw-keyboard-shortcuts undo></daw-keyboard-shortcuts>'
    );
    editor.updateTrack(trackId, { volume: 0.5 });
    await tick();
    const events = record(editor);
    const down = adapterDown(fake);

    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })
    );

    expect(editor._arrangement.getMixer().get(trackId)?.volume).toBe(1);
    expect(events).toEqual([['daw-error', { operation: 'adapter', error: down }]]);
  });
});

describe('<daw-editor>: removals while the adapter throws (#1224)', () => {
  it('removeTrack(): the track goes; daw-error, then daw-track-removed', async () => {
    const { editor, fake, trackId } = await setup();
    const events = record(editor);
    const down = adapterDown(fake);

    editor.removeTrack(trackId);
    await tick();

    expect(editor._arrangement.getTracks()).toHaveLength(0);
    expect(events).toEqual([
      ['daw-error', { operation: 'adapter', error: down }],
      ['daw-track-removed', { trackId }],
    ]);
  });

  it('removeClip(): the clip goes; daw-error', async () => {
    const { editor, fake, a } = await setup();
    const events = record(editor);
    const down = adapterDown(fake);

    editor.removeClip(a);
    await tick();

    const held = editor._arrangement.getTracks()[0].clips.map((c) => c.id);
    expect(held).not.toContain(a);
    expect(held).toHaveLength(1);
    expect(events).toEqual([['daw-error', { operation: 'adapter', error: down }]]);
  });
});

describe('<daw-editor>: clip changes while the adapter throws (#1224)', () => {
  it('updateClip(): the change stands; daw-error, no daw-clip-error', async () => {
    const { editor, fake, a } = await setup();
    const events = record(editor);
    const down = adapterDown(fake);

    expect(() => editor.updateClip(a, { gain: 0.5 })).not.toThrow();

    expect(clipOf(editor, a).gain).toBe(0.5);
    expect(events).toEqual([['daw-error', { operation: 'adapter', error: down }]]);
  });

  it('a <daw-audio-clip> property set: the same', async () => {
    const { editor, fake, a } = await setup();
    const events = record(editor);
    const down = adapterDown(fake);
    const clipEl = editor.querySelector('daw-audio-clip') as unknown as { start: number };

    clipEl.start = 0.5;
    await tick();

    expect(clipOf(editor, a).start).toBe(0.5);
    expect(events).toEqual([['daw-error', { operation: 'adapter', error: down }]]);
  });

  it('a <daw-track src> change: the new clip stands; daw-error', async () => {
    const { editor, fake } = await setup('<daw-track name="S" src="/a.wav"></daw-track>');
    const before = editor._arrangement.getTracks()[0].clips.map((c) => c.id);
    const events = record(editor);
    const down = adapterDown(fake);
    const trackEl = editor.querySelector('daw-track') as unknown as {
      src: string;
      updateComplete: Promise<boolean>;
    };

    trackEl.src = '/b.wav';
    await trackEl.updateComplete;
    await tick();

    const after = editor._arrangement.getTracks()[0].clips.map((c) => c.id);
    expect(after).toHaveLength(1);
    expect(after[0]).not.toBe(before[0]);
    // The adapter threw twice: on the change, and on the new clip's audio (#1237).
    expect(events.filter(([type]) => type === 'daw-error')).toEqual([
      ['daw-error', { operation: 'adapter', error: down }],
      ['daw-error', { operation: 'adapter', error: down }],
    ]);
  });
});

describe('<daw-editor>: a clip still loading does not reach the adapter (#1224)', () => {
  it('updateClip() of a loading clip with the adapter down sends no daw-error', async () => {
    const { editor, fake, trackId } = await setup();
    const held = fake.holdDecode('/c.wav');
    stubFetch({ '/c.wav': 'ok' });
    void editor.addClip(trackId, { src: '/c.wav', start: 4, duration: 1 }).catch(() => {});
    await tick();
    const loading = editor._arrangement.getTracks()[0].clips.find((c) => isLoadingClip(c));
    expect(loading).toBeDefined();
    const events = record(editor);
    adapterDown(fake);

    editor.updateClip(loading!.id, { start: 5 });

    const after = editor._arrangement.getTracks()[0].clips.find((c) => c.id === loading!.id);
    expect(after?.start).toBe(5);
    expect(events).toEqual([]);
    held.resolve();
  });

  it('after an earlier adapter failure it does (every track is sent again): daw-error, the call returns', async () => {
    const { editor, fake, trackId, a } = await setup();
    const held = fake.holdDecode('/c.wav');
    stubFetch({ '/c.wav': 'ok' });
    void editor.addClip(trackId, { src: '/c.wav', start: 4, duration: 1 }).catch(() => {});
    await tick();
    const loading = editor._arrangement.getTracks()[0].clips.find((c) => isLoadingClip(c))!;
    const down = adapterDown(fake);
    editor.updateClip(a, { gain: 0.5 });
    const events = record(editor);

    expect(() => editor.updateClip(loading.id, { start: 5 })).not.toThrow();

    const after = editor._arrangement.getTracks()[0].clips.find((c) => c.id === loading.id);
    expect(after?.start).toBe(5);
    expect(events).toEqual([['daw-error', { operation: 'adapter', error: down }]]);
    held.resolve();
  });
});

describe('<daw-editor>: a rename after an earlier adapter failure (#1224)', () => {
  it('updateTrack() name: the rename stands; daw-error, the call returns', async () => {
    const { editor, fake, trackId, a } = await setup();
    const down = adapterDown(fake);
    // A clip change the adapter threw on: the engine sends every track on the next change.
    editor.updateClip(a, { gain: 0.5 });
    const events = record(editor);

    expect(() => editor.updateTrack(trackId, { name: 'Z' })).not.toThrow();

    expect(editor._arrangement.getTracks()[0].name).toBe('Z');
    expect(events).toEqual([['daw-error', { operation: 'adapter', error: down }]]);
  });

  it('a <daw-track> name set: the same', async () => {
    const { editor, fake, a } = await setup();
    const down = adapterDown(fake);
    // A clip change the adapter threw on: the engine sends every track on the next change.
    editor.updateClip(a, { gain: 0.5 });
    const events = record(editor);
    const trackEl = editor.querySelector('daw-track') as unknown as { name: string };

    expect(() => {
      trackEl.name = 'Z';
    }).not.toThrow();

    expect(editor._arrangement.getTracks()[0].name).toBe('Z');
    expect(events).toEqual([['daw-error', { operation: 'adapter', error: down }]]);
  });
});

describe('<daw-editor>: undo() and redo() with an app transaction open (#1224)', () => {
  it.each(['undo', 'redo'] as const)(
    '%s() with no transaction open aborts nothing and warns nothing',
    async (which) => {
      const { editor, trackId } = await setup();
      editor.updateTrack(trackId, { volume: 0.5 });
      if (which === 'redo') editor.undo();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      editor[which]();

      expect(warn).not.toHaveBeenCalled();
      expect(editor._arrangement.getMixer().get(trackId)?.volume).toBe(which === 'undo' ? 1 : 0.5);
    }
  );

  it.each(['undo', 'redo'] as const)(
    '%s(): the abort and the step are each reported, and the step runs',
    async (which) => {
      const { editor, fake, trackId } = await setup();
      editor.updateTrack(trackId, { volume: 0.5 });
      if (which === 'redo') editor.undo();
      const volumeBefore = editor._arrangement.getMixer().get(trackId)?.volume;
      editor._arrangement.beginTransaction();
      editor.updateTrack(trackId, { pan: -0.5 });
      const errors = vi.mocked(console.error);
      errors.mockClear();
      const events = record(editor);
      const down = adapterDown(fake);

      expect(() => editor[which]()).not.toThrow();

      const mix = editor._arrangement.getMixer().get(trackId);
      expect(mix?.pan).toBe(0);
      expect(mix?.volume).toBe(which === 'undo' ? 1 : 0.5);
      expect(mix?.volume).not.toBe(volumeBefore);
      expect(editor._arrangement.inTransaction).toBe(false);
      expect(events).toEqual([
        ['daw-error', { operation: 'adapter', error: down }],
        ['daw-error', { operation: 'adapter', error: down }],
      ]);
      const during = errors.mock.calls.map((call) => String(call[0]));
      expect(during.some((text) => text.includes('transaction'))).toBe(true);
    }
  );
});

describe('<daw-editor>: a reorder does not reach the adapter (#1224)', () => {
  it('reorderTrack() with the adapter down sends no daw-error', async () => {
    const { editor, fake } = await setup(
      '<daw-track name="A"><daw-audio-clip src="/a.wav" duration="1"></daw-audio-clip></daw-track>' +
        '<daw-track name="B"><daw-audio-clip src="/b.wav" duration="1"></daw-audio-clip></daw-track>'
    );
    const events = record(editor);
    adapterDown(fake);
    const [first] = editor._arrangement.getTracks().map((t) => t.id);

    editor.reorderTrack(first, 1);

    expect(editor._arrangement.getTracks()[1].id).toBe(first);
    expect(events).toEqual([]);
  });
});

// The entry tells a refusal from an adapter throw by the arrangement's
// versions (callPastAdapter), not by whether the track is there: the two
// differ when the page changes the tracks from inside the entry.
describe('<daw-editor>: a track entry the page changes from inside (#1224)', () => {
  it('a track whose id the page adds during the entry is refused: daw-track-error, no daw-error', async () => {
    const { editor } = await setup();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const events = record(editor);
    const trackErrors: Error[] = [];
    editor.addEventListener('daw-track-error', (e) =>
      trackErrors.push((e as CustomEvent<{ error: Error }>).detail.error)
    );
    const track = document.createElement('daw-track');
    track.setAttribute('name', 'D');
    // Two overlapping clips: the second is refused before the add, with daw-clip-error.
    track.innerHTML =
      '<daw-audio-clip src="/a.wav" start="0" duration="2"></daw-audio-clip>' +
      '<daw-audio-clip src="/b.wav" start="1" duration="1"></daw-audio-clip>';
    let added = false;
    editor.addEventListener('daw-clip-error', () => {
      const id = (track as unknown as { trackId?: string }).trackId;
      if (added || !id) return;
      added = true;
      editor._arrangement.addTrack({ ...createTrack({ name: 'dup', clips: [] }), id });
    });

    editor.appendChild(track);
    await tick(4);

    expect(added).toBe(true);
    expect(trackErrors.map((e) => e.message)).toEqual([
      expect.stringContaining('Duplicate track id'),
    ]);
    expect(events.filter(([type]) => type === 'daw-error')).toEqual([]);
  });

  it('a track a subscriber removes as it is added, adapter down: addTrack() rejects with the adapter error, one daw-error for each change', async () => {
    const { editor, fake } = await setup();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const events = record(editor);
    const trackErrors: unknown[] = [];
    editor.addEventListener('daw-track-error', (e) => trackErrors.push(e));
    const down = adapterDown(fake);
    let once = true;
    editor._arrangement.subscribe((info) => {
      if (!once || info.type !== 'add') return;
      once = false;
      const tracks = editor._arrangement.getTracks();
      const last = tracks[tracks.length - 1];
      try {
        if (last) editor._arrangement.removeTrack(last.id);
      } catch {
        // the adapter throws on the removal too
      }
    });
    const addTrack = (
      editor as unknown as { addTrack(c: Record<string, unknown>): Promise<string> }
    ).addTrack;

    await expect(addTrack.call(editor, { name: 'S' })).rejects.toBe(down);
    await tick(3);

    // The adapter threw on the add and on the removal.
    expect(events.filter(([type]) => type === 'daw-error')).toEqual(details([down, down]));
    expect(trackErrors).toEqual([]);
  });
});

// What no method of the editor reports: the engine's `adaptererror`.
describe('<daw-editor>: an adapter error with no edit of the editor to report it', () => {
  it('audio that arrives after its clip was added (#1237): one daw-error, the clip is loaded', async () => {
    const { editor, fake, trackId } = await setup();
    const held = fake.holdDecode('/c.wav');
    stubFetch({ '/c.wav': 'ok' });
    const added = editor.addClip(trackId, { src: '/c.wav', start: 4, duration: 1 });
    await tick();
    const errors = adapterDownWithNewErrors(fake);
    const events = record(editor);
    const logged = vi.mocked(console.error);
    logged.mockClear();

    held.resolve();
    const clipId = await added;
    await tick();

    expect(isLoadingClip(clipOf(editor, clipId))).toBe(false);
    expect(errors).toHaveLength(1);
    expect(events).toEqual(details(errors));
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('two calls of the page in one task: one daw-error each', async () => {
    const { editor, fake, trackId, a } = await setup();
    const errors = adapterDownWithNewErrors(fake);
    const events = record(editor);

    expect(() => editor._arrangement.moveClip(a, 0.25)).toThrow('down 1');
    expect(() => editor._arrangement.setTrackVolume(trackId, 0.5)).toThrow('down 2');
    await tick();

    expect(errors).toHaveLength(2);
    expect(events).toEqual(details(errors));
  });

  it('a call of the page on the arrangement: it throws, and one daw-error', async () => {
    const { editor, fake, a } = await setup();
    const errors = adapterDownWithNewErrors(fake);
    const events = record(editor);

    expect(() => editor._arrangement.moveClip(a, 0.25)).toThrow('down 1');
    await tick();

    expect(events).toEqual(details(errors));
    expect(errors).toHaveLength(1);
  });

  it('a <daw-audio-clip> the page moves between tracks: the adapter throws on each half, two daw-error', async () => {
    const { editor, fake } = await setup(
      '<daw-track name="A"><daw-audio-clip src="/a.wav" duration="1"></daw-audio-clip></daw-track>' +
        '<daw-track name="B"><daw-audio-clip src="/b.wav" start="3" duration="1"></daw-audio-clip></daw-track>'
    );
    const errors = adapterDownWithNewErrors(fake);
    const events = record(editor);
    const [, b] = Array.from(editor.querySelectorAll('daw-track'));

    b.appendChild(editor.querySelector('daw-audio-clip')!);
    await tick(4);

    expect(editor._arrangement.getTracks().map((t) => t.clips.length)).toEqual([0, 2]);
    expect(errors).toHaveLength(2);
    expect(events).toEqual(details(errors));
  });

  it('two <daw-audio-clip> moved in one task: the errors of a move are reported before the next one', async () => {
    const { editor, fake } = await setup(TWO_CLIPS + '<daw-track name="B"></daw-track>');
    adapterDownWithNewErrors(fake);
    const held: number[] = [];
    editor.addEventListener('daw-error', () =>
      held.push(editor._arrangement.getTracks()[1].clips.length)
    );
    const b = editor.querySelectorAll('daw-track')[1];

    const logged = vi.mocked(console.error);
    logged.mockClear();
    b.append(...editor.querySelectorAll('daw-audio-clip'));
    await tick(4);

    expect(held).toEqual([1, 1, 2, 2]);
    for (const [text] of logged.mock.calls) {
      expect(text).toContain('while a <daw-audio-clip> moved to another track');
    }
  });

  it('addClip(): reported before the call returns', async () => {
    const { editor, fake, trackId } = await setup();
    const errors = adapterDownWithNewErrors(fake);
    const events = record(editor);

    const added = editor.addClip(trackId, { src: '/a.wav', start: 4, duration: 1 });

    expect(errors).toHaveLength(1);
    expect(events).toEqual(details(errors));
    await expect(added).rejects.toBe(errors[0]);
  });

  it('addClip() the adapter throws on twice: the call rejects with the first error', async () => {
    const { editor, fake, trackId } = await setup();
    const errors = adapterDownWithNewErrors(fake);
    let nested = false;
    editor._arrangement.subscribe(() => {
      if (nested) return;
      nested = true;
      editor.updateTrack(trackId, { volume: 0.5 });
    });

    const reason = await editor
      .addClip(trackId, { src: '/a.wav', start: 4, duration: 1 })
      .catch((error: unknown) => error);

    expect(errors).toHaveLength(2);
    expect(reason).toBe(errors[0]);
  });

  it('an adapter failure after a refused edit is still reported', async () => {
    const { editor, fake, trackId } = await setup();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(editor.addClip(trackId, { src: '/a.wav', start: 0, duration: 1 })).rejects.toThrow(
      /overlap/
    );
    const errors = adapterDownWithNewErrors(fake);
    const events = record(editor);

    editor.updateTrack(trackId, { volume: 0.5 });

    expect(errors).toHaveLength(1);
    expect(events).toEqual(details(errors));
  });

  it('two tracks that enter in one task: the error of each follows its own daw-track-ready', async () => {
    const { editor, fake } = await setup();
    const types: string[] = [];
    for (const type of ['daw-track-ready', 'daw-error']) {
      editor.addEventListener(type, () => types.push(type));
    }
    adapterDownWithNewErrors(fake);
    const { addTrack } = editor as unknown as {
      addTrack(config: Record<string, unknown>): Promise<string>;
    };
    const config = { clips: [{ src: '/a.wav', start: 0, duration: 1 }] };

    await Promise.allSettled([addTrack.call(editor, config), addTrack.call(editor, config)]);

    expect(types).toEqual(['daw-track-ready', 'daw-error', 'daw-track-ready', 'daw-error']);
  });

  it('a change made from inside a listener (#1255): each failure is reported once', async () => {
    const { editor, fake, trackId, a } = await setup();
    const errors = adapterDownWithNewErrors(fake);
    const events = record(editor);
    let nested = false;
    editor._arrangement.subscribe(() => {
      if (nested) return;
      nested = true;
      editor.updateTrack(trackId, { volume: 0.5 });
    });

    editor.updateClip(a, { gain: 0.5 });
    await tick();

    expect(errors).toHaveLength(2);
    expect(events).toEqual(details(errors));
  });

  it('one error object thrown on a call of the page and on an edit of the editor: two daw-error', async () => {
    const { editor, fake, a } = await setup();
    const down = adapterDown(fake);
    const events = record(editor);

    expect(() => editor._arrangement.moveClip(a, 0.25)).toThrow(down);
    editor.updateClip(a, { gain: 0.5 });
    await tick();

    expect(events).toEqual(details([down, down]));
  });

  it('a call of the page, then an edit of the editor: reported in the order the adapter threw', async () => {
    const { editor, fake, a } = await setup();
    const errors = adapterDownWithNewErrors(fake);
    const events = record(editor);
    const logged = vi.mocked(console.error);
    logged.mockClear();

    expect(() => editor._arrangement.moveClip(a, 0.25)).toThrow('down 1');
    editor.updateClip(a, { gain: 0.5 });

    expect(errors).toHaveLength(2);
    // Both before updateClip() returned.
    expect(events).toEqual(details(errors));
    expect(logged.mock.calls.map(([text]) => String(text))).toEqual([
      expect.stringContaining('a change of the arrangement was applied'),
      expect.stringContaining('clip "' + a + '" changed'),
    ]);
  });

  it('a daw-error listener that edits: the waiting errors go first', async () => {
    const { editor, fake, trackId, a } = await setup();
    const errors = adapterDownWithNewErrors(fake);
    const events = record(editor);
    let edited = false;
    editor.addEventListener('daw-error', () => {
      if (edited) return;
      edited = true;
      editor.updateClip(a, { gain: 0.5 });
    });

    editor.updateTrack(trackId, { volume: 0.5, pan: -0.5 });

    expect(errors).toHaveLength(3);
    expect(events).toEqual(details(errors));
  });

  it('an edit made from a listener during addTrack(): its report waits for daw-track-ready', async () => {
    const { editor, fake, a } = await setup();
    const types: string[] = [];
    for (const type of ['daw-track-ready', 'daw-error']) {
      editor.addEventListener(type, () => types.push(type));
    }
    const errors = adapterDownWithNewErrors(fake);
    let nested = false;
    editor.addEventListener('daw-clip-ready', () => {
      if (nested) return;
      nested = true;
      editor.updateClip(a, { gain: 0.5 });
    });
    const { addTrack } = editor as unknown as {
      addTrack(config: Record<string, unknown>): Promise<string>;
    };

    const added = addTrack.call(editor, {
      name: 'Z',
      clips: [{ src: '/a.wav', start: 0, duration: 1 }],
    });

    const reason = await added.catch((error: unknown) => error);
    expect(errors).toHaveLength(2);
    expect(reason).toBe(errors[0]);
    expect(nested).toBe(true);
    expect(types).toEqual(['daw-track-ready', 'daw-error', 'daw-error']);
  });
});

describe('<daw-editor>: a tempo change while the adapter throws (#1237)', () => {
  it('the tempo stands: one daw-error, no warning', async () => {
    const { editor, fake, a, trackId } = await setup();
    editor._arrangement.updateTrack(trackId, (t) => ({ ...t, timebase: 'ticks' }));
    editor._arrangement.moveClip(a, 0.5);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errors = adapterDownWithNewErrors(fake);
    const events = record(editor);
    const tempo = editor as unknown as { bpm: number; _engine: { getState(): { bpm: number } } };

    tempo.bpm = 60;

    expect(tempo.bpm).toBe(60);
    expect(tempo._engine.getState().bpm).toBe(60);
    expect(clipOf(editor, a).start).toBe(1);
    expect(errors).toHaveLength(1);
    expect(events).toEqual(details(errors));
    expect(warn).not.toHaveBeenCalled();
  });

  it('a tempo the engine refuses: the old one stays, with a warning and no daw-error', async () => {
    const { editor, fake } = await setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const events = record(editor);
    (fake.adapter.setMusicalTime as Mock).mockImplementation(() => {
      throw new Error('refused');
    });
    const tempo = editor as unknown as { bpm: number };

    tempo.bpm = 60;

    expect(tempo.bpm).toBe(120);
    expect(events).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('bpm 60 ignored'));
  });
});

describe('<daw-editor>: two editors on one arrangement, each reports its own adapter', () => {
  async function two() {
    const first = await setup();
    const second = await setup('<daw-track name="X"></daw-track>');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    (second.editor as unknown as { arrangement: Arrangement }).arrangement =
      first.editor._arrangement;
    await tick(3);
    return { first, second };
  }
  const edits: Array<[string, (editor: Editor, a: string) => void]> = [
    ['an edit of the first editor', (editor, a) => editor.updateClip(a, { gain: 0.5 })],
    [
      'a call of the page',
      (editor, a) => void attempt(() => editor._arrangement.moveClip(a, 0.25)),
    ],
  ];
  const attempt = (call: () => void) => {
    try {
      call();
    } catch {
      // the page's call rethrows
    }
  };

  it.each(edits)("%s, the second's adapter throws: only the second reports", async (_, edit) => {
    const { first, second } = await two();
    const errors = adapterDownWithNewErrors(second.fake);
    const [own, other] = [record(first.editor), record(second.editor)];

    edit(first.editor, first.a);
    await tick();

    expect(errors).toHaveLength(1);
    expect(own).toEqual([]);
    expect(other).toEqual(details(errors));
  });

  it.each(edits)('%s, both adapters throw: each reports its own', async (_, edit) => {
    const { first, second } = await two();
    const ownErrors = adapterDownWithNewErrors(first.fake, 'first');
    const otherErrors = adapterDownWithNewErrors(second.fake, 'second');
    const [own, other] = [record(first.editor), record(second.editor)];

    edit(first.editor, first.a);
    await tick();

    expect(own).toEqual(details(ownErrors));
    expect(other).toEqual(details(otherErrors));
    expect([ownErrors.length, otherErrors.length]).toEqual([1, 1]);
  });

  it("addClip() and addTrack() do not reject for the other editor's adapter", async () => {
    const { first, second } = await two();
    adapterDownWithNewErrors(second.fake);
    const own = record(first.editor);
    const { addTrack } = first.editor as unknown as {
      addTrack(config: Record<string, unknown>): Promise<string>;
    };

    await expect(
      first.editor.addClip(first.trackId, { src: '/a.wav', start: 4, duration: 1 })
    ).resolves.toEqual(expect.any(String));
    await expect(addTrack.call(first.editor, { name: 'Z' })).resolves.toEqual(expect.any(String));

    expect(own).toEqual([]);
  });

  it("a track taken out of an arrangement only the other editor plays: that adapter's throw stays there", async () => {
    const first = await setup();
    const second = await setup();
    const errors = adapterDownWithNewErrors(second.fake);
    const [own, other] = [record(first.editor), record(second.editor)];
    const { _discardTrack } = first.editor as unknown as {
      _discardTrack(trackId: string, from: Arrangement): void;
    };

    expect(() =>
      _discardTrack.call(first.editor, second.trackId, second.editor._arrangement)
    ).not.toThrow();
    await tick();

    expect(second.editor._arrangement.getTracks()).toHaveLength(0);
    expect(own).toEqual([]);
    expect(other).toEqual(details(errors));
  });
});
