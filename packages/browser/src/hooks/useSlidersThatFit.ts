import { useLayoutEffect, useRef, useState } from 'react';
import { MIN_TARGET_SIZE, trackSliderMinHeights } from '@waveform-playlist/core';

interface SlidersThatFit {
  readonly volume: boolean;
  readonly pan: boolean;
}

const BOTH: SlidersThatFit = { volume: true, pan: true };

/** The panel's 1 px border, above and below. */
const BORDERS = 2;

/**
 * The panel's height, its border counted as 1 px. A browser zoomed out draws
 * that border thicker than 1 CSS px, up to twice (a zoom of 50 %), and the
 * row with the name gives up the difference. A border the app made thicker
 * than that takes its height from the rows.
 */
const heightOf = (panel: HTMLElement) =>
  Math.min(panel.offsetHeight, panel.clientHeight + 2 * BORDERS);

const hasFocus = (element: HTMLElement | null) =>
  element !== null &&
  element.contains((element.getRootNode() as Document | ShadowRoot).activeElement);

/**
 * Which sliders the default control panel has room for, by core's
 * `trackSliderMinHeights` (the rule of `<daw-editor>`'s strip). The other
 * rows are measured, since they are not fixed here: the buttons grow with
 * the text size and the app's children have any height. The row with the
 * name counts as one target, the height of the track menu in it.
 *
 * A slider that has the focus stays until the focus leaves it, as in the
 * strip: taking it away would drop the focus to the page's body.
 *
 * Nothing it measures depends on the sliders, so leaving one out does not
 * change the answer. A panel that is not laid out (a hidden view) keeps the
 * last answer.
 */
export function useSlidersThatFit(hasChildren: boolean) {
  const panelRef = useRef<HTMLDivElement>(null);
  const buttonsRef = useRef<HTMLDivElement>(null);
  const volumeRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<HTMLDivElement>(null);
  const childrenRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(BOTH);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const rows = [buttonsRef.current, childrenRef.current].filter((row) => row !== null);
    const measure = () => {
      if (panel.offsetHeight === 0) return;
      const height = heightOf(panel);
      const otherRows = rows.reduce((sum, row) => sum + row.offsetHeight, MIN_TARGET_SIZE);
      const min = trackSliderMinHeights(otherRows);
      const volume = height >= min.volume || hasFocus(volumeRef.current);
      const pan = height >= min.pan || hasFocus(panRef.current);
      setFit((last) => (last.volume === volume && last.pan === pan ? last : { volume, pan }));
    };
    measure();

    // After the event: during it nothing has the focus yet, also when it
    // moves from one slider to the other.
    let frame = 0;
    const onFocusOut = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    panel.addEventListener('focusout', onFocusOut);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    for (const element of [panel, ...rows]) observer?.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      panel.removeEventListener('focusout', onFocusOut);
      observer?.disconnect();
    };
  }, [hasChildren]);

  return { fit, panelRef, buttonsRef, volumeRef, panRef, childrenRef };
}
