// @vitest-environment jsdom
//
// A clip that is dragged while its timeline scrolls is where it is drawn: for the drop,
// the preview, the snap and its neighbours, under `ClipInteractionProvider` and under an
// app's own provider. With dnd-kit's real drags; a page in e2e/clip-drag-scroll.spec.ts.
import './jsdom-polyfills'; // must be first
import React, { use } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DragEndEvent } from '@dnd-kit/abstract';
import { RestrictToHorizontalAxis } from '@dnd-kit/abstract/modifiers';
import { AutoScroller } from '@dnd-kit/dom';
import { scheduler } from '@dnd-kit/dom/utilities';
import { DragDropProvider, useDragDropManager } from '@dnd-kit/react';
import { beatsAxis, createMidiClip, createTrack, TOUCH_HOLD_DELAY } from '@waveform-playlist/core';
import type { NewTrack } from '@waveform-playlist/core';
import { ClipInteractionProvider } from '../components/ClipInteractionProvider';
import { TrackReorderGrip } from '../components/TrackControlPieces';
import { WaveformTrackControls } from '../components/TrackControlsColumn';
import { WaveformRoot } from '../components/WaveformRoot';
import { WaveformClipHeaders, WaveformTracks } from '../components/TrackRows';
import { ClipInteractionOptions } from '../contexts/ClipInteractionContext';
import {
  TrimPreviewContext,
  useArrangement,
  useTimeline,
  useTimelineAxis,
} from '../contexts/providerContexts';
import { useClipDragHandlers } from '../hooks/useClipDragHandlers';
import { useDragSensors } from '../hooks/useDragSensors';
import { ClipCollisionModifier } from '../modifiers/ClipCollisionModifier';
import { SnapToGridModifier } from '../modifiers/SnapToGridModifier';
import type { TrimPreviewHandle } from '../providerInternals/useTrimPreview';
import { useClipViewportOrigin } from '../ui/contexts/ClipViewportOrigin';
import { Clip } from '../ui/components/Clip';
import { isDrawnToSize, onTimelineScale } from '../ui/utils/dragOnTimeline';
import { testArrangement, TestProvider } from './helpers/arrangementProvider';
import { clip, makeFakeAdapter, track } from './helpers/engineHarness';
import { evenTime } from './helpers/evenTime';
import { reorderSources } from './helpers/reorderSources';

const RATE = 48000;
/** At 480 samples a pixel. */
const PX_PER_SECOND = 100;

type Manager = NonNullable<ReturnType<typeof useDragDropManager>>;
let manager: Manager;
let isReady = false;
let preview: TrimPreviewHandle['source']['getSnapshot'];
let subscribe: TrimPreviewHandle['source']['subscribe'];

/** How far the timeline has been scrolled: where every box of the page is. */
const scroll = { left: 0, top: 0 };
/** How large the page draws the editor. */
let pageScale = 1;
/** A clip and what is in it are a pixel wide, too little to tell a scale from; all else has room. */
const widthOf = (element: Element) => (element.closest('[data-clip-container]') ? 1 : 1000);
function boxOf(this: Element) {
  const [left, top] = [1000 - scroll.left * pageScale, 500 - scroll.top * pageScale];
  const width = widthOf(this) * pageScale;
  return {
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top,
    width,
    height: 0,
  } as DOMRect;
}

const InProvider: React.FC = () => {
  manager = useDragDropManager()!;
  return null;
};
const Probe: React.FC = () => {
  isReady = useTimeline().isReady;
  ({ getSnapshot: preview, subscribe } = (use(TrimPreviewContext) as TrimPreviewHandle).source);
  return null;
};
const View = () => (
  <>
    <InProvider />
    <WaveformRoot>
      <WaveformTrackControls>
        <TrackReorderGrip />
      </WaveformTrackControls>
      <WaveformTracks>
        <WaveformClipHeaders />
      </WaveformTracks>
    </WaveformRoot>
  </>
);

