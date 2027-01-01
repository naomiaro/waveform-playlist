// @vitest-environment jsdom
//
// A track-reorder drop is ONE commit (#812): the new order and the cleared
// preview together, drawn before dnd-kit puts the slot down. The order is the
// arrangement's and reaches React through `useSyncExternalStore`; the preview is
// state. With real dnd-kit drags, whose end can come from any task: a sensor's
// event, a timer, a transition of the app's.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, cleanup, waitFor } from '@testing-library/react';
import React, { startTransition, useLayoutEffect } from 'react';
import { DragDropProvider, useDragDropManager } from '@dnd-kit/react';
import { useTimeline, useTrackReorderPreview } from '../contexts/providerContexts';
import { ClipInteractionProvider } from '../components/ClipInteractionProvider';
import { TrackReorderGrip } from '../components/TrackControlPieces';
import { WaveformTrackControls } from '../components/TrackControlsColumn';
import { WaveformRoot } from '../components/WaveformRoot';
import { WaveformTracks } from '../components/TrackRows';
import { renderWithArrangement } from './helpers/arrangementProvider';
import { clip, track } from './helpers/engineHarness';
import { reorderSources } from './helpers/reorderSources';

/** Every committed (order, preview), in order. */
const commits: string[] = [];
let manager: NonNullable<ReturnType<typeof useDragDropManager>>;
let ready = false;

const Probe: React.FC = () => {
  manager = useDragDropManager()!;
  const { tracks, isReady } = useTimeline();
  const { trackDragPreview } = useTrackReorderPreview();
  ready = isReady;
  const preview = trackDragPreview
    ? `${trackDragPreview.trackId}>${trackDragPreview.toIndex}`
    : 'null';
  const state = `${tracks.map((t) => t.id).join('')} preview=${preview}`;
  useLayoutEffect(() => {
    commits.push(state);
  });
  return null;
};

const Plain: React.FC<React.PropsWithChildren> = ({ children }) => (
  <DragDropProvider>{children}</DragDropProvider>
);

/** Track A held past the middle of B: it would drop at index 1. */
async function dragAOverB(Provider: React.FC<React.PropsWithChildren>) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  renderWithArrangement([track('A', [clip('a1', 0, 1)]), track('B', [clip('b1', 0, 1)])], {
    children: (
      <Provider>
        <Probe />
        <WaveformRoot>
          <WaveformTrackControls>
            <TrackReorderGrip />
          </WaveformTrackControls>
          <WaveformTracks />
        </WaveformRoot>
      </Provider>
    ),
  });
  await waitFor(() => expect(ready).toBe(true));
  const source = () => reorderSources(manager, 'A')[0];
  await waitFor(() => expect(source()?.element).toBeTruthy());
  await act(async () => {
    manager.actions.start({ source: source(), coordinates: { x: 10, y: 5 } });
  });
  await waitFor(() => expect(manager.dragOperation.status.dragging).toBe(true));
  await act(async () => manager.actions.move({ to: { x: 10, y: 5000 } }));
  await waitFor(() => expect(commits[commits.length - 1]).toBe('AB preview=A>1'));
  commits.length = 0;
}

/** Runs it in a task of its own, with React as it is on a page (no `act()`). */
async function inTask(run: () => void) {
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    await new Promise<void>((done, fail) =>
      setTimeout(() => {
        try {
          run();
          done();
        } catch (error) {
          fail(error as Error);
        }
      }, 0)
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
  } finally {
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
}

beforeEach(() => {
  ready = false;
  commits.length = 0;
  // What dnd-kit's drag asks for and jsdom lacks.
  window.matchMedia ??= (() => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  document.getAnimations ??= () => [];
  document.elementFromPoint ??= () => null;
  Element.prototype.getAnimations ??= () => [];
  globalThis.IntersectionObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof IntersectionObserver;
});
afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
});

describe.each([
  ['ClipInteractionProvider', ClipInteractionProvider as React.FC<React.PropsWithChildren>],
  ["an app's DragDropProvider", Plain],
])('a track-reorder drop under %s is one commit (#812)', (_name, Provider) => {
  it('under act()', async () => {
    await dragAOverB(Provider);
    act(() => manager.actions.stop());
    expect(commits).toEqual(['BA preview=null']);
  });

  it.each([
    ['of its own', (stop: () => void) => stop()],
    ['in a transition', (stop: () => void) => startTransition(stop)],
  ])('from a task %s: drawn before the slot is put down', async (_how, call) => {
    await dragAOverB(Provider);
    let atOnce: string[] = [];
    await inTask(() => {
      call(() => manager.actions.stop());
      atOnce = [...commits];
      expect(manager.dragOperation.status.idle).toBe(false);
    });
    expect(atOnce).toEqual(['BA preview=null']);
    expect(commits).toEqual(['BA preview=null']);
  });

  it('back at its own place at the release: no reorder (#615)', async () => {
    await dragAOverB(Provider);
    await act(async () => {
      manager.actions.move({ to: { x: 10, y: 1 } });
      await Promise.resolve();
      manager.actions.stop();
    });
    expect(commits[commits.length - 1]).toBe('AB preview=null');
    expect(commits.some((state) => state.startsWith('BA'))).toBe(false);
  });

  it('a cancelled drop clears the preview and leaves the order', async () => {
    await dragAOverB(Provider);
    let atOnce: string[] = [];
    await inTask(() => {
      manager.actions.stop({ canceled: true });
      atOnce = [...commits];
    });
    expect(atOnce).toEqual(['AB preview=null']);
    expect(commits).toEqual(['AB preview=null']);
  });
});
