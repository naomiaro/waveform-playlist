// @vitest-environment jsdom
//
// #1225, #1237: a playout adapter that throws on a change the arrangement made
// is reported through `onAdapterError`, once for each change, as `<daw-editor>`
// sends `daw-error` (`operation: 'adapter'`). The change stands, and the
// library's own drags, controls, shortcuts and hooks return normally.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';

const captured = vi.hoisted(() => ({ dnd: {} as Record<string, unknown> }));

// The real DragDropProvider, with the handlers ClipInteractionProvider gives it captured.
vi.mock('@dnd-kit/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dnd-kit/react')>();
  const { createElement } = await import('react');
  return {
    ...actual,
    DragDropProvider: (props: React.ComponentProps<typeof actual.DragDropProvider>) => {
      captured.dnd = props as unknown as Record<string, unknown>;
      return createElement(actual.DragDropProvider, props);
    },
  };
});
vi.mock('../hooks/useDragSensors', () => ({ useDragSensors: () => [] }));

import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import React, { use } from 'react';
import type { Arrangement } from '@waveform-playlist/engine';
import type { AudioClip, LoadingClip } from '@waveform-playlist/core';
import { isLoadingClip } from '@waveform-playlist/core';
import {
  BLOCKED,
  TrimPreviewContext,
  useArrangement,
  useEditorControls,
  useTimeline,
} from '../contexts/providerContexts';
import { WebAudioProvider } from '../WebAudioProvider';
import { ClipInteractionProvider } from '../components/ClipInteractionProvider';
import { KeyboardShortcuts } from '../components/KeyboardShortcuts';
import { useClipSplitting } from '../hooks/useClipSplitting';
import { useRecordingSession } from '../hooks/useRecordingSession';
import {
  adapterFactory,
  renderWithArrangement,
  testArrangement,
  type RecordingAdapter,
} from './helpers/arrangementProvider';
import { clip, fakeBuffer, fakeLoads, track } from './helpers/engineHarness';

interface Seen {
  arrangement: Arrangement;
  editor: ReturnType<typeof useEditorControls>;
  splitting: ReturnType<typeof useClipSplitting>;
  preview: React.ContextType<typeof TrimPreviewContext>;
  ready: boolean;
}
const seen = {} as Seen;

const Probe: React.FC = () => {
  Object.assign(seen, {
    arrangement: useArrangement(),
    editor: useEditorControls(),
    splitting: useClipSplitting(),
    preview: use(TrimPreviewContext),
    ready: useTimeline().isReady,
  });
  return null;
};

/** The trim preview drawn, or null. */
const trimPreview = () => {
  const { preview } = seen;
  if (preview === null || preview === BLOCKED) throw new Error('no trim preview context');
  return preview.source.getSnapshot();
};

/** Every track and mixer call of the adapter throws `down` from now on. */
function adapterDown(adapter: RecordingAdapter, down: unknown = new Error('adapter down')) {
  const fail = () => {
    throw down;
  };
  Object.assign(adapter, {
    setTracks: fail,
    addTrack: fail,
    removeTrack: fail,
    updateTrack: fail,
    setTrackVolume: fail,
    setTrackMute: fail,
    setTrackSolo: fail,
    setTrackPan: fail,
  });
  return down;
}

async function mount(options: { loading?: boolean } = {}) {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const onAdapterError = vi.fn<(error: Error) => void>();
  const onError = vi.fn();
  const loads = fakeLoads();
  const view = renderWithArrangement(
    [track('A', [clip('a1', 0, 1)]), track('B', [clip('b1', 2, 1)])],
    {
      onAdapterError,
      onError,
      loadSource: loads.loadSource,
      children: (
        <ClipInteractionProvider>
          <KeyboardShortcuts undo clipSplitting />
          <Probe />
        </ClipInteractionProvider>
      ),
    }
  );
  await waitFor(() => expect(seen.ready).toBe(true));
  if (options.loading) {
    const late: LoadingClip = { id: 'late', src: '/late.wav', start: 5 };
    act(() => seen.arrangement.addClip('A', late));
    await act(async () => {});
  }
  logged.mockClear();
  return { view, onAdapterError, onError, loads, logged };
}