let lastEnd: DragEndEvent;
type Snap = ((sample: number) => number) | undefined;
const toSecond = (sample: number) => Math.round(sample / RATE) * RATE;
/** A provider of the app's own, with the parts of ours that it takes. */
const Own = ({ isLate = false, collides = true, hearsStart = true, snap = undefined as Snap }) => {
  const arrangement = useArrangement();
  const axis = useTimelineAxis();
  const { onDragStart, onDragMove, onDragEnd } = useClipDragHandlers();
  ends = onDragEnd;
  const modifiers = React.useMemo(
    () => [
      RestrictToHorizontalAxis,
      ...(snap ? [SnapToGridModifier.configure({ snap, axis })] : []),
      ...(collides ? [ClipCollisionModifier.configure({ arrangement, axis })] : []),
    ],
    [arrangement, axis, collides, snap]
  );
  return (
    <ClipInteractionOptions enabled>
      <DragDropProvider
        sensors={useDragSensors()}
        modifiers={modifiers}
        onDragStart={hearsStart ? onDragStart : undefined}
        onDragMove={onDragMove}
        onDragEnd={(event) => {
          lastEnd = event;
          if (!isLate) onDragEnd(event);
        }}
      >
        <View />
      </DragDropProvider>
    </ClipInteractionOptions>
  );
};
let ends: (event: DragEndEvent) => void;

const Library = (props: Partial<React.ComponentProps<typeof ClipInteractionProvider>>) => (
  <ClipInteractionProvider {...props}>
    <View />
  </ClipInteractionProvider>
);

/** From 1 s to 2 s, and its neighbour from 6 s. */
const audio = () => track('t', [clip('c', 1), clip('n', 6)]);

const midiClip = (id: string, start: number) => ({
  ...createMidiClip({ midiNotes: [], start, duration: 1 }),
  id,
});
const midi = () =>
  createTrack({ name: 'Notes', kind: 'midi', clips: [midiClip('c', 1), midiClip('n', 6)] });

async function mount(
  editor: React.ReactNode,
  tracks: NewTrack[] = [audio()],
  timelineAxis: React.ComponentProps<typeof TestProvider>['timelineAxis'] = undefined
) {
  const arrangement = testArrangement(tracks);
  const adapter = makeFakeAdapter(RATE, 'scroll');
  render(
    <TestProvider
      arrangement={arrangement}
      createAdapter={() => adapter}
      samplesPerPixel={RATE / PX_PER_SECOND}
      zoomLevels={[RATE / PX_PER_SECOND]}
      timelineAxis={timelineAxis}
    >
      <Probe />
      {editor}
    </TestProvider>
  );
  await waitFor(() => expect(isReady).toBe(true));
  const isHandedOver = () =>
    [...manager.registry.draggables].some(({ data, handle }) => data.clipId === 'c' && handle);
  await waitFor(() => expect(isHandedOver()).toBe(true));
  return {
    arrangement,
    start: (id = 'c') => arrangement.getTracks()[0].clips.find((c) => c.id === id)?.start,
  };
}

const handleOf = (boundary?: string) => {
  const { handle, element } = [...manager.registry.draggables].find(
    ({ data }) => data.clipId === 'c' && data.boundary === boundary
  )!;
  return (handle ?? element)!;
};
const wait = (ms = 60) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const fire = (type: string, x: number, init: PointerEventInit = {}, boundary?: string) =>
  handleOf(boundary).dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      isPrimary: true,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 500 + x,
      clientY: 100,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      ...init,
    })
  );
/** Each waits for dnd-kit's frame. */
const send = async (...args: Parameters<typeof fire>) => {
  await act(async () => void fire(...args));
  await wait();
};
const scrollTo = async (next: Partial<typeof scroll>) => {
  Object.assign(scroll, next);
  await wait();
};
const transform = () => ({ ...manager.dragOperation.transform });

