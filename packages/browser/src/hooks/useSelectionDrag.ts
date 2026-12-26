import {
  createContext,
  memo,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  createValueSource,
  isClickRange,
  isMainButtonPress,
  isPastDragThreshold,
  timelinePointerPosition,
  type ValueSource,
} from '@waveform-playlist/core';
import {
  useIsPlaying,
  usePlaybackControls,
  useDisplaySettings,
} from '../contexts/providerContexts';
import { SelectionDragContext } from './useSelectionDragTarget';
import { useViewSnap } from './useSnapFunction';
import { useWindowDrag, clampedOffsetX } from './useWindowDrag';

/** A time range in seconds, `start` before `end`. */
export interface SelectionRange {
  start: number;
  end: number;
}

/**
 * The range being drawn by a drag DURING PLAYBACK, or `null`. It is not the
 * selection yet: it becomes one when the button is released. Published by the
 * view that owns the drag (`useSelectionDrag`) and read by the selection
 * highlight, which shows it in place of the selection while it is set.
 *
 * A source and not state: it changes on every pointer move, and only the
 * highlight should follow it. Internal: not exported from the package.
 */
export const SelectionPreviewContext = createContext<ValueSource<SelectionRange | null> | null>(
  null
);

export interface UseSelectionDragOptions {
  samplesPerPixel: number;
  sampleRate: number;
  /**
   * Called when a press on the tracks is released, a click or a drag, before
   * its result is set, with the press' offset from the top of the pressed
   * element, and for a click the time under it, not snapped (`null` for a
   * drag). Not called for a press on the ruler, which is on no track, nor for
   * one that ends without a release.
   */
  onRelease?: (press: { offsetY: number; clickedTime: number | null }) => void;
}

export interface SelectionDrag {
  /** True from the press to the release. */
  isSelecting: boolean;
  /** For the `mousedown` of the tracks (the click overlay). */
  handleMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  /**
   * For the `mousedown` of the ruler: the same press, on no track. A press a
   * part drawn over the ruler has taken (`preventDefault()`, as the loop
   * region does) is not the timeline's.
   */
  handleRulerMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  /** For `<SelectionPreviewContext value>`. The same object for the life of the component. */
  preview: ValueSource<SelectionRange | null>;
  /** For `<AutomaticScrollFlag flagRef>`, which the caller must render (`useWaveformFrame` does). */
  automaticScrollRef: React.RefObject<boolean>;
}

/**
 * Keeps `flagRef` equal to the provider's automatic-scroll setting. Renders
 * nothing.
 *
 * The drag needs the setting only when an event arrives. Read with
 * `useDisplaySettings()` in a root of the view, a toggle of the setting would
 * render that root and its frame for a value they never draw. This component
 * is the one that follows the setting; the frame renders it and nothing else
 * changes.
 * A layout effect: only a committed value, and in place before any event that
 * follows the commit. Memoized: its one prop is a ref that never changes, so a
 * render of the view does not render it.
 */
export const AutomaticScrollFlag = memo(function AutomaticScrollFlag({
  flagRef,
}: {
  flagRef: React.RefObject<boolean>;
}) {
  const { isAutomaticScroll } = useDisplaySettings();
  useLayoutEffect(() => {
    flagRef.current = isAutomaticScroll;
  });
  return null;
});