const a1 = () => seen.arrangement.getTracks()[0].clips.find((c) => c.id === 'a1') as AudioClip;

const dispatch = (name: string, event: unknown) =>
  act(() => (captured.dnd[name] as (event: never) => void)(event as never));

function dropMove(pixels: number) {
  const source = { data: { clipId: 'a1', trackIndex: 0, clipIndex: 0 } };
  dispatch('onDragStart', { operation: { source } });
  dispatch('onDragEnd', { operation: { source, transform: { x: pixels, y: 0 } } });
}

function dropTrim(pixels: number) {
  const source = { data: { clipId: 'a1', trackIndex: 0, clipIndex: 0, boundary: 'right' } };
  const position = { initial: { x: 100, y: 0 }, current: { x: 100, y: 0 } };
  dispatch('onDragStart', { operation: { source, position } });
  dispatch('onDragMove', { to: { x: 100 + pixels, y: 0 }, operation: { source, position } });
  expect(trimPreview()).not.toBeNull();
  dispatch('onDragEnd', { operation: { source, position, transform: { x: pixels, y: 0 } } });
}

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
});

describe('onAdapterError: an edit of the library the adapter throws on', () => {
  const cases: Array<[string, () => void, () => void]> = [
    ['a dropped move', () => dropMove(5), () => expect(a1().start).toBeGreaterThan(0)],
    ['a dropped trim', () => dropTrim(-5), () => expect(a1().duration).toBeLessThan(1)],
    [
      'splitClipAt()',
      () => act(() => expect(seen.splitting.splitClipAt('a1', 0.5)).toBe(true)),
      () => expect(seen.arrangement.getTracks()[0].clips).toHaveLength(2),
    ],
    [
      'setTrackVolume()',
      () => act(() => seen.editor.setTrackVolume('A', 0.5)),
      () => expect(seen.arrangement.getMixer().get('A')?.volume).toBe(0.5),
    ],
    [
      'setTrackMute()',
      () => act(() => seen.editor.setTrackMute('A', true)),
      () => expect(seen.arrangement.getMixer().get('A')?.muted).toBe(true),
    ],
    [
      'setTrackSolo()',
      () => act(() => seen.editor.setTrackSolo('A', true)),
      () => expect(seen.arrangement.getMixer().get('A')?.soloed).toBe(true),
    ],
    [
      'setTrackPan()',
      () => act(() => seen.editor.setTrackPan('A', -0.5)),
      () => expect(seen.arrangement.getMixer().get('A')?.pan).toBe(-0.5),
    ],
    [
      'setTrackPanLaw()',
      () => act(() => seen.editor.setTrackPanLaw('A', 'stereo')),
      () => expect(seen.arrangement.getMixer().get('A')?.panLaw).toBe('stereo'),
    ],
    [
      "a take's mute",
      () => act(() => seen.editor.setRecordingActive(true, 'A')),
      () => expect([...seen.arrangement.recordingTrackIds]).toEqual(['A']),
    ],
  ];
  it.each(cases)('%s: it stands, one report, nothing thrown', async (_name, edit, check) => {
    const { view, onAdapterError, onError, logged } = await mount();
    const down = adapterDown(view.factory.latest());

    edit();

    check();
    expect(onAdapterError.mock.calls).toEqual([[down]]);
    expect(onError).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0][1]).toBe(down);
    expect(trimPreview()).toBeNull();
  });

  it("the end of a take's mute", async () => {
    const { view, onAdapterError } = await mount();
    act(() => seen.editor.setRecordingActive(true, 'A'));
    const down = adapterDown(view.factory.latest());
    act(() => seen.editor.setRecordingActive(false));
    expect(seen.arrangement.recordingTrackIds.size).toBe(0);
    expect(onAdapterError.mock.calls).toEqual([[down]]);
  });

  it('undo() and redo(), and their keys', async () => {
    const { view, onAdapterError } = await mount();
    act(() => seen.arrangement.moveClip('a1', 0.5));
    const down = adapterDown(view.factory.latest());

    act(() => seen.editor.undo());
    expect(a1().start).toBe(0);
    act(() => seen.editor.redo());
    expect(a1().start).toBe(0.5);
    expect(onAdapterError.mock.calls).toEqual([[down], [down]]);

    act(() => void fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true }));
    expect(a1().start).toBe(0);
    expect(onAdapterError).toHaveBeenCalledTimes(3);
  });

  it('a reorder after an earlier failure does not reach the adapter', async () => {
    const { view, onAdapterError } = await mount();
    adapterDown(view.factory.latest());
    act(() => seen.editor.reorderTrack('A', 1));
    expect(seen.arrangement.getTracks()[1].id).toBe('A');
    expect(onAdapterError).not.toHaveBeenCalled();
  });
});