beforeEach(() => {
  isReady = false;
  Object.assign(scroll, { left: 0, top: 0 });
  pageScale = 1;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(boxOf);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return widthOf(this);
  });
  // What dnd-kit's drag asks for and jsdom lacks.
  document.body.setPointerCapture ??= () => {};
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
  ['ClipInteractionProvider', <Library key="ours" />],
  ["an app's own provider", <Own key="own" />],
  ["an app's own provider without the collision modifier", <Own key="bare" collides={false} />],
])('a clip dragged while the timeline scrolls, under %s', (_name, editor) => {
  it('lands where the pointer holds it, by both ways', async () => {
    const { start } = await mount(editor);
    await send('pointerdown', 0);
    await send('pointermove', 50);
    await scrollTo({ left: 120 });
    await send('pointerup', 50);
    expect(start()).toBe(2.7);
  });

  it('lands there when the scroll went back to the left', async () => {
    scroll.left = 300;
    const { start } = await mount(editor);
    await send('pointerdown', 0);
    await send('pointermove', 50);
    await scrollTo({ left: 200 });
    await send('pointerup', 50);
    expect(start()).toBe(0.5);
  });

  it('touches the neighbour it was scrolled against', async () => {
    const { start } = await mount(editor);
    await send('pointerdown', 0);
    await send('pointermove', 50);
    await scrollTo({ left: 900 });
    await send('pointerup', 50);
    expect(start()).toBe(5);
  });
});

describe('while it is held', () => {
  it('stays at its neighbour on the timeline, with no move of the pointer', async () => {
    await mount(<Library />);
    await send('pointerdown', 0);
    await send('pointermove', 450);
    expect(transform()).toEqual({ x: 400, y: 0 });
    await scrollTo({ left: 300 });
    expect(transform()).toEqual({ x: 100, y: 0 });
    await send('pointermove', 451);
    expect(transform()).toEqual({ x: 100, y: 0 });
  });

  it.each([
    ['an audio clip', audio],
    ['a MIDI clip', midi],
  ])('%s is drawn where a neighbour edited meanwhile lets it', async (name, make) => {
    const { arrangement, start } = await mount(<Library />, [make()]);
    const drawn = () => (name === 'a MIDI clip' ? preview()?.start : 1 + transform().x / 100);
    await send('pointerdown', 0);
    await send('pointermove', 450);
    expect(drawn()).toBe(5);
    await act(async () => void arrangement.moveClip('n', -2));
    expect(drawn()).toBe(3);
    // And on to the pointer when it makes room.
    await act(async () => void arrangement.moveClip('n', 4));
    expect(drawn()).toBe(5.5);
    await send('pointerup', 450);
    expect(start()).toBe(5.5);
  });

  it('snaps to the grid of the timeline', async () => {
    const { start } = await mount(<Library snap="second" />);
    await send('pointerdown', 0);
    await send('pointermove', 90);
    expect(transform().x).toBe(100);
    await scrollTo({ left: 130 });
    // 2.2 s on, which is nearest to 2.
    expect(transform().x).toBe(70);
    await send('pointerup', 90);
    expect(start()).toBe(3);
  });

  it('goes up and down with its row', async () => {
    await mount(<Library />);
    await send('pointerdown', 0);
    await send('pointermove', 50);
    await scrollTo({ top: 80 });
    expect(transform()).toEqual({ x: 50, y: -80 });
  });

  it.each([
    ['', undefined],
    [', off the grid', 'bar' as const],
  ])('is left at its place when a finger only holds it%s', async (_n, snap) => {
    const { start } = await mount(<Library touchOptimized snap={snap} />);
    await send('pointerdown', 0, { pointerType: 'touch' });
    await wait(TOUCH_HOLD_DELAY);
    expect(manager.dragOperation.status.dragging).toBe(true);
    await scrollTo({ left: 120 });
    expect(transform().x).toBe(-120);
    await send('pointerup', 0, { pointerType: 'touch' });
    expect(start()).toBe(1);
  });

  it('is left at its place under the snap modifier alone', async () => {
    await mount(<Own snap={toSecond} collides={false} />);
    const source = [...manager.registry.draggables].find(
      ({ data }) => data.clipId === 'c' && !data.boundary
    )!;
    await act(async () => void manager.actions.start({ source, coordinates: { x: 0, y: 0 } }));
    await wait();
    await scrollTo({ left: 120 });
    expect(transform().x).toBe(-120);
  });

  it('goes with its row under a snap that leaves its place alone', async () => {
    await mount(<Own snap={(sample) => sample} collides={false} />);
    await send('pointerdown', 0);
    await send('pointermove', 50);
    await scrollTo({ top: 80 });
    expect(transform()).toEqual({ x: 50, y: -80 });
  });

  it('stays at the pointer when that comes back to its press', async () => {
    const { start } = await mount(<Library />);
    await send('pointerdown', 0);
    await send('pointermove', 50);
    await scrollTo({ left: 120 });
    await send('pointermove', 0);
    expect(transform().x).toBe(0);
    await send('pointerup', 0);
    expect(start()).toBe(2.2);
  });

  it('is dragged by the point that was pressed, when the timeline scrolled before the start', async () => {
    const { start } = await mount(<Library touchOptimized />);
    await send('pointerdown', 0, { pointerType: 'touch' });
    scroll.left = 40;
    await wait(TOUCH_HOLD_DELAY);
    await send('pointermove', 50, { pointerType: 'touch' });
    expect(transform().x).toBe(90);
    await send('pointerup', 50, { pointerType: 'touch' });
    expect(start()).toBe(1.9);
  });
});

