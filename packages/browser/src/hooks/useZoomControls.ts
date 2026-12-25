import {
  useState,
  useCallback,
  useLayoutEffect,
  useRef,
  startTransition,
  type RefObject,
} from 'react';
import type { EditorEngine } from '@waveform-playlist/engine';

/**
 * Where the zoom is in the levels. A place, not only a level: the levels are
 * the app's array, which may hold a level twice or in any order, and zoom
 * goes through it place by place (as the engine's own `zoomIn` / `zoomOut`
 * do).
 */
interface ZoomPlace {
  /** The levels `index` counts in. */
  levels: readonly number[];
  /** -1 when the level is not one of the levels. */
  index: number;
  samplesPerPixel: number;
}

/** The place's index in `levels`: its own while the levels are the same array, else the level's first. */
function indexIn(levels: readonly number[], place: ZoomPlace): number {
  return place.levels === levels ? place.index : levels.indexOf(place.samplesPerPixel);
}

/**
 * The place a zoom limit allows: the same one at or above `finestZoom`, else
 * the first coarser place that reaches it, or the coarsest when none does. A
 * level that is not one of the levels stays (no engine is built for it).
 */
function withinLimit(place: ZoomPlace, levels: readonly number[], finestZoom: number): ZoomPlace {
  if (!(place.samplesPerPixel < finestZoom)) return place;
  const from = indexIn(levels, place);
  if (from === -1) return place;
  const reaching = levels.findIndex((level, i) => i > from && level >= finestZoom);
  const index = reaching === -1 ? levels.length - 1 : reaching;
  if (index === from) return place;
  return { levels, index, samplesPerPixel: levels[index] };
}

export interface ZoomControls {
  samplesPerPixel: number;
  zoomIn: () => void;
  zoomOut: () => void;
  canZoomIn: boolean;
  canZoomOut: boolean;
}

export interface UseZoomControlsProps {
  engineRef: RefObject<EditorEngine | null>;
  /**
   * Where the zoom is kept outside render, holding the initial zoom. Made by
   * the caller, because a new engine is built with it and the engine's
   * lifetime is set up before this hook. Only this hook writes it.
   */
  samplesPerPixelRef: RefObject<number>;
  /** Samples per pixel; a lower index is a step in. The same array until its content changes. */
  zoomLevels: readonly number[];
  /** The finest zoom the clips have peaks for, 0 for no limit (`usePeakSources`). */
  finestZoom?: number;
}

/**
 * The zoom (samples per pixel). This hook owns it (#826): `zoomIn` and
 * `zoomOut` step through `zoomLevels` here, engine or not, one place at a
 * time, and hand the new level to the engine there is. A new engine is built
 * with the level in `samplesPerPixelRef`. Nothing is read back from an engine.
 *
 * `canZoomIn` and `canZoomOut` are computed from the place and the levels.
 * A level that is not one of `zoomLevels` has no step in either direction
 * (no engine is built for it either: the build fails and says so). When the
 * levels change, the place is the level's first in the new ones.
 *
 * With a `finestZoom`, zooming in stops there, and a zoom that is already finer
 * moves out to it, in the render that brings the limit, so that no clip is
 * drawn at a zoom it has no peaks for. The zoom stays when the limit goes
 * (`<daw-editor>`'s rule, #1262).
 *
 * samplesPerPixel updates use startTransition so React treats them as
 * non-urgent — during playback, animation RAF callbacks interleave
 * with the zoom re-render instead of being blocked.
 */
export function useZoomControls({
  engineRef,
  samplesPerPixelRef,
  zoomLevels,
  finestZoom = 0,
}: UseZoomControlsProps): ZoomControls {
  const [storedPlace, setPlace] = useState<ZoomPlace>(() => ({
    levels: zoomLevels,
    index: zoomLevels.indexOf(samplesPerPixelRef.current),
    samplesPerPixel: samplesPerPixelRef.current,
  }));
  // The place outside render: two steps in one batch each start from the last.
  const placeRef = useRef(storedPlace);
  // Read by a step, so that `zoomIn` and `zoomOut` stay the same functions when
  // the limit changes.
  const finestZoomRef = useRef(finestZoom);
  const place = withinLimit(storedPlace, zoomLevels, finestZoom);

  // The move the limit makes, stored before the paint. From the ref: a step
  // whose render has not come yet is moved too.
  useLayoutEffect(() => {
    finestZoomRef.current = finestZoom;
    const from = placeRef.current;
    const moved = withinLimit(from, zoomLevels, finestZoom);
    if (moved === from) return;
    console.warn(
      '[waveform-playlist] Zoom ' +
        from.samplesPerPixel +
        ' samples per pixel moved to ' +
        moved.samplesPerPixel +
        ': the finest zoom the peaks of every clip reach is ' +
        finestZoom
    );
    placeRef.current = moved;
    samplesPerPixelRef.current = moved.samplesPerPixel;
    setPlace(moved);
    engineRef.current?.setZoomLevel(moved.samplesPerPixel);
  }, [engineRef, samplesPerPixelRef, zoomLevels, finestZoom]);

  const step = useCallback(
    (by: -1 | 1) => {
      const from = indexIn(zoomLevels, placeRef.current);
      // A level that is not there has no step (-1 + 1 would be the first level).
      if (from === -1) return;
      const index = from + by;
      const next = zoomLevels[index];
      const finest = finestZoomRef.current;
      if (next === undefined || (by === -1 && next < finest)) return;
      const nextPlace = withinLimit(
        { levels: zoomLevels, index, samplesPerPixel: next },
        zoomLevels,
        finest
      );
      placeRef.current = nextPlace;
      samplesPerPixelRef.current = nextPlace.samplesPerPixel;
      startTransition(() => {
        setPlace(nextPlace);
      });
      engineRef.current?.setZoomLevel(nextPlace.samplesPerPixel);
    },
    [engineRef, samplesPerPixelRef, zoomLevels]
  );

  const zoomIn = useCallback(() => step(-1), [step]);
  const zoomOut = useCallback(() => step(1), [step]);

  const index = indexIn(zoomLevels, place);

  return {
    samplesPerPixel: place.samplesPerPixel,
    zoomIn,
    zoomOut,
    canZoomIn: index > 0 && zoomLevels[index - 1] >= finestZoom,
    canZoomOut: index !== -1 && index < zoomLevels.length - 1,
  };
}