describe('onAdapterError: the app calls the arrangement itself', () => {
  it.each<[string, () => void]>([
    ['moveClip', () => seen.arrangement.moveClip('a1', 0.5)],
    ['addTrack', () => seen.arrangement.addTrack(track('C', [clip('c1', 0, 1)]))],
    ['addClip', () => void seen.arrangement.addClip('A', clip('a2', 4, 1))],
    ['updateTrack', () => seen.arrangement.updateTrack('A', (t) => ({ ...t, clips: [] }))],
    ['removeTrack', () => seen.arrangement.removeTrack('B')],
  ])('%s(): one report, and the call throws the same error', async (_name, call) => {
    const { view, onAdapterError } = await mount();
    const down = adapterDown(view.factory.latest());
    let thrown: unknown;
    act(() => {
      try {
        call();
      } catch (error) {
        thrown = error;
      }
    });
    expect(thrown).toBe(down);
    expect(onAdapterError.mock.calls).toEqual([[down]]);
  });

  it('a refusal is thrown and not reported', async () => {
    const { view, onAdapterError } = await mount();
    adapterDown(view.factory.latest());
    expect(() => seen.arrangement.addTrack(track('A', []))).toThrow();
    expect(onAdapterError).not.toHaveBeenCalled();
  });
});

describe('a refusal of a library edit', () => {
  it('splitClipAt() returns false, changes nothing and reports nothing', async () => {
    const { onAdapterError } = await mount();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(seen.arrangement, 'splitClip').mockImplementation(() => {
      throw new Error('refused');
    });
    expect(seen.splitting.splitClipAt('a1', 0.5)).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(onAdapterError).not.toHaveBeenCalled();
  });

  it('a mixer setter still throws it', async () => {
    const { onAdapterError } = await mount();
    expect(() => seen.editor.setTrackVolume('A', NaN)).toThrow();
    expect(onAdapterError).not.toHaveBeenCalled();
  });
});

describe('onAdapterError: audio that arrives later (#1237)', () => {
  it('one report; the clip is loaded', async () => {
    const { view, onAdapterError, loads, logged } = await mount({ loading: true });
    const down = adapterDown(view.factory.latest());

    await act(async () => loads.of('/late.wav')[0].resolve(fakeBuffer(1)));

    const late = seen.arrangement.getTracks()[0].clips.find((c) => c.id === 'late')!;
    expect(isLoadingClip(late)).toBe(false);
    expect(onAdapterError.mock.calls).toEqual([[down]]);
    expect(logged).toHaveBeenCalledTimes(1);
  });
});