describe('a snap that the app changes', () => {
  type Value = React.ComponentProps<typeof ClipInteractionProvider>['snap'];
  let setSnap: (snap: Value) => void;
  const Switch = ({ first }: { first: Value }) => {
    const [snap, set] = React.useState<Value>(() => first);
    setSnap = (next) => set(() => next);
    return <Library snap={snap} />;
  };
  const change = (snap: Value) => act(async () => void setSnap(snap));
  const toHalf = (sample: number) => Math.round(sample / 24000) * 24000;
  /** Two bpm: a beat of the song is half a second. */
  const CHANGES: [string, Value, Value, number, number][] = [
    // From 1 s, 240 px on: 3.4 s.
    ['off, then beats', 'off', 'beat', 3.4, 3.5],
    ['beats, then bars', 'beat', 'bar', 3.5, 4],
    ['beats, then off', 'beat', 'off', 3.5, 3.4],
    ['a function, then another', toSecond, toHalf, 3, 3.5],
  ];
  const drawn = () => 1 + transform().x / PX_PER_SECOND;

  it.each(CHANGES)('before a drag counts in it: %s', async (_n, first, second, _a, snapped) => {
    const { start } = await mount(<Switch first={first} />);
    await change(second);
    await send('pointerdown', 0);
    await send('pointermove', 240);
    expect(drawn()).toBeCloseTo(snapped, 9);
    await send('pointerup', 240);
    expect(start()).toBe(snapped);
  });

  it.each(CHANGES)(
    'in the middle of one counts from the next move: %s',
    async (_n, first, second, before, after) => {
      const { start } = await mount(<Switch first={first} />);
      await send('pointerdown', 0);
      await send('pointermove', 239);
      await send('pointermove', 240);
      expect(drawn()).toBeCloseTo(before, 9);
      await change(second);
      await wait();
      expect(drawn()).toBeCloseTo(before, 9);
      await send('pointermove', 241);
      const now = second === 'off' ? 3.41 : after;
      expect(drawn()).toBeCloseTo(now, 9);
      await send('pointerup', 241);
      expect(start()).toBe(now);
    }
  );

  it.each([
    ['an audio clip', audio, undefined],
    ['a MIDI clip', midi, undefined],
    ['an audio clip on even bars', audio, beatsAxis],
  ])('and no move after it: %s lands where it is drawn', async (_n, make, timelineAxis) => {
    const { start } = await mount(<Switch first="off" />, [make()], timelineAxis);
    await send('pointerdown', 0);
    await send('pointermove', 240);
    await change('bar');
    await wait();
    expect(preview()?.start ?? drawn()).toBeCloseTo(3.4, 7);
    await send('pointerup', 240);
    expect(start()).toBeCloseTo(3.4, 7);
  });

  it.each(CHANGES)('leaves a clip at its neighbour: %s', async (_n, first, second) => {
    const { arrangement, start } = await mount(<Switch first={first} />);
    // From 5.3 s: the limit is 4.3 s, and every grid has a line past it.
    await act(async () => void arrangement.moveClip('n', -0.7));
    await send('pointerdown', 0);
    await send('pointermove', 480);
    expect(drawn()).toBeCloseTo(4.3, 9);
    await change(second);
    await send('pointermove', 481);
    expect(drawn()).toBeCloseTo(4.3, 9);
    await send('pointerup', 481);
    expect(start()).toBe(4.3);
    // And before a drag: this one started with the other snap mounted.
    await act(async () => void arrangement.moveClip('c', -3.3));
    await send('pointerdown', 0);
    await send('pointermove', 480);
    expect(drawn()).toBeCloseTo(4.3, 9);
    await send('pointerup', 480);
    expect(start()).toBe(4.3);
  });

  it.each([
    ['off, then beats', 'off', 'beat', 1.8, 2],
    ['beats, then bars', 'beat', 'bar', 2, 2],
    ['beats, then off', 'beat', 'off', 2, 1.79],
    ['a function, then another', toSecond, toHalf, 2, 2],
  ] as [string, Value, Value, number, number][])(
    'in the middle of a trim counts from the next move: %s',
    async (_n, first, second, before, after) => {
      const { arrangement } = await mount(<Switch first={first} />);
      const end = () => {
        const { start = 0, duration = 0 } = preview() ?? {};
        return start + duration;
      };
      await send('pointerdown', 0, {}, 'right');
      await send('pointermove', -19, {}, 'right');
      await send('pointermove', -20, {}, 'right');
      expect(end()).toBeCloseTo(before, 9);
      await change(second);
      await wait();
      expect(end()).toBeCloseTo(before, 9);
      await send('pointermove', -21, {}, 'right');
      expect(end()).toBeCloseTo(after, 9);
      await send('pointerup', -21, {}, 'right');
      const { start, duration } = arrangement.getTracks()[0].clips.find(({ id }) => id === 'c')!;
      expect(start! + duration!).toBeCloseTo(after, 9);
    }
  );
});

