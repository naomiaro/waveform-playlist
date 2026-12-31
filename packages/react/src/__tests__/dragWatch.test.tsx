// @vitest-environment jsdom
//
// #848 PR 3 (P2): a change to the arrangement made elsewhere during a drag
// cancels the drag when it changed what is dragged. Driven through the real
// provider, `ClipInteractionProvider` and dnd-kit's manager (its actions stand
// in for the pointer), as `clipDragAcrossArrival.test.tsx` does.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../workers/peaksWorker', () => ({
  createPeaksWorker: vi.fn(() => ({
    generate: () => new Promise(() => {}),
    isTerminated: () => false,
    terminate: () => {},
  })),
}));

import { act, cleanup } from '@testing-library/react';
import React from 'react';
import { useDragDropManager } from '@dnd-kit/react';
import { ClipInteractionProvider } from '../components/ClipInteractionProvider';
import { TrackReorderGrip } from '../components/TrackControlPieces';
import { WaveformTrackControls } from '../components/TrackControlsColumn';
import { WaveformTracks } from '../components/TrackRows';
import { WaveformEditor } from '../components/Waveform';
import { WaveformRoot } from '../components/WaveformRoot';
import { ClipInteractionOptions } from '../contexts/ClipInteractionContext';
import { renderWithArrangement } from './helpers/arrangementProvider';
import {
  useEditorControls,
  useEngineRefs,
  useSelectedClipId,
  useSelectedTrackId,
  useZoom,
} from '../contexts/providerContexts';
import { clip, fakeBuffer, fakeLoads, flush, loading, track, RATE } from './helpers/engineHarness';
import { reorderSources } from './helpers/reorderSources';
import { dragChanged, dragSnapshot } from '../providerInternals/DragWatch';
import { beatsAxis } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

type Manager = NonNullable<ReturnType<typeof useDragDropManager>>;
let manager: Manager | null = null;
let engineRefs: ReturnType<typeof useEngineRefs> | null = null;
let zoom: ReturnType<typeof useEditorControls> & ReturnType<typeof useZoom>;
const Probe: React.FC = () => {
  manager = useDragDropManager();
  engineRefs = useEngineRefs();
  zoom = { ...useEditorControls(), ...useZoom() };
  return null;
};

function mount(tracks: Parameters<typeof renderWithArrangement>[0], loadSource?: never) {
  return renderWithArrangement(tracks, {
    loadSource,
    children: (
      <ClipInteractionProvider>
        <Probe />
        <WaveformEditor />
      </ClipInteractionProvider>
    ),
  });
}

function draggableOf(clipId: string, boundary?: 'left' | 'right'): string {
  const found = [...manager!.registry.draggables].find((d) => {
    const data = d.data as { clipId?: string; boundary?: string } | undefined;
    return data?.clipId === clipId && data?.boundary === boundary;
  });
  expect(found).toBeDefined();
  return String(found!.id);
}

async function startDrag(id: string) {
  await act(async () => {
    manager!.actions.setDragSource(id);
    manager!.actions.start({ source: id, coordinates: { x: 300, y: 10 } });
    await flush();
  });
}

async function moveAndDrop(x: number) {
  await act(async () => {
    manager!.actions.move({ to: { x, y: 10 } });
    await flush();
  });
  await act(async () => {
    manager!.actions.stop();
    await flush();
  });
}

const dragging = () => manager!.dragOperation.status.dragging;

const documentWithPoint = document as Document & {
  elementFromPoint?: unknown;
  getAnimations?: unknown;
};
const elementPrototype = Element.prototype as Element & { getAnimations?: unknown };
const windowWithMedia = window as Window & { matchMedia?: unknown };
const saved = {
  elementFromPoint: documentWithPoint.elementFromPoint,
  getAnimations: documentWithPoint.getAnimations,
  elementGetAnimations: elementPrototype.getAnimations,
  matchMedia: windowWithMedia.matchMedia,
};

