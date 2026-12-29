// @vitest-environment jsdom
//
// #694: handlers and listener registrations that got a new identity far more
// often than their behaviour changed.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, render, cleanup, act } from '@testing-library/react';
import { createValueSource } from '@waveform-playlist/core';
import type { ClipTrack, AudioClip } from '@waveform-playlist/core';

const SAMPLE_RATE = 48000;

// The hooks read sampleRate (and the provider reads more) from the playlist
// contexts. The tests supply those values directly.
let contextValue: Record<string, unknown> = { sampleRate: SAMPLE_RATE, samplesPerPixel: 1000 };
const editorControls = {
  setSelectedTrackId: vi.fn(),
  reorderTrack: vi.fn(),
  setTrackDragPreview: vi.fn(),
};
vi.mock('../contexts/providerContexts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../contexts/providerContexts')>()),
  useAudioSettings: () => contextValue,
  useTimelineAxis: () =>
    evenTime(contextValue.samplesPerPixel as number, contextValue.sampleRate as number),
  useTimeline: () => contextValue,
  useEditorControls: () => editorControls,
  // The arrangement the handlers edit (#812): a fake that hands out `tracks`.
  useArrangement: () => arrangement,
}));

// Capture what ClipInteractionProvider hands to dnd-kit.
let dndProps: Record<string, unknown> = {};
vi.mock('@dnd-kit/react', () => ({
  DragDropProvider: (props: Record<string, unknown> & { children: React.ReactNode }) => {
    dndProps = props;
    return <>{props.children}</>;
  },
  // DragWatch (#848) reads these below the provider.
  useDragDropManager: () => null,
  useDragDropMonitor: () => {},
}));
vi.mock('../hooks/useDragSensors', () => ({ useDragSensors: () => [] }));

import { useClipDragHandlers } from '../hooks/useClipDragHandlers';
import { TrimPreviewContext } from '../contexts/providerContexts';
import type { TrimPreview } from '../providerInternals/useTrimPreview';
import type { KeyboardShortcut } from '@waveform-playlist/core';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { ClipInteractionProvider } from '../components/ClipInteractionProvider';
import { ClipCollisionModifier } from '../modifiers/ClipCollisionModifier';
import { MUSICAL_TIME } from './helpers/tempo';
import { evenTime } from './helpers/evenTime';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// Every clip has a second of unused audio before and after it, so a trim can
// grow it in either direction and only its neighbours stop it.
function clip(id: string, startSample: number, durationSamples: number): AudioClip {
  return {
    id,
    start: startSample / SAMPLE_RATE,
    duration: durationSamples / SAMPLE_RATE,
    offset: 1,
    sourceDuration: (durationSamples + 2 * SAMPLE_RATE) / SAMPLE_RATE,
  } as AudioClip;
}

// One track, clips stored out of timeline order: b (1 s..2 s), a (0..0.5 s), c (3 s..4 s)
function makeTracks(): ClipTrack[] {
  return [
    {
      kind: 'audio',
      muted: false,
      soloed: false,
      volume: 1,
      pan: 0,
      id: 'track-1',
      name: 'Track 1',
      clips: [
        clip('b', SAMPLE_RATE, SAMPLE_RATE),
        clip('a', 0, SAMPLE_RATE / 2),
        clip('c', 3 * SAMPLE_RATE, SAMPLE_RATE),
      ],
    } satisfies ClipTrack,
  ];
}

function fakeArrangement(initial: ClipTrack[] = makeTracks()) {
  const fake = {
    tracks: initial,
    getTracks: () => fake.tracks,
    musicalTime: MUSICAL_TIME,
    // An open trim follows changes of the tracks (#859); none are announced here.
    subscribe: () => () => {},
    // Allows every delta: the track's own constraints decide.
    constrainTrimDelta: vi.fn((_c: string, _b: string, delta: number) => delta),
    trimClip: vi.fn(),
    moveClip: vi.fn(),
  };
  return fake;
}
let arrangement = fakeArrangement();

/** A dnd-kit event for the left boundary of clip `b`, dragged by `dx` pixels. */
function trimEvent(
  dx: number,
  extra: Record<string, unknown> = {},
  boundary: 'left' | 'right' = 'left'
) {
  return {
    canceled: false,
    to: { x: 100 + dx, y: 0 },
    operation: {
      source: { data: { clipId: 'b', trackIndex: 0, clipIndex: 0, boundary } },
      position: { initial: { x: 100, y: 0 }, current: { x: 100, y: 0 } },
      transform: { x: dx, y: 0 },
    },
    ...extra,
  } as never;
}