describe('an end of the drag', () => {
  it('that an app hands on later commits the place it had', async () => {
    const { start } = await mount(<Own isLate />);
    await send('pointerdown', 0);
    await send('pointermove', 50);
    await scrollTo({ left: 120 });
    await send('pointerup', 50);
    await scrollTo({ left: 400 });
    expect(start()).toBe(1);
    act(() => ends(lastEnd));
    expect(start()).toBe(2.7);
  });

  it.each([
    ['', true],
    [', for handlers that heard no start', false],
  ])(
    'that comes while the next clip is dragged commits its own place%s',
    async (_n, hearsStart) => {
      const { start } = await mount(<Own isLate hearsStart={hearsStart} />);
      await send('pointerdown', 0);
      await send('pointermove', 50);
      await scrollTo({ left: 120 });
      await send('pointerup', 50);
      const first = lastEnd;
      await send('pointerdown', 0);
      await send('pointermove', 20);
      act(() => ends(first));
      expect(start()).toBe(2.7);
      await send('pointerup', 20);
    }
  );

  it('that comes when nothing is dragged any more does too', async () => {
    const { start } = await mount(<Own isLate hearsStart={false} />);
    await send('pointerdown', 0);
    await send('pointermove', 50);
    await scrollTo({ left: 120 });
    await send('pointerup', 50);
    await wait();
    expect(manager.dragOperation.status.idle).toBe(true);
    act(() => ends(lastEnd));
    expect(start()).toBe(2.7);
  });

  it('leaves nothing that runs in every frame', async () => {
    await mount(<Library />);
    const schedule = vi.spyOn(scheduler, 'schedule');
    await send('pointerdown', 0);
    await send('pointermove', 50);
    expect(schedule).toHaveBeenCalled();
    await send('pointerup', 50);
    await wait();
    schedule.mockClear();
    await wait();
    expect(schedule).not.toHaveBeenCalled();
  });

  it('of a drag that code has started counts the scroll too', async () => {
    const { start } = await mount(<Library />);
    const source = [...manager.registry.draggables].find(
      ({ data }) => data.clipId === 'c' && !data.boundary
    )!;
    await act(async () => void manager.actions.start({ source, coordinates: { x: 0, y: 0 } }));
    await wait();
    await act(async () => manager.actions.move({ to: { x: 50, y: 0 } }));
    await scrollTo({ left: 120 });
    await act(async () => manager.actions.stop());
    expect(start()).toBe(2.7);
  });

  it('that cancels it changes nothing, and the next drag begins anew', async () => {
    const { start } = await mount(<Library />);
    await send('pointerdown', 0);
    await send('pointermove', 50);
    await scrollTo({ left: 120 });
    await act(async () => manager.actions.stop({ canceled: true }));
    await wait();
    await send('pointerup', 50);
    expect(start()).toBe(1);
    await send('pointerdown', 0);
    await send('pointermove', 50);
    await send('pointerup', 50);
    expect(start()).toBe(1.5);
  });
});

