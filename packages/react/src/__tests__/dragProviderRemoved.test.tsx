// @vitest-environment jsdom
//
// A page that takes `ClipInteractionProvider` out during a drag cancels it, and
// React has nothing to say about it (#615): dnd-kit destroys its manager inside
// React's commit, and would send `dragend` there. With real dnd-kit drags.
import './jsdom-polyfills'; // must be first
import React, { Activity, StrictMode, use } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { useDragDropManager } from '@dnd-kit/react';
import { ClipInteractionProvider } from '../components/ClipInteractionProvider';
import { TrackReorderGrip } from '../components/TrackControlPieces';
import { WaveformTrackControls } from '../components/TrackControlsColumn';
import { WaveformRoot } from '../components/WaveformRoot';
import { WaveformClipHeaders, WaveformTracks } from '../components/TrackRows';
import {
  TrimPreviewContext,
  useEditorControls,
  useTimeline,
  useTrackReorderPreview,
} from '../contexts/providerContexts';
import type { TrimPreviewHandle } from '../providerInternals/useTrimPreview';
import { testArrangement, TestProvider } from './helpers/arrangementProvider';
import { clip, makeFakeAdapter, track } from './helpers/engineHarness';

const IDS = ['a', 'b', 'c'];
type Manager = NonNullable<ReturnType<typeof useDragDropManager>>;
let manager: Manager;
let isReady = false;
let preview: unknown;
let trimPreview: () => unknown;
let undo: () => void;

const InProvider: React.FC = () => {
  manager = useDragDropManager()!;
  return null;
};
const Probe: React.FC = () => {
  isReady = useTimeline().isReady;
  preview = useTrackReorderPreview().trackDragPreview;
  trimPreview = (use(TrimPreviewContext) as TrimPreviewHandle).source.getSnapshot;
  undo = useEditorControls().undo;
  return null;
};

type Data = { kind?: string; trackId?: string; clipId?: string; boundary?: string };
const DRAGS: [string, (data: Data) => boolean][] = [
  ['a track', ({ kind, trackId }) => kind === 'track-reorder' && trackId === 'a'],
  ['a clip', ({ clipId, boundary }) => clipId === 'clip-a' && !boundary],
  ["a clip's edge", ({ clipId, boundary }) => clipId === 'clip-a' && boundary === 'right'],
];

/** What the page shows: its provider, another one in its place, or none. */
type Shows = 'one' | 'another' | 'hidden' | 'none';
let show: (shows: Shows) => void;

const Page: React.FC = () => {
  const [shows, setShows] = React.useState<Shows>('one');
  show = setShows;
  if (shows === 'none') return null;
  return (
    <Activity
      key={shows === 'another' ? 'another' : 'one'}
      mode={shows === 'hidden' ? 'hidden' : 'visible'}
    >
      <ClipInteractionProvider>
        <InProvider />
        <WaveformRoot>
          <WaveformTrackControls>
            <TrackReorderGrip />
          </WaveformTrackControls>
          <WaveformTracks>
            <WaveformClipHeaders />
          </WaveformTracks>
        </WaveformRoot>
      </ClipInteractionProvider>
    </Activity>
  );
};

/** What React does by itself on a page: `act()` runs the effects of a commit in it. */
async function outsideAct(run: () => void) {
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    run();
    await new Promise((resolve) => setTimeout(resolve, 60));
  } finally {
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
}
const insideAct = (run: () => void) => act(async () => run());

let error: MockInstance<typeof console.error>;
beforeEach(() => {
  isReady = false;
  preview = undefined;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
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
  await act(async () => cleanup());
  vi.restoreAllMocks();
});

describe.each([
  ['', React.Fragment],
  [' in StrictMode', StrictMode],
])('ClipInteractionProvider leaves during a drag%s (#615)', (_name, Mode) => {
  async function mount() {
    const adapter = makeFakeAdapter(48000, 'reorder');
    const arrangement = testArrangement(IDS.map((id) => track(id, [clip(`clip-${id}`, 0, 1)])));
    render(
      <Mode>
        <TestProvider arrangement={arrangement} createAdapter={() => adapter}>
          <Probe />
          <Page />
        </TestProvider>
      </Mode>
    );
    await waitFor(() => expect(isReady).toBe(true));
    // An edit to undo: undo does nothing during a drag.
    act(() => void arrangement.moveClip('clip-c', 2));
    return {
      arrangement,
      state: () =>
        arrangement.getTracks().map(({ id, clips: [c] }) => [id, c.start, c.duration].join()),
      async drag(isIt: (data: Data) => boolean) {
        const find = () => [...manager.registry.draggables].find(({ data }) => isIt(data as Data));
        await waitFor(() => expect(find()?.element).toBeTruthy());
        await act(async () => {
          manager.actions.start({ source: find()!, coordinates: { x: 10, y: 5 } });
        });
        await waitFor(() => expect(manager.dragOperation.status.dragging).toBe(true));
        await act(async () => manager.actions.move({ to: { x: 60, y: 5000 } }));
      },
    };
  }

  describe.each(DRAGS)('%s', (_what, isIt) => {
    it.each([
      ['removed', 'none', insideAct],
      ['removed, outside act()', 'none', outsideAct],
      ['replaced in one commit', 'another', insideAct],
      ['replaced in one commit, outside act()', 'another', outsideAct],
    ] as const)('%s: cancelled, without an error', async (_how, shows, run) => {
      const { arrangement, state, drag } = await mount();
      const before = state();
      await drag(isIt);
      const held = manager;
      const ends: boolean[] = [];
      held.monitor.addEventListener('dragend', ({ canceled }) => void ends.push(canceled));
      expect(held.registry.plugins.values.length).toBeGreaterThan(0);
      error.mockClear();

      await run(() => show(shows));
      expect(error.mock.calls.map(([message]) => message)).toEqual([]);
      expect(ends).toEqual([true]);
      expect(held.registry.plugins.values).toEqual([]);
      expect(state()).toEqual(before);
      expect(preview).toBeNull();
      expect(trimPreview()).toBeNull();
      act(() => undo());
      expect(state()).not.toEqual(before);
      expect(arrangement.canUndo).toBe(false);

      if (shows === 'none') return;
      expect(manager).not.toBe(held);
      await drag(DRAGS[0][1]);
      await act(async () => manager.actions.stop());
      await waitFor(() =>
        expect(arrangement.getTracks().map(({ id }) => id)).toEqual(['b', 'c', 'a'])
      );
    });
  });

  it('with nothing held, dnd-kit is taken down in the commit', async () => {
    await mount();
    await waitFor(() => expect(manager.registry.plugins.values.length).toBeGreaterThan(0));
    const held = manager;
    act(() => {
      show('none');
    });
    expect(held.registry.plugins.values).toEqual([]);
  });

  it('hidden and shown again, the provider prepares its manager once', async () => {
    await mount();
    const { destroy } = manager;
    await insideAct(() => show('hidden'));
    await insideAct(() => show('one'));
    expect(manager.destroy).toBe(destroy);
  });
});
