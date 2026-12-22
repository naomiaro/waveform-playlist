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
import { createValueSource, isClickRange, type ValueSource } from '@waveform-playlist/core';
import {
  useIsPlaying,
  usePlaybackControls,
  useDisplaySettings,
} from '../contexts/providerContexts';
import { SelectionDragContext } from './useSelectionDragTarget';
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
   * Called for every primary-button press, before the drag begins, with the
   * time under the pointer, the pointer's offset from the top of the pressed
   * element, and whether playback is running.
   */
  onPress?: (press: { time: number; offsetY: number; isPlaying: boolean }) => void;
}

export interface SelectionDrag {
  /** True from the press to the release. */
  isSelecting: boolean;
  /** For the `mousedown` of the element the drag starts on (the click overlay). */
  handleMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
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
 * The selection drag of a waveform view, the same under either provider.
 *
 * **While playback is stopped** the selection follows the pointer: the press
 * collapses it at the pressed time and every move shows the ordered range from
 * the press to the pointer, with the cursor at its start. That is drawing only
 * (`SelectionDragContext`): the release sets the range (or, for a click, a
 * range shorter than 0.1 s, the pressed time) with `setSelection`, and only
 * then does a play that is waiting move.
 *
 * **While playback is running nothing is committed before the release.**
 * `setSelection` restarts a running play, so writing the selection on the
 * press and on each move would restart playback under the pointer; until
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
 * clamp to its ends. A drag that ends with no release (the window lost focus,
 * the `mouseup` was lost, the view left the page) changes nothing, as in
 * `<daw-editor>`: a preview is dropped, and while stopped the selection and the
 * cursor are put back (`SelectionDragContext`); a paused or waiting play was
 * never touched.
 *
 * **While a take runs** the playhead cannot be moved (#1294): a press starts no
 * drag, and a drag the take began under is dropped.
 *
 * A press made while playing whose release comes after playback has stopped
 * follows the stopped rules at the release: a click collapses the selection at
 * the press, a range becomes the selection, unplayed.
 */
export function useSelectionDrag({
  samplesPerPixel,
  sampleRate,
  onPress,
}: UseSelectionDragOptions): SelectionDrag {
  const { isPlaying } = useIsPlaying();
  const { setSelection } = usePlaybackControls();
  const target = use(SelectionDragContext);
  if (target === null) throw new Error('useSelectionDrag: not under a provider');
  const [isSelecting, setIsSelecting] = useState(false);
  // Kept current by <AutomaticScrollFlag>, read only inside the handlers.
  const automaticScrollRef = useRef(false);

  const previewHandle = useMemo(() => createValueSource<SelectionRange | null>(null), []);
  // The time under the pointer where the drag began.
  const pressTimeRef = useRef(0);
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

  const timeAt = (clientX: number): number | null => {
    const element = dragElementRef.current;
    const x = element ? clampedOffsetX(element, clientX) : null;
    return x === null ? null : (x * samplesPerPixel) / sampleRate;
  };

  /** From where the press landed to `time`, in order. The anchor is the press,
   *  never the selection's start: that stops being the anchor as soon as the
   *  pointer passes to the left of it (#733). */
  const rangeTo = (time: number): SelectionRange => ({
    start: Math.min(pressTimeRef.current, time),
    end: Math.max(pressTimeRef.current, time),
  });

  const handleMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    // Primary button only: a right-click opens the context menu and its
    // release may never be delivered.
    if (event.button !== 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    // Never before the start of the timeline, whatever the event says.
    const time = Math.max(0, ((event.clientX - rect.left) * samplesPerPixel) / sampleRate);

    onPress?.({ time, offsetY: event.clientY - rect.top, isPlaying });

    // A drag whose end never reached the page is over.
    putBack();
    if (target.isPlayheadHeld()) return;
    pressTimeRef.current = time;
    dragElementRef.current = event.currentTarget;
    setIsSelecting(true);
    if (!isPlaying) drawAtRest(time, time);
  };

  const handleDragMove = (event: MouseEvent) => {
    // A take began under the drag.
    if (target.isPlayheadHeld()) {
      previewHandle.publish(null);
      putBack();
      return;
    }
    if (isPlaying && automaticScrollRef.current) {
      // Also when the setting was switched on under a drag that had already
      // drawn a range: it is withdrawn.
      previewHandle.publish(null);
      return;
    }
    const moveTime = timeAt(event.clientX);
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
    const endTime = event === null ? null : timeAt(event.clientX);
    if (endTime === null || target.isPlayheadHeld()) {
      putBack();
      return;
    }
    drawnRef.current = false;

    // Where the press landed: what a click seeks to.
    const pressTime = pressTimeRef.current;

    if (isPlaying && automaticScrollRef.current) {
      setSelection(pressTime, pressTime);
      return;
    }

    const range = rangeTo(endTime);
    if (isClickRange(range)) setSelection(pressTime, pressTime);
    else setSelection(range.start, range.end);
  };

  useWindowDrag(isSelecting, handleDragMove, handleDragEnd);

  return { isSelecting, handleMouseDown, preview: previewHandle.source, automaticScrollRef };
}