describe('a trim', () => {
  it('counts how far the pointer moved, and no scroll', async () => {
    const { arrangement } = await mount(<Library />);
    await send('pointerdown', 0, {}, 'right');
    scroll.left = 30;
    await send('pointermove', 50, {}, 'right');
    await scrollTo({ left: 120 });
    await send('pointerup', 50, {}, 'right');
    const [trimmed] = arrangement.getTracks()[0].clips;
    expect(trimmed).toMatchObject({ start: 1, duration: 1.5 });
  });
});

/** The box of the dragged clip on the timeline, in seconds; where dnd-kit has lifted it, null. */
const drawnStart = () => {
  const box = document.querySelector<HTMLElement>('[data-clip-option="c"]')!;
  return box.hasAttribute('data-dnd-dragging') ? null : parseFloat(box.style.left) / PX_PER_SECOND;
};

describe.each([0.5, 2])('in an editor that is drawn at %s of its size', (scale) => {
  beforeEach(() => {
    pageScale = scale;
  });

  it('a clip that is drawn before dnd-kit has begun its drag is drawn on its way', async () => {
    await mount(<Library />);
    const source = [...manager.registry.draggables].find(
      ({ data }) => data.clipId === 'c' && !data.boundary
    )!;
    // React draws what is dragged, and its effects run, inside the `act`.
    act(() => void manager.actions.start({ source, coordinates: { x: 0, y: 0 } }));
    expect(manager.dragOperation.status.dragging).toBe(false);
    await wait();
    await act(async () => manager.actions.move({ to: { x: 60, y: 0 } }));
    await wait();
    expect(drawnStart()).toBeCloseTo(1 + 0.6 / scale, 6);
  });

  describe.each([
    ['an audio clip', audio],
    ['a MIDI clip', midi],
  ])('%s', (_name, make) => {
    it('is drawn at the pointer, goes on with the scroll and lands there', async () => {
      const { start } = await mount(<Library />, [make()]);
      await send('pointerdown', 0);
      await send('pointermove', 60);
      expect(drawnStart()).toBeCloseTo(1 + 0.6 / scale, 6);
      await scrollTo({ left: 80 });
      expect(drawnStart()).toBeCloseTo(1.8 + 0.6 / scale, 6);
      await send('pointerup', 60);
      expect(start()).toBeCloseTo(1.8 + 0.6 / scale, 6);
      expect(drawnStart()).toBeCloseTo(1.8 + 0.6 / scale, 6);
    });

    it('stops at its neighbour, also when that is edited meanwhile', async () => {
      const { arrangement, start } = await mount(<Library />, [make()]);
      await send('pointerdown', 0);
      await send('pointermove', 450 * scale);
      expect(drawnStart()).toBe(5);
      await act(async () => void arrangement.moveClip('n', -2));
      await wait();
      expect(drawnStart()).toBe(3);
      await send('pointerup', 450 * scale);
      expect(start()).toBe(3);
    });

    it('snaps to the grid', async () => {
      const { start } = await mount(<Library snap="second" />, [make()]);
      await send('pointerdown', 0);
      await send('pointermove', 90 * scale);
      expect(drawnStart()).toBe(2);
      await scrollTo({ left: 130 });
      expect(drawnStart()).toBe(3);
      await send('pointerup', 90 * scale);
      expect(start()).toBe(3);
    });

    it('is back at its place when the drag is cancelled', async () => {
      const { start } = await mount(<Library />, [make()]);
      await send('pointerdown', 0);
      await send('pointermove', 60);
      await act(async () => manager.actions.stop({ canceled: true }));
      await wait();
      expect(start()).toBe(1);
      expect(drawnStart()).toBe(1);
    });
  });

  it.each(['left', 'right'])('a trim of the %s edge goes as far as the pointer', async (edge) => {
    const { arrangement } = await mount(<Library />);
    const by = edge === 'left' ? 20 : -20;
    await send('pointerdown', 0, {}, edge);
    await send('pointermove', by, {}, edge);
    await send('pointerup', by, {}, edge);
    const [trimmed] = arrangement.getTracks()[0].clips;
    expect(trimmed.duration).toBeCloseTo(1 - 0.2 / scale, 6);
  });

  it("is drawn by the clip under an app's own handlers too", async () => {
    await mount(<Own hearsStart={false} isLate />);
    await send('pointerdown', 0);
    await send('pointermove', 60);
    expect(drawnStart()).toBeCloseTo(1 + 0.6 / scale, 6);
  });
});