describe("onAdapterError: the take's mute of useRecordingSession()", () => {
  it('an adapter that throws on it: the tree stays, one report', async () => {
    let record!: (on: boolean) => void;
    const Session: React.FC = () => {
      const [isRecording, setIsRecording] = React.useState(false);
      record = setIsRecording;
      useRecordingSession({ isRecording, trackId: 'A' });
      return <p>still here</p>;
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onAdapterError = vi.fn();
    const view = renderWithArrangement([track('A', [clip('a1', 0, 1)])], {
      onAdapterError,
      children: (
        <>
          <Session />
          <Probe />
        </>
      ),
    });
    await waitFor(() => expect(seen.ready).toBe(true));
    const down = adapterDown(view.factory.latest());

    act(() => record(true));

    expect(document.body.textContent).toContain('still here');
    expect([...seen.arrangement.recordingTrackIds]).toEqual(['A']);
    expect(onAdapterError.mock.calls).toEqual([[down]]);
  });
});

describe('onAdapterError: the callback', () => {
  it('one that throws is logged, and the edit goes on', async () => {
    const { view, onAdapterError, logged } = await mount();
    adapterDown(view.factory.latest());
    const own = new Error('app bug');
    onAdapterError.mockImplementation(() => {
      throw own;
    });
    expect(() => dropMove(5)).not.toThrow();
    expect(a1().start).toBeGreaterThan(0);
    expect(logged.mock.calls.some((call) => call.includes(own))).toBe(true);
  });

  it('gets an Error for a thrown value that is none', async () => {
    const { view, onAdapterError } = await mount();
    adapterDown(view.factory.latest(), 'just text');
    act(() => seen.editor.setTrackVolume('A', 0.5));
    expect(onAdapterError.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(onAdapterError.mock.calls[0][0].message).toContain('just text');
  });

  it('a new identity builds no engine, and the latest one is called', async () => {
    const { view, onAdapterError } = await mount();
    const next = vi.fn();
    await act(async () => view.update({ onAdapterError: next }));
    expect(view.adapters).toHaveLength(1);
    const down = adapterDown(view.factory.latest());
    act(() => seen.editor.setTrackVolume('A', 0.5));
    expect(onAdapterError).not.toHaveBeenCalled();
    expect(next.mock.calls).toEqual([[down]]);
  });
});

describe('onAdapterError: two providers on one arrangement', () => {
  // Like two `<daw-editor>`s: the error of an adapter is its own editor's.
  async function mountTwo() {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const arrangement = testArrangement([track('A', [clip('a1', 0, 1)])]);
    const sides = [0, 1].map(() => {
      const side = { edit: null, ready: false } as unknown as {
        edit: ReturnType<typeof useEditorControls>;
        ready: boolean;
      };
      const Side: React.FC = () => {
        Object.assign(side, { edit: useEditorControls(), ready: useTimeline().isReady });
        return null;
      };
      return { side, Side, factory: adapterFactory(), reported: vi.fn() };
    });
    render(
      <>
        {sides.map(({ Side, factory, reported }, at) => (
          <WebAudioProvider
            key={at}
            arrangement={arrangement}
            createAdapter={factory.createAdapter}
            sampleRate={48000}
            onAdapterError={reported}
          >
            <Side />
          </WebAudioProvider>
        ))}
      </>
    );
    await waitFor(() => expect(sides.every(({ side }) => side.ready)).toBe(true));
    return { arrangement, sides };
  }

  it("an edit of the first, the second's adapter throws: only the second is told", async () => {
    const { arrangement, sides } = await mountTwo();
    const [first, second] = sides;
    const down = adapterDown(second.factory.latest());

    act(() => first.side.edit.setTrackVolume('A', 0.5));

    expect(arrangement.getMixer().get('A')?.volume).toBe(0.5);
    expect(first.reported).not.toHaveBeenCalled();
    expect(second.reported.mock.calls).toEqual([[down]]);
  });

  it('both adapters throw: each is told its own', async () => {
    const { sides } = await mountTwo();
    const errors = sides.map(({ factory }, at) =>
      adapterDown(factory.latest(), new Error('down ' + String(at)))
    );

    act(() => sides[0].side.edit.setTrackVolume('A', 0.5));

    expect(sides.map(({ reported }) => reported.mock.calls)).toEqual([
      [[errors[0]]],
      [[errors[1]]],
    ]);
  });
});