describe('useClipDragHandlers', () => {
  // A trim's moves go to the provider's trim preview (#812); the hook reads
  // it from its context.
  function setup(initialTracks = makeTracks()) {
    const engine = fakeArrangement(initialTracks);
    arrangement = engine;
    const preview = createValueSource<TrimPreview | null>(null);
    const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
      <TrimPreviewContext value={preview}>{children}</TrimPreviewContext>
    );
    const hook = renderHook(() => useClipDragHandlers(), { wrapper });
    return {
      hook,
      engine,
      preview: () => preview.source.getSnapshot(),
      setTracks: (next: ClipTrack[]) => {
        engine.tracks = next;
        hook.rerender();
      },
      tracks: () => engine.tracks,
    };
  }

  it('keeps the same handlers through a trim and a change of tracks', () => {
    const { hook, setTracks, preview } = setup();
    const first = hook.result.current;

    act(() => first.onDragStart(trimEvent(0)));
    act(() => first.onDragMove(trimEvent(10)));
    setTracks(makeTracks());
    act(() => hook.result.current.onDragMove(trimEvent(20)));
    hook.rerender();

    expect(preview()?.start).toBe((SAMPLE_RATE + 20_000) / SAMPLE_RATE);
    expect(hook.result.current.onDragStart).toBe(first.onDragStart);
    expect(hook.result.current.onDragMove).toBe(first.onDragMove);
    expect(hook.result.current.onDragEnd).toBe(first.onDragEnd);
  });

  it('computes each move from the clip at drag start, and changes no track', () => {
    const { hook, preview, tracks } = setup();
    const before = tracks();
    const handlers = hook.result.current;

    act(() => handlers.onDragStart(trimEvent(0)));
    act(() => handlers.onDragMove(trimEvent(10)));
    hook.rerender();
    // Called through the handler captured before the re-render.
    act(() => handlers.onDragMove(trimEvent(20)));

    expect(preview()).toEqual({
      trackId: 'track-1',
      clipId: 'b',
      start: (SAMPLE_RATE + 20_000) / SAMPLE_RATE,
      offset: (SAMPLE_RATE + 20_000) / SAMPLE_RATE,
      duration: (SAMPLE_RATE - 20_000) / SAMPLE_RATE,
    });
    expect(tracks()).toBe(before);
    expect(tracks()[0].clips[0].start).toBe(1);
  });

  it('follows a neighbour that is replaced during the drag (undo mid-trim)', () => {
    const { hook, preview, setTracks, tracks } = setup();
    const handlers = hook.result.current;

    act(() => handlers.onDragStart(trimEvent(0, {}, 'right')));
    act(() => handlers.onDragMove(trimEvent(10, {}, 'right')));

    // Something else moves clip `c` 0.5 s earlier while the trim is in progress.
    setTracks(
      tracks().map((track) => ({
        ...track,
        clips: track.clips.map((c) => (c.id === 'c' ? { ...c, start: 2.5 } : c)),
      }))
    );
    act(() => handlers.onDragMove(trimEvent(5000, {}, 'right')));

    const b = preview() as TrimPreview;
    expect(b.start + b.duration).toBe(2.5);
  });

  // With a real arrangement `constrainTrimDelta` sorts the track on each move; this
  // is about the handler's own neighbour order (`trimOrderRef`), which
  // `calculateBoundaryTrim` reads on every move.
  it("the handler's own neighbour order is sorted once per drag, not on every move", () => {
    const { hook } = setup();
    const handlers = hook.result.current;
    const sort = vi.spyOn(Array.prototype, 'sort');

    act(() => handlers.onDragStart(trimEvent(0)));
    for (let dx = 1; dx <= 20; dx++) {
      act(() => handlers.onDragMove(trimEvent(dx)));
      hook.rerender();
    }

    expect(sort.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it('commits the last delta on drop, and a cancel commits nothing', () => {
    const { hook, engine, preview } = setup();
    const handlers = hook.result.current;

    act(() => handlers.onDragStart(trimEvent(0)));
    act(() => handlers.onDragMove(trimEvent(10)));
    act(() => handlers.onDragEnd(trimEvent(10)));
    expect(engine.trimClip).toHaveBeenCalledTimes(1);
    expect(engine.trimClip).toHaveBeenCalledWith('b', 'left', 10_000 / SAMPLE_RATE);
    expect(preview()).toBeNull();

    act(() => handlers.onDragStart(trimEvent(0)));
    act(() => handlers.onDragMove(trimEvent(30)));
    expect(preview()?.start).toBe((SAMPLE_RATE + 30_000) / SAMPLE_RATE);
    act(() => handlers.onDragEnd(trimEvent(30, { canceled: true })));
    expect(preview()).toBeNull();
    expect(engine.trimClip).toHaveBeenCalledTimes(1);
  });
});

describe('ClipInteractionProvider', () => {
  it('hands dnd-kit the same handlers and modifiers when only tracks change', () => {
    const base = {
      samplesPerPixel: 1000,
      sampleRate: SAMPLE_RATE,
    };
    contextValue = { ...base, tracks: makeTracks() };
    // A new element each time: the mocked context hook is not reactive, and
    // React skips a re-render of the identical element.
    const ui = () => (
      <ClipInteractionProvider>
        <div />
      </ClipInteractionProvider>
    );
    const { rerender } = render(ui());
    const first = { ...dndProps };

    const nextTracks = makeTracks();
    contextValue = { ...base, tracks: nextTracks };
    arrangement.tracks = nextTracks;
    rerender(ui());

    expect(dndProps.modifiers).toBe(first.modifiers);
    expect(dndProps.onDragStart).toBe(first.onDragStart);
    expect(dndProps.onDragMove).toBe(first.onDragMove);
    expect(dndProps.onDragEnd).toBe(first.onDragEnd);

    // The collision modifier still sees the current tracks: the arrangement's,
    // loading clips included (#859).
    const descriptor = (dndProps.modifiers as Array<{ options?: { arrangement: unknown } }>).find(
      (entry) => (entry as { plugin?: unknown }).plugin === ClipCollisionModifier
    );
    expect(descriptor?.options?.arrangement).toBe(arrangement);
    expect(arrangement.getTracks()).toBe(nextTracks);
  });
});

describe('ClipInteractionProvider: the track-reorder preview', () => {
  it("publishes the sortable's index on each drag-over and clears it at the end", () => {
    // Until #796 the provider also ignored drag-overs outside a drag: one came
    // after the dragend of a canceled drag. It came from the slot remount
    // that dragend ran, which is gone.
    const previews: unknown[] = [];
    const setTrackDragPreview = vi.fn((update: unknown) => {
      previews.push(typeof update === 'function' ? (update as (p: null) => unknown)(null) : update);
    });
    contextValue = {
      samplesPerPixel: 1000,
      sampleRate: SAMPLE_RATE,
      tracks: makeTracks(),
    };
    editorControls.setTrackDragPreview.mockImplementation(setTrackDragPreview);
    render(
      <ClipInteractionProvider>
        <div />
      </ClipInteractionProvider>
    );
    const event = (index: number, canceled = false) => ({
      canceled,
      operation: {
        source: {
          data: { kind: 'track-reorder', trackId: 't1' },
          sortable: { index, initialIndex: 0 },
        },
      },
    });
    const over = dndProps.onDragOver as (e: unknown) => void;
    const start = dndProps.onDragStart as (e: unknown) => void;
    const end = dndProps.onDragEnd as (e: unknown) => void;

    start(event(0));
    over(event(1));
    expect(previews).toEqual([{ trackId: 't1', toIndex: 1 }]);

    end(event(1, true));
    expect(previews).toEqual([{ trackId: 't1', toIndex: 1 }, null]);
  });
});

describe('useKeyboardShortcuts', () => {
  const keydownRegistrations = (spy: { mock: { calls: unknown[][] } }) =>
    spy.mock.calls.filter(([type]) => type === 'keydown').length;

  it('subscribes once, however often the shortcuts array is rebuilt', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const first = vi.fn();
    const latest = vi.fn();
    const shortcut = (action: () => void): KeyboardShortcut[] => [{ key: 'k', action }];

    const { rerender } = renderHook(
      ({ action }: { action: () => void }) => useKeyboardShortcuts({ shortcuts: shortcut(action) }),
      { initialProps: { action: first } }
    );
    rerender({ action: first });
    rerender({ action: latest });

    expect(keydownRegistrations(add)).toBe(1);
    expect(keydownRegistrations(remove)).toBe(0);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
  });

  it('acts only while enabled', () => {
    const action = vi.fn();
    const shortcuts: KeyboardShortcut[] = [{ key: 'k', action }];
    const press = () =>
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));

    const { rerender, unmount } = renderHook(
      ({ enabled }: { enabled: boolean }) => useKeyboardShortcuts({ shortcuts, enabled }),
      { initialProps: { enabled: false } }
    );
    press();
    expect(action).not.toHaveBeenCalled();

    rerender({ enabled: true });
    press();
    expect(action).toHaveBeenCalledTimes(1);

    rerender({ enabled: false });
    press();
    unmount();
    press();
    expect(action).toHaveBeenCalledTimes(1);
  });
});