it('the scale of an iframe that the editor is drawn into counts, and lifts the clip', () => {
  pageScale = 2;
  const frame = document.body.appendChild(document.createElement('iframe'));
  const inside = frame.contentDocument!;
  const row = inside.body.appendChild(inside.createElement('div'));
  const element = row.appendChild(inside.createElement('div'));
  expect(onTimelineScale({ element })).toBe(2);
  expect(isDrawnToSize({ element })).toBe(true);
  frame.remove();
});

it('a clip in an editor of its own size is lifted by dnd-kit, which alone moves it', async () => {
  await mount(<Library />);
  await send('pointerdown', 0);
  await send('pointermove', 60);
  await scrollTo({ left: 300 });
  expect(drawnStart()).toBeNull();
  const { style } = document.querySelector<HTMLElement>('[data-dnd-dragging]')!;
  expect(style.left).toBe('100px');
});

describe('a MIDI clip, which draws its own move', () => {
  const notes = () => [midi()];

  it('is drawn further on with the scroll, with no move of the pointer', async () => {
    const { start } = await mount(<Library />, notes());
    await send('pointerdown', 0);
    await send('pointermove', 50);
    expect(preview()).toMatchObject({ clipId: 'c', start: 1.5 });
    await scrollTo({ left: 120 });
    expect(preview()).toMatchObject({ clipId: 'c', start: 2.7 });
    // Nor does the next move draw it without the scroll first.
    const starts: (number | undefined)[] = [];
    const stop = subscribe(() => starts.push(preview()?.start));
    await send('pointermove', 60);
    stop();
    expect(starts).toEqual([2.8]);
    await send('pointerup', 60);
    expect(start()).toBe(2.8);
    expect(preview()).toBeNull();
  });

  it('let go in the frame of its last move lands where it was let go', async () => {
    const { start } = await mount(<Library />, notes());
    await send('pointerdown', 0);
    await send('pointermove', 20);
    await act(async () => {
      fire('pointermove', 60);
      fire('pointerup', 80);
    });
    expect(start()).toBe(1.8);
  });
});

describe('a clip that draws its own move and starts off the grid', () => {
  const offGrid = (kind: string) =>
    kind === 'midi'
      ? createTrack({ name: 'Notes', kind: 'midi', clips: [midiClip('c', 1.2)] })
      : track('t', [clip('c', 1.2)]);

  // Its own preview is drawn at another start, which is not where it was lifted.
  it.each([
    ['a MIDI clip', 'midi', undefined],
    ['an audio clip on even bars', 'audio', beatsAxis],
  ])('snaps from its own start at every move: %s', async (_n, kind, timelineAxis) => {
    const { start } = await mount(<Library snap="bar" />, [offGrid(kind)], timelineAxis);
    await send('pointerdown', 0);
    for (const [x, at] of [
      [50, 2],
      [180, 4],
      [181, 4],
      [240, 4],
    ]) {
      await send('pointermove', x);
      expect(preview()?.start, `${x} px`).toBeCloseTo(at, 7);
    }
    await send('pointerup', 240);
    expect(start()).toBeCloseTo(4, 7);
  });
});

