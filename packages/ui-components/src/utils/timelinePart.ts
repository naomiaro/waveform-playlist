/**
 * Marks an element inside the tracks whose presses are the timeline's: a
 * press that starts on it reaches `WaveformFrame`'s `onTracksMouseDown` and
 * `onTracksClick`, as a press on the click overlay does. The clip header that
 * does not drag carries it (#1112): on `<daw-editor>` it is part of the
 * timeline too. Not exported from the package.
 */
export const TIMELINE_PART_ATTRIBUTE = 'data-timeline-part';

/** Whether a press that starts on `target` belongs to the timeline. */
export function startsOnTimelinePart(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(`[${TIMELINE_PART_ATTRIBUTE}]`) !== null;
}