/**
 * The selection drag of a waveform view, from its tracks or its ruler, the
 * same under either provider.
 *
 * A press is a drag once the pointer has moved past core's `DRAG_THRESHOLD`;
 * until then it is a click and its moves are ignored. The times of the press
 * and of the pointer are snapped with the view's snap value
 * (`ClipInteractionOptions`, `ClipInteractionProvider`), as clip drags are.
 *
 * **While playback is stopped** the selection follows the pointer: the press
 * collapses it at the pressed time and every move of a drag shows the ordered
 * range from the press to the pointer, with the cursor at its start. That is drawing only
 * (`SelectionDragContext`): the release sets the range (or, for a click, a
 * range shorter than 0.1 s, the pressed time) with `setSelection`, and only
 * then does a play that is waiting move.
 *
 * **While playback is running nothing is committed before the release.**
 * `setSelection` moves a running play, so writing the selection on the
 * press and on each move would move playback under the pointer; until
 * 2026-11 the press did exactly that, moves were ignored, and no range could
 * be drawn during playback. Now the press changes nothing and the release
 * calls `setSelection` once. What the release commits depends on the
 * automatic scroll (maintainer's rules, 2026-11-12):
 *
 * - **Automatic scroll off:** the moves publish the range to `preview` (the
 *   highlight shows it, playback carries on). The release sets that range,
 *   which the provider plays from its start to its end (open-ended under the
 *   multitrack provider with looping on); a range shorter than 0.1 s is not
 *   previewed and is a click: playback moves to where the press landed.
 * - **Automatic scroll on:** no range can be drawn. The view scrolls to keep
 *   the playhead in sight, so the audio moves under a still pointer and the
 *   time under it at the release is not the time at the press. A press and
 *   its release are one seek, to the time captured at the press, however far
 *   the pointer travelled; moves are ignored.
 *
 * The drag is followed on the window (`useWindowDrag`): the pointer may leave
 * the element and the button may be released anywhere; positions outside it
 * clamp to its ends. The release also selects the pressed row's track
 * (`onRelease`). A drag that ends with no release (the window lost focus,
 * the `mouseup` was lost, the view left the page) changes nothing, as in
 * `<daw-editor>`: a preview is dropped, and while stopped the selection and the
 * cursor are put back (`SelectionDragContext`); a paused or waiting play was
 * never touched.
 *
 * **While a take runs** the playhead cannot be moved (#1294): a press on the
 * tracks only selects its track, at the release, and one on the ruler does
 * nothing. A drag the take began under is dropped.
 *
 * A press made while playing whose release comes after playback has stopped
 * follows the stopped rules at the release: a click collapses the selection at
 * the press, a range becomes the selection, unplayed.
 */