describe('the part of a dragged clip that is drawn', () => {
  let origin: number;
  const origins: number[] = [];
  const Origin = () => {
    origin = useClipViewportOrigin();
    origins.push(origin);
    return null;
  };
  const Bare = ({ startSample = RATE, drawsOwnMove = false }) => (
    <DragDropProvider sensors={useDragSensors()} modifiers={[RestrictToHorizontalAxis]}>
      <InProvider />
      <Clip
        clipId="c"
        trackId="t"
        trackIndex={0}
        clipIndex={0}
        name="c"
        startSample={startSample}
        durationSamples={RATE}
        axis={evenTime(RATE / PX_PER_SECOND, RATE)}
        showHeader
        drawsOwnMove={drawsOwnMove}
      >
        <Origin />
      </Clip>
    </DragDropProvider>
  );
  const handedOver = () =>
    waitFor(() => expect([...manager.registry.draggables].some((d) => d.handle)).toBe(true));

  it('follows the clip over the timeline, and ends with the drag', async () => {
    const { rerender } = render(<Bare />);
    await handedOver();
    expect(origin).toBe(100);
    await send('pointerdown', 0);
    await send('pointermove', 50);
    await scrollTo({ left: 4000 });
    expect(origin).toBe(4150);
    await send('pointermove', 200);
    expect(origin).toBe(4300);
    // Dropped: dnd-kit's drag is over some renders after the clip is at its new place.
    origins.length = 0;
    await act(async () => rerender(<Bare startSample={43 * RATE} />));
    expect(new Set(origins)).toEqual(new Set([4300]));
    await send('pointerup', 200);
    expect(origin).toBe(4300);
    await act(async () => rerender(<Bare />));
    expect(origin).toBe(100);
  });

  it('is left alone for a clip that draws its own move', async () => {
    render(<Bare drawsOwnMove />);
    await handedOver();
    await send('pointerdown', 0);
    await send('pointermove', 50);
    await scrollTo({ left: 4000 });
    expect(manager.dragOperation.status.dragging).toBe(true);
    expect(origin).toBe(100);
  });
});

describe('a dragged track', () => {
  const thresholds = () => manager.registry.plugins.get(AutoScroller)!.options?.threshold;

  it.each([
    ['our provider', <Library key="ours" />, 0.2],
    ["an app's own provider", <Own key="own" />, undefined],
  ])('scrolls up and down only, and a clip after it both ways (%s)', async (_n, editor, own) => {
    await mount(editor);
    expect(thresholds()).toBe(own);
    const source = reorderSources(manager, 't')[0];
    await act(async () => void manager.actions.start({ source, coordinates: { x: 0, y: 0 } }));
    await wait();
    expect(manager.dragOperation.status.dragging).toBe(true);
    expect(thresholds()).toEqual({ x: 0, y: 0.2 });
    await act(async () => manager.actions.stop());
    await wait();
    expect(thresholds()).toBe(own);
  });

  it('keeps how far from the edge the app scrolls up and down', async () => {
    await mount(<Library />);
    const autoScroller = manager.registry.plugins.get(AutoScroller)!;
    const options = { acceleration: 5, threshold: { x: 0.4, y: 0.3 } };
    autoScroller.options = options;
    const source = reorderSources(manager, 't')[0];
    await act(async () => void manager.actions.start({ source, coordinates: { x: 0, y: 0 } }));
    await wait();
    expect(autoScroller.options).toEqual({ acceleration: 5, threshold: { x: 0, y: 0.3 } });
    await act(async () => manager.actions.stop({ canceled: true }));
    expect(autoScroller.options).toBe(options);
  });
});