beforeEach(() => {
  manager = null;
  documentWithPoint.elementFromPoint = () => null;
  documentWithPoint.getAnimations = () => [];
  elementPrototype.getAnimations = () => [];
  windowWithMedia.matchMedia = (() => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as Window['matchMedia'];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
  documentWithPoint.elementFromPoint = saved.elementFromPoint;
  documentWithPoint.getAnimations = saved.getAnimations;
  elementPrototype.getAnimations = saved.elementGetAnimations;
  windowWithMedia.matchMedia = saved.matchMedia;
});

describe('an outside change cancels a React drag (#848)', () => {
  it('arrangement.undo() that takes the dragged clip back stops the drag as cancelled', async () => {
    const view = mount([track('A', [clip('c', 2, 1)])]);
    await act(flush);
    act(() => {
      view.arrangement.moveClip('c', 0.5);
    });
    const moveClip = vi.spyOn(view.arrangement, 'moveClip');
    await startDrag(draggableOf('c'));
    expect(dragging()).toBe(true);
    await act(async () => {
      view.arrangement.undo();
      await flush();
    });
    expect(dragging()).toBe(false);
    await moveAndDrop(250);
    expect(moveClip).not.toHaveBeenCalled();
  });

  it("removing the dragged clip's track stops a trim drag", async () => {
    const view = mount([track('A', [clip('c', 2, 1)]), track('B', [clip('d', 0, 1)])]);
    await act(flush);
    const trimClip = vi.spyOn(view.arrangement, 'trimClip');
    await startDrag(draggableOf('c', 'right'));
    await act(async () => {
      view.arrangement.removeTrack('A');
      await flush();
    });
    expect(dragging()).toBe(false);
    expect(trimClip).not.toHaveBeenCalled();
  });

  it('a tempo change during a trim stops it when it moves the clip, and not when it does not', async () => {
    const at = (id: string, startBeat: number) => ({
      ...clip(id, startBeat / 2, 1),
      startBeat,
    });
    mount([{ ...track('A', [at('first', 0), at('later', 4)]), timebase: 'beats' }]);
    await act(flush);
    for (const [id, goesOn] of [
      ['first', true],
      ['later', false],
    ] as const) {
      await startDrag(draggableOf(id, 'right'));
      await act(async () => {
        engineRefs!.playoutRef.current!.setTempo(goesOn ? 60 : 90);
        await flush();
      });
      expect(dragging()).toBe(goesOn);
      await act(async () => {
        manager!.actions.stop({ canceled: true });
        await flush();
      });
    }
  });

  it.each([
    ['a trim of the left edge', 'left'],
    ['a trim of the right edge', 'right'],
    ['a move', undefined],
  ] as const)('a zoom during %s stops it: nothing is stored, no undo step', async (_what, edge) => {
    const view = mount([track('A', [clip('c', 2, 1)])]);
    await act(flush);
    const trimClip = vi.spyOn(view.arrangement, 'trimClip');
    const moveClip = vi.spyOn(view.arrangement, 'moveClip');
    const boxWidth = () =>
      parseFloat(getComputedStyle(view.container.querySelector('[data-clip-container]')!).width);
    const width = boxWidth();
    const levels = zoom.samplesPerPixel;
    await startDrag(draggableOf('c', edge));
    await act(async () => {
      manager!.actions.move({ to: { x: edge === 'left' ? 310 : 290, y: 10 } });
      await flush();
    });
    if (edge) expect(boxWidth()).toBeLessThan(width);
    await act(async () => {
      zoom.zoomOut();
      await flush();
    });
    expect(dragging()).toBe(false);
    expect(boxWidth()).toBeCloseTo((width * levels) / zoom.samplesPerPixel, -0.5);
    await moveAndDrop(250);
    expect(trimClip).not.toHaveBeenCalled();
    expect(moveClip).not.toHaveBeenCalled();
    expect(view.arrangement.canUndo).toBe(false);
  });

  it('a zoom stops the drag in the commit that draws it, before a paint', async () => {
    const stopsInCommit: number[] = [];
    let stop: { mock: { calls: unknown[] } } | undefined;
    // Its layout effect runs after those of what is inside it, and before a passive one.
    const Outside: React.FC<React.PropsWithChildren> = ({ children }) => {
      const { samplesPerPixel } = useZoom();
      React.useLayoutEffect(() => {
        if (stop) stopsInCommit.push(stop.mock.calls.length);
      }, [samplesPerPixel]);
      return children;
    };
    renderWithArrangement([track('A', [clip('c', 2, 1)])], {
      children: (
        <Outside>
          <ClipInteractionProvider>
            <Probe />
            <WaveformEditor />
          </ClipInteractionProvider>
        </Outside>
      ),
    });
    await act(flush);
    await startDrag(draggableOf('c', 'left'));
    stop = vi.spyOn(manager!.actions, 'stop');
    await act(async () => {
      zoom.zoomOut();
      await flush();
    });
    expect(stopsInCommit).toEqual([1]);
  });

  it('a drag released before the zoom is drawn is cancelled', async () => {
    const view = mount([track('A', [clip('c', 2, 1)])]);
    await act(flush);
    const trimClip = vi.spyOn(view.arrangement, 'trimClip');
    await startDrag(draggableOf('c', 'right'));
    await act(async () => {
      manager!.actions.move({ to: { x: 290, y: 10 } });
      await flush();
    });
    const drawn = zoom.samplesPerPixel;
    await act(async () => {
      zoom.zoomOut();
      expect(zoom.samplesPerPixel).toBe(drawn);
      manager!.actions.stop();
      await flush();
    });
    expect(zoom.samplesPerPixel).not.toBe(drawn);
    expect(trimClip).not.toHaveBeenCalled();
  });

  it('a zoom there and back before it is drawn leaves the drag', async () => {
    const view = mount([track('A', [clip('c', 2, 1)])]);
    await act(flush);
    const trimClip = vi.spyOn(view.arrangement, 'trimClip');
    await startDrag(draggableOf('c', 'right'));
    await act(async () => {
      zoom.zoomOut();
      zoom.zoomIn();
      await flush();
    });
    expect(dragging()).toBe(true);
    await moveAndDrop(290);
    expect(trimClip).toHaveBeenCalledTimes(1);
  });

  it('a drag that starts before the zoom is drawn stops when it is', async () => {
    mount([track('A', [clip('c', 2, 1)])]);
    await act(flush);
    const id = draggableOf('c', 'right');
    await act(async () => {
      zoom.zoomOut();
      manager!.actions.setDragSource(id);
      manager!.actions.start({ source: id, coordinates: { x: 300, y: 10 } });
      await flush();
      expect(dragging()).toBe(true);
    });
    await act(flush);
    expect(dragging()).toBe(false);
  });

  describe('the clips stop being editable while one is held', () => {
    interface Page {
      enabled: boolean;
      shown: 'visible' | 'hidden';
      removed?: boolean;
    }
    let setPage: (page: Page) => void;
    const View: React.FC = () => {
      const [{ enabled, shown, removed }, set] = React.useState<Page>({
        enabled: true,
        shown: 'visible',
      });
      setPage = set;
      return (
        <ClipInteractionOptions enabled={enabled}>
          <React.Activity mode={shown}>{!removed && <WaveformEditor />}</React.Activity>
        </ClipInteractionOptions>
      );
    };
    const mountViews = async (views: number) => {
      const view = renderWithArrangement([track('A', [clip('c', 2, 1)])], {
        children: (
          <ClipInteractionProvider>
            <Probe />
            {views > 1 && <WaveformEditor />}
            <View />
          </ClipInteractionProvider>
        ),
      });
      await act(flush);
      return {
        trimClip: vi.spyOn(view.arrangement, 'trimClip'),
        moveClip: vi.spyOn(view.arrangement, 'moveClip'),
      };
    };
    const change = (page: Page) =>
      act(async () => {
        setPage(page);
        await flush();
      });

    const changes: Array<[string, Page]> = [
      ['clip editing is switched off', { enabled: false, shown: 'visible' }],
      ['the view is hidden', { enabled: true, shown: 'hidden' }],
      ['the view is removed', { enabled: true, shown: 'visible', removed: true }],
    ];
    for (const [does, page] of changes) {
      it.each(['left', 'right', undefined] as const)(
        `${does}: the drag stops as cancelled (edge: %s)`,
        async (edge) => {
          const { trimClip, moveClip } = await mountViews(1);
          await startDrag(draggableOf('c', edge));
          await act(async () => {
            manager!.actions.move({ to: { x: 310, y: 10 } });
            await flush();
          });
          expect(dragging()).toBe(true);
          await change(page);
          expect(dragging()).toBe(false);
          await moveAndDrop(250);
          expect(trimClip).not.toHaveBeenCalled();
          expect(moveClip).not.toHaveBeenCalled();
        }
      );
    }

    // Hidden, the provider finishes no render, and dnd-kit's end waits for one.
    it.each([
      ['held', false],
      ['held, and let go meanwhile', true],
    ])('the provider of a clip %s is hidden: the drag is over at once', async (_name, isLetGo) => {
      let show: (mode: 'visible' | 'hidden') => void;
      const Page: React.FC = () => {
        const [mode, setMode] = React.useState<'visible' | 'hidden'>('visible');
        show = setMode;
        return (
          <React.Activity mode={mode}>
            <ClipInteractionProvider>
              <Probe />
              <WaveformEditor />
            </ClipInteractionProvider>
          </React.Activity>
        );
      };
      const { arrangement } = renderWithArrangement([track('A', [clip('c', 2, 1)])], {
        children: <Page />,
      });
      await act(flush);
      const trimClip = vi.spyOn(arrangement, 'trimClip');
      const setMode = (mode: 'visible' | 'hidden') =>
        act(async () => {
          show(mode);
          await flush();
        });
      await startDrag(draggableOf('c', 'right'));
      const { renderer } = manager!;
      await setMode('hidden');
      expect(manager!.dragOperation.status.idle).toBe(true);
      expect(manager!.renderer).toBe(renderer);
      if (isLetGo) await moveAndDrop(250);
      expect(trimClip).not.toHaveBeenCalled();

      await setMode('visible');
      expect(manager!.dragOperation.status.idle).toBe(true);
      await startDrag(draggableOf('c', 'right'));
      await moveAndDrop(290);
      expect(trimClip).toHaveBeenCalledTimes(1);
      expect(manager!.dragOperation.status.idle).toBe(true);
    });

    it('a view that is not the one of the drag leaves it', async () => {
      await mountViews(2);
      const first = document.querySelector('[data-clip-container]')!;
      const draggable = manager!.registry.draggables.get(draggableOf('c'))!;
      (draggable as unknown as { element: Element }).element = first;
      await startDrag(String(draggable.id));
      await change({ enabled: false, shown: 'visible' });
      expect(dragging()).toBe(true);
      await act(async () => {
        manager!.actions.stop({ canceled: true });
        await flush();
      });
    });

    it('a drag that has ended is not stopped again', async () => {
      await mountViews(1);
      await startDrag(draggableOf('c', 'right'));
      await moveAndDrop(290);
      const stop = vi.spyOn(manager!.actions, 'stop');
      await change({ enabled: false, shown: 'visible' });
      expect(stop).not.toHaveBeenCalled();
    });

    it('switched off between the press and its first move: no drag starts', async () => {
      const { trimClip } = await mountViews(1);
      const id = draggableOf('c', 'right');
      const pressed = manager!.registry.draggables.get(id)!;
      await change({ enabled: false, shown: 'visible' });
      await act(async () => {
        // The sensor starts the draggable it was pressed on.
        manager!.actions.start({ source: pressed, coordinates: { x: 300, y: 10 } });
        await flush();
      });
      expect(dragging()).toBe(false);
      expect(trimClip).not.toHaveBeenCalled();
    });

    it.each(['right', undefined] as const)(
      'released while a style of the page hides the clip (edge: %s): nothing is stored',
      async (edge) => {
        const { trimClip, moveClip } = await mountViews(1);
        await startDrag(draggableOf('c', edge));
        await act(async () => {
          manager!.actions.move({ to: { x: 290, y: 10 } });
          await flush();
        });
        const { element } = manager!.dragOperation.source as unknown as { element: Element };
        Object.assign(element, { checkVisibility: () => false });
        await moveAndDrop(280);
        expect(trimClip).not.toHaveBeenCalled();
        expect(moveClip).not.toHaveBeenCalled();
      }
    );
  });

  it('a zoom during a track reorder leaves it', async () => {
    renderWithArrangement([track('A', [clip('c', 2, 1)]), track('B', [clip('d', 0, 1)])], {
      children: (
        <ClipInteractionProvider>
          <Probe />
          <WaveformRoot>
            <WaveformTrackControls>
              <TrackReorderGrip />
            </WaveformTrackControls>
            <WaveformTracks />
          </WaveformRoot>
        </ClipInteractionProvider>
      ),
    });
    await act(flush);
    await startDrag(String(reorderSources(manager!, 'A')[0].id));
    await act(async () => {
      zoom.zoomOut();
      await flush();
    });
    expect(dragging()).toBe(true);
    await act(async () => {
      manager!.actions.stop({ canceled: true });
      await flush();
    });
  });

  it('a zoom that is at its end already leaves the trim', async () => {
    mount([track('A', [clip('c', 2, 1)])]);
    await act(flush);
    for (let i = 0; i < 20; i++) act(() => zoom.zoomOut());
    await startDrag(draggableOf('c', 'right'));
    await act(async () => {
      zoom.zoomOut();
      await flush();
    });
    expect(dragging()).toBe(true);
    await act(async () => {
      manager!.actions.stop({ canceled: true });
      await flush();
    });
  });

  it('another clip loading does not stop a clip drag; the drop moves the clip', async () => {
    const loads = fakeLoads();
    const view = mount(
      [track('A', [loading('arriving', { start: 0, duration: 1 }), clip('c', 2, 1)])],
      loads.loadSource as never
    );
    await act(flush);
    const moveClip = vi.spyOn(view.arrangement, 'moveClip');
    await startDrag(draggableOf('c'));
    await act(async () => {
      loads.calls[0].resolve(fakeBuffer(1));
      await flush();
      await flush();
    });
    expect(dragging()).toBe(true);
    await moveAndDrop(270);
    expect(moveClip).toHaveBeenCalledTimes(1);
  });

  it("a drag's own release is not taken for an outside change", async () => {
    const view = mount([track('A', [clip('c', 2, 1)])]);
    await act(flush);
    const moveClip = vi.spyOn(view.arrangement, 'moveClip');
    await startDrag(draggableOf('c'));
    await moveAndDrop(270);
    expect(moveClip).toHaveBeenCalledTimes(1);
    const c = view.arrangement.getTracks()[0].clips[0] as { start: number };
    expect(c.start).toBeLessThan(2);
  });
});

describe('dragChanged (#848)', () => {
  const arrangementOf = () =>
    createArrangement({ tracks: [track('A', [clip('c', 2, 1)]), track('B', [clip('d', 0, 1)])] });

  // Its handle does that: trackReorderOwnProvider.test.tsx, "is cancelled by".
  it('the drag of a track is not watched here', () => {
    const data = { kind: 'track-reorder', trackId: 'A' };
    expect(dragSnapshot(arrangementOf(), data)).toBeNull();
  });

  it('an edit of another clip is not a change for a clip drag', () => {
    const arrangement = arrangementOf();
    const snapshot = dragSnapshot(arrangement, { trackIndex: 0, clipId: 'c' })!;
    arrangement.moveClip('d', 100 / RATE);
    expect(dragChanged(arrangement, snapshot)).toBe(false);
    arrangement.moveClip('c', 100 / RATE);
    expect(dragChanged(arrangement, snapshot)).toBe(true);
  });
});

// #934: the clip a drag is watched for is the one its `trackId` names, as the
// handlers find it. `trackIndex` is the row the clip was drawn in.
describe("dragSnapshot finds the clip's track by the id in the data", () => {
  // Upper holds clip `x` at 0 s, lower clip `y` at 3 s (a clip id is on one
  // track only, #1034). Drawn as [upper, lower], reordered to [lower, upper].
  const reordered = () => {
    const arrangement = createArrangement({
      tracks: [track('upper', [clip('x', 0, 1)]), track('lower', [clip('y', 3, 1)])],
    });
    arrangement.reorderTrack('upper', 1);
    expect(arrangement.getTracks().map((t) => t.id)).toEqual(['lower', 'upper']);
    return arrangement;
  };

  it('a row index that is out of date still watches the clip of the named track', () => {
    const data = { clipId: 'x', trackId: 'upper', trackIndex: 0 };
    expect(dragSnapshot(reordered(), data)).toMatchObject({
      trackId: 'upper',
      start: 0,
    });
  });

  it('a trackId that names no track watches nothing, whatever the row', () => {
    expect(dragSnapshot(reordered(), { clipId: 'x', trackId: 'gone', trackIndex: 0 })).toBeNull();
  });

  it('data without a trackId goes by the row', () => {
    expect(dragSnapshot(reordered(), { clipId: 'y', trackIndex: 0 })).toMatchObject({
      trackId: 'lower',
      start: 3,
    });
  });
});

// The clip a drag selects (#1113), and its track, are the same ones.
describe('a clip drag selects the clip and the track its data names (#934)', () => {
  let selected: string | null = null;
  let selectedClip: string | null = null;
  const Selected: React.FC = () => {
    selected = useSelectedTrackId().selectedTrackId;
    selectedClip = useSelectedClipId().selectedClipId;
    return null;
  };

  it('with a row index that is out of date', async () => {
    renderWithArrangement([track('lower', [clip('y', 3, 1)]), track('upper', [clip('x', 0, 1)])], {
      children: (
        <ClipInteractionProvider>
          <Probe />
          <Selected />
          <WaveformEditor />
        </ClipInteractionProvider>
      ),
    });
    await act(flush);
    const draggable = manager!.registry.draggables.get('clip/upper/x')!;
    expect(draggable.data).toMatchObject({ trackId: 'upper', trackIndex: 1 });
    // As it is when the rows were reordered after the clip was drawn.
    draggable.data = { ...draggable.data, trackIndex: 0 };
    await startDrag('clip/upper/x');
    expect(selected).toBe('upper');
    expect(selectedClip).toBe('x');
  });
});

describe('a tempo change on even bars', () => {
  // A track in seconds: its clip stays where it is in time, and its box moves.
  it.each([
    ['under the dragged clip cancels the drag', 0, false],
    ['past it does not', 40, true],
  ])('%s', async (_name, beat, stays) => {
    const view = mount([{ ...track('A', [clip('c', 2, 1)]), timebase: 'seconds' }]);
    view.update({ timelineAxis: beatsAxis });
    await act(flush);
    await startDrag(draggableOf('c'));
    await act(async () => {
      view.arrangement.setMusicalTime({
        tempos:
          beat > 0
            ? [
                { beat: 0, bpm: 120 },
                { beat, bpm: 60 },
              ]
            : [{ beat, bpm: 60 }],
        meters: [],
      });
      await flush();
    });
    expect(dragging()).toBe(stays);
  });
});
