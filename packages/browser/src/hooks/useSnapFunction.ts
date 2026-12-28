import { useEffect, useMemo } from 'react';
import {
  beatOfUnits,
  beatUnits,
  isSnapTo,
  snapSample,
  snapTick,
  snapsInTicks,
  songGrid,
  timeRulerSteps,
  type AnnotationEdgeDragMove,
  type SampleSnapGrid,
  type SnapTo,
  shownValue,
} from '@waveform-playlist/core';
import { useBeatsAndBars, type BeatsAndBarsContextValue } from '@waveform-playlist/ui-components';
import { warnOnce } from '../components/partWarnings';
import { useAudioSettings, useZoom } from '../contexts/providerContexts';
import { useClipInteraction, type SnapFunction } from '../contexts/ClipInteractionContext';

/** The snap of an annotation edge. */
export type EdgeSnap = AnnotationEdgeDragMove['snap'];

interface Resolved {
  snap: SnapFunction | undefined;
  edge?: EdgeSnap;
  /** True for a value that is not a `SnapTo`: the app hears about it. */
  isUnknown: boolean;
}

const NO_SNAP: Resolved = { snap: undefined, isUnknown: false };

/** The grid of the view: its rate, its zoom, and the beats of the song. */
function viewGrid(
  { scaleMode, musicalTime }: BeatsAndBarsContextValue,
  sampleRate: number,
  samplesPerPixel: number
): SampleSnapGrid {
  return {
    ...songGrid(musicalTime, { sampleRate, samplesPerPixel }),
    scaleMode: scaleMode === 'beats' ? 'beats' : 'temporal',
    sampleRate,
    samplesPerPixel,
  };
}

/** True when `'smart'` has a step to snap to: the beats ruler always draws one. */
function smartHasStep({ scaleMode, sampleRate, samplesPerPixel }: SampleSnapGrid): boolean {
  return scaleMode === 'beats' || timeRulerSteps(sampleRate / samplesPerPixel, sampleRate) != null;
}

/** An app's own function, which counts in samples and can answer anything. */
function functionEdgeSnap(snap: SnapFunction, sampleRate: number): EdgeSnap {
  const seconds = (at: number) => {
    const snapped = snap(at * sampleRate) / sampleRate;
    return Number.isFinite(snapped) ? snapped : at;
  };
  return { seconds };
}

/**
 * An edge on the line itself, not on the nearest sample, as in `<daw-editor>`:
 * a musical value on the beats of a beat-based list, any other by the seconds.
 */
function gridEdgeSnap(value: SnapTo, grid: SampleSnapGrid): EdgeSnap {
  const { sampleRate, tempo, ticksPerPixel, axis } = grid;
  const seconds = (at: number) => snapSample(at * sampleRate, value, grid) / sampleRate;
  if (!tempo || ticksPerPixel === undefined || !snapsInTicks(value, grid.scaleMode)) {
    return { seconds };
  }
  const { meterEntries, ppqn } = tempo;
  const ticks = { meterEntries, ppqn, ticksPerPixel, axis };
  return { seconds, beat: (at) => beatOfUnits(snapTick(beatUnits(at), value, ticks)) };
}

function resolve(
  value: SnapTo | SnapFunction | null | undefined,
  beats: BeatsAndBarsContextValue,
  sampleRate: number,
  samplesPerPixel: number
): Resolved {
  if (typeof value === 'function') {
    return { snap: value, edge: functionEdgeSnap(value, sampleRate), isUnknown: false };
  }
  if (value == null || value === 'off') return NO_SNAP;
  if (!isSnapTo(value)) return { snap: undefined, isUnknown: true };
  const grid = viewGrid(beats, sampleRate, samplesPerPixel);
  if (value === 'smart' && !smartHasStep(grid)) return NO_SNAP;
  return {
    snap: (position) => Math.round(snapSample(position, value, grid)),
    edge: gridEdgeSnap(value, grid),
    isUnknown: false,
  };
}

/**
 * The snap a drag uses for a snap value, as `ClipInteractionProvider` builds
 * it: give it to `SnapToGridModifier` and `useClipDragHandlers` in a drag
 * setup of your own. A `SnapTo` value is resolved from the zoom, the sample
 * rate, the ruler that is drawn (`'smart'` follows it) and the tempos and time
 * signatures of the song (the musical values); a function is returned as it is.
 * `undefined` is no snap: `'off'`, `null`, `undefined`, a value that is not a
 * `SnapTo` (with a development warning), and `'smart'` where the time ruler
 * draws no step. The function changes only when one of its inputs
 * does. Works under either provider; throws outside one.
 */
export function useSnapFunction(
  value: SnapTo | SnapFunction | null | undefined
): SnapFunction | undefined {
  const { sampleRate } = useAudioSettings();
  const { samplesPerPixel } = useZoom();
  return useResolvedSnap(value, sampleRate, samplesPerPixel).snap;
}

/**
 * The snap of the view (`ClipInteractionOptions`) for the selection drag. The
 * rate and the zoom are the caller's, so it works outside a provider too.
 * Internal: not exported from the package.
 */
export function useViewSnap(sampleRate: number, samplesPerPixel: number): SnapFunction | undefined {
  return useResolvedSnap(useClipInteraction().snap, sampleRate, samplesPerPixel).snap;
}

/** The same for an annotation edge, in the unit of its list. */
export function useViewEdgeSnap(sampleRate: number, samplesPerPixel: number): EdgeSnap | undefined {
  return useResolvedSnap(useClipInteraction().snap, sampleRate, samplesPerPixel).edge;
}

function useResolvedSnap(
  value: SnapTo | SnapFunction | null | undefined,
  sampleRate: number,
  samplesPerPixel: number
): Resolved {
  const beats = useBeatsAndBars();
  const resolved = useMemo(
    () => resolve(value, beats, sampleRate, samplesPerPixel),
    [value, beats, sampleRate, samplesPerPixel]
  );

  const { isUnknown } = resolved;

  // Every caller warns: the clip drags, the selection and the annotation edges
  // of one page can read different ones. `warnOnce` prints it once.
  const shown = typeof value === 'function' ? '' : shownValue(value);
  useEffect(() => {
    if (!isUnknown) return;
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnOnce(
          `snap: ${shown} is not a snap value (core's SnapTo); snapping is off. A boolean snap was replaced by a SnapTo value: see the upgrade guide.`
        );
      }
    } catch {
      /* no process: production */
    }
  }, [isUnknown, shown]);

  return resolved;
}
