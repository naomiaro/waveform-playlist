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
 * that border thicker than 1 CSS px, up to twice (a zoom of 50 %), which is
 * no reason to leave a slider out. A border the app made thicker
 * than that takes its height from the rows.
 */
const heightOf = (panel: HTMLElement) =>
  Math.min(panel.offsetHeight, panel.clientHeight + 2 * BORDERS);

const hasFocus = (element: HTMLElement) =>
  element.contains((element.getRootNode() as Document | ShadowRoot).activeElement);

/**
 * Which sliders the default control panel has room for, by core's
 * `trackSliderMinHeights` (the rule of `<daw-editor>`'s strip). The other
 * rows are measured, since they are not fixed here: the buttons grow with
 * the text size and the app's children have any height. The row with the
 * name counts as one target, the height of the track menu in it.
 *
 * A slider that has the focus, or is being dragged, stays until that ends,
 * as in the strip: taking it away would drop the focus to the page's body, or
 * end the drag.
 *
 * Nothing it measures depends on the sliders, so leaving one out does not
 * change the answer. A panel that is not laid out (a hidden view) keeps the
 * last answer.
 */
export function useSlidersThatFit() {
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
    // Where each press in the panel that is not released yet began, by pointer
    // (a second finger is one of its own). Not read from the focus or
    // `:active`: WebKit gives a pressed range input no focus, and ends its
    // `:active` when the page moves under the pointer.
    const presses = new Map<number, Node>();
    const inUse = (slider: HTMLElement | null) =>
      slider !== null &&
      (hasFocus(slider) || [...presses.values()].some((node) => slider.contains(node)));
    const measure = () => {
      if (panel.offsetHeight === 0) return;
      const height = heightOf(panel);
      const otherRows = rows.reduce((sum, row) => sum + row.offsetHeight, MIN_TARGET_SIZE);
      const min = trackSliderMinHeights(otherRows);
      const volume = height >= min.volume || inUse(volumeRef.current);
      const pan = height >= min.pan || inUse(panRef.current);
      setFit((last) => (last.volume === volume && last.pan === pan ? last : { volume, pan }));
    };
    measure();

    const listeners = new AbortController();
    const { signal } = listeners;
    // Not between a press and its click, which would miss a control that moved:
    // a mouse takes the focus away while it is held, a tap after its release,
    // in the task that ends with the click.
    const measureAfterClick = () =>
      requestAnimationFrame(() => {
        if (presses.size === 0) measure();
      });
    panel.addEventListener('focusout', measureAfterClick, { signal });
    const onPointerDown = (event: PointerEvent) => {
      // A release can be lost: a new first finger or mouse press means that the
      // presses before it are over.
      if (event.isPrimary) presses.clear();
      presses.set(event.pointerId, event.target as Node);
    };
    const onPointerEnd = (event: PointerEvent) => {
      if (presses.delete(event.pointerId)) measureAfterClick();
    };
    panel.addEventListener('pointerdown', onPointerDown, { signal });
    // A drag can end anywhere on the page, and the page can stop its event.
    for (const end of ['pointerup', 'pointercancel'] as const) {
      panel.ownerDocument.addEventListener(end, onPointerEnd, { signal, capture: true });
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    for (const element of [panel, ...rows]) observer?.observe(element);
    return () => {
      listeners.abort();
      observer?.disconnect();
    };
  }, []);

  return { fit, panelRef, buttonsRef, volumeRef, panRef, childrenRef };
}