export function useSelectionDrag({
  samplesPerPixel,
  sampleRate,
  onRelease,
}: UseSelectionDragOptions): SelectionDrag {
  const { isPlaying } = useIsPlaying();
  const { setSelection } = usePlaybackControls();
  const target = use(SelectionDragContext);
  if (target === null) throw new Error('useSelectionDrag: not under a provider');
  const [isSelecting, setIsSelecting] = useState(false);
  // Kept current by <AutomaticScrollFlag>, read only inside the handlers.
  const automaticScrollRef = useRef(false);

  const previewHandle = useMemo(() => createValueSource<SelectionRange | null>(null), []);
  // The one snap value of the view, the clip drags' too.
  const snapPosition = useViewSnap(sampleRate, samplesPerPixel);
  // The (snapped) time under the pointer where the drag began, and where the
  // pointer was: in the window, and from the top of the tracks (null: on the
  // ruler).
  const pressTimeRef = useRef(0);
  // The time under the press as it is: which clip was pressed.
  const pressedTimeRef = useRef(0);
  const pressClientXRef = useRef(0);
  const pressOffsetYRef = useRef<number | null>(null);
  // The press has moved past the threshold: a drag from then on, also when the
  // pointer comes back.
  const isDragRef = useRef(false);
  // The element the drag began on, for pointer positions while the pointer is
  // somewhere else.
  const dragElementRef = useRef<HTMLDivElement | null>(null);

  // Whether the drag in progress has drawn at rest, and so has something to
  // put back. Per view: another one may be drawing.
  const drawnRef = useRef(false);
  const drawAtRest = (start: number, end: number) => {
    drawnRef.current = true;
    target.draw(start, end);
  };
  const putBack = useCallback(() => {
    if (drawnRef.current) target.putBack();
    drawnRef.current = false;
  }, [target]);
  // The view leaves the page under the drag.
  useEffect(() => putBack, [putBack]);

  /** The time under the pointer, not snapped, inside the element's ends. */
  const exactTimeAt = (element: HTMLDivElement, clientX: number): number =>
    ((clampedOffsetX(element, clientX) ?? 0) * samplesPerPixel) / sampleRate;

  /** The snapped time under the pointer, inside the element's ends. */
  const timeAt = (element: HTMLDivElement | null, clientX: number): number | null => {
    const x = element ? clampedOffsetX(element, clientX) : null;
    if (element === null || x === null) return null;
    const position = x * samplesPerPixel;
    if (!snapPosition) return position / sampleRate;
    const end = element.getBoundingClientRect().width * samplesPerPixel;
    return timelinePointerPosition(position, snapPosition(position), end) / sampleRate;
  };

  /** From where the press landed to `time`, in order. The anchor is the press,
   *  never the selection's start: that stops being the anchor as soon as the
   *  pointer passes to the left of it (#733). */
  const rangeTo = (time: number): SelectionRange => ({
    start: Math.min(pressTimeRef.current, time),
    end: Math.max(pressTimeRef.current, time),
  });

  const beginPress = (event: React.MouseEvent<HTMLDivElement>, on: 'tracks' | 'ruler') => {
    // Primary button only: a right-click opens the context menu and its
    // release may never be delivered. Nor while another button is held: that
    // press is the other button's, as a pointer's is in `<daw-editor>`.
    if (!isMainButtonPress(event)) return;
    const time = timeAt(event.currentTarget, event.clientX);
    if (time === null) return;

    // A drag whose end never reached the page is over.
    putBack();
    pressTimeRef.current = time;
    pressedTimeRef.current = exactTimeAt(event.currentTarget, event.clientX);
    pressClientXRef.current = event.clientX;
    pressOffsetYRef.current =
      on === 'tracks' ? event.clientY - event.currentTarget.getBoundingClientRect().top : null;
    isDragRef.current = false;
    dragElementRef.current = event.currentTarget;
    setIsSelecting(true);
    if (!isPlaying && !target.isPlayheadHeld()) drawAtRest(time, time);
  };
  const handleMouseDown = (event: React.MouseEvent<HTMLDivElement>) => beginPress(event, 'tracks');
  const handleRulerMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!event.defaultPrevented) beginPress(event, 'ruler');
  };

  const followsPointer = (event: MouseEvent): boolean => {
    if (isPastDragThreshold(event.clientX - pressClientXRef.current)) isDragRef.current = true;
    return isDragRef.current;
  };

  const handleDragMove = (event: MouseEvent) => {
    if (target.isPlayheadHeld()) {
      // A take began under the drag: it is dropped.
      if (isDragRef.current) handleDragEnd(null);
      return;
    }
    if (!followsPointer(event)) return;
    if (isPlaying && automaticScrollRef.current) {
      // Also when the setting was switched on under a drag that had already
      // drawn a range: it is withdrawn.
      previewHandle.publish(null);
      return;
    }
    const moveTime = timeAt(dragElementRef.current, event.clientX);
    if (moveTime === null) return;
    const range = rangeTo(moveTime);

    if (isPlaying) {
      previewHandle.publish(isClickRange(range) ? null : range);
      return;
    }

    // Stopped. Also reached when playback stopped (or ended) under a drag
    // that began while it ran: from here it is an ordinary drag.
    previewHandle.publish(null);
    drawAtRest(range.start, range.end);
  };

  const handleDragEnd = (event: MouseEvent | null) => {
    setIsSelecting(false);
    previewHandle.publish(null);

    // The window lost focus mid-drag, or the view has left the page: there is
    // no release position.
    const endTime = event === null ? null : timeAt(dragElementRef.current, event.clientX);
    const isHeld = target.isPlayheadHeld();
    if (event === null || endTime === null || (isHeld && isDragRef.current)) {
      putBack();
      return;
    }
    if (isHeld) putBack();
    drawnRef.current = false;
    const range = rangeTo(endTime);
    // With the automatic scroll of a play a press is a seek, however far it went.
    const isSeek = isPlaying && automaticScrollRef.current;
    const isClick = isSeek || !followsPointer(event) || isClickRange(range);
    if (pressOffsetYRef.current !== null) {
      const clickedTime = isClick ? pressedTimeRef.current : null;
      onRelease?.({ offsetY: pressOffsetYRef.current, clickedTime });
    }
    if (isHeld) return;

    // Where the press landed: what a click seeks to.
    const pressTime = pressTimeRef.current;

    if (isClick) setSelection(pressTime, pressTime);
    else setSelection(range.start, range.end);
  };

  useWindowDrag(isSelecting, handleDragMove, handleDragEnd);

  return {
    isSelecting,
    handleMouseDown,
    handleRulerMouseDown,
    preview: previewHandle.source,
    automaticScrollRef,
  };
}
