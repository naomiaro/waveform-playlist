import { useEffect, useMemo } from 'react';
import {
  PPQN,
  beatRulerSteps,
  constantTempo,
  isMusicalSnap,
  isSnapTo,
  snapSample,
  snapTick,
  snapsInTicks,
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

/** Why a value gives no snap, when the app should hear about it. */
type Problem = 'unknown' | 'no-tempo';

/** The snap of an annotation edge, for ticks of `ppqn` to the beat where the list is in ticks. */
export type EdgeSnap = (ppqn?: number) => AnnotationEdgeDragMove['snap'];

interface Resolved {
  snap: SnapFunction | undefined;
  edge?: EdgeSnap;
  problem: Problem | null;
}

const NO_SNAP: Resolved = { snap: undefined, problem: null };

/** The grid of the view: its rate, its zoom, and the beats provider's tempo. */
function viewGrid(
  beats: BeatsAndBarsContextValue | null,
  sampleRate: number,
  samplesPerPixel: number
): SampleSnapGrid {
  if (beats == null) return { scaleMode: 'temporal', sampleRate, samplesPerPixel };
  return {
    scaleMode: beats.scaleMode === 'beats' ? 'beats' : 'temporal',
    sampleRate,
    samplesPerPixel,
    ticksPerPixel: (samplesPerPixel * beats.bpm * PPQN) / (60 * sampleRate),
    tempo: constantTempo(beats.bpm, beats.timeSignature),
  };
}

/** True when `'smart'` has a step to snap to: the ruler drawn draws one. */
function smartHasStep(grid: SampleSnapGrid, beats: BeatsAndBarsContextValue | null): boolean {
  if (grid.scaleMode === 'beats' && beats != null && grid.ticksPerPixel != null) {
    return beatRulerSteps(beats.ticksPerBeat / grid.ticksPerPixel, beats.timeSignature[0]) != null;
  }
  return timeRulerSteps(grid.sampleRate / grid.samplesPerPixel, grid.sampleRate) != null;
}

/** An app's own function, which counts in samples and can answer anything. */
function functionEdgeSnap(snap: SnapFunction, sampleRate: number): EdgeSnap {
  const seconds = (at: number) => {
    const snapped = snap(at * sampleRate) / sampleRate;
    return Number.isFinite(snapped) ? snapped : at;
  };
  return () => ({ seconds });
}

/**
 * An edge on the line itself, not on the nearest sample, as in `<daw-editor>`:
 * a musical value on the ticks of a tick-based list, any other by the seconds.
 */
function gridEdgeSnap(
  value: SnapTo,
  grid: SampleSnapGrid,
  beats: BeatsAndBarsContextValue | null
): EdgeSnap {
  const { sampleRate, samplesPerPixel, tempo } = grid;
  const seconds = (at: number) => snapSample(at * sampleRate, value, grid) / sampleRate;
  return (ppqn) => {
    if (ppqn === undefined || !tempo || !beats || !snapsInTicks(value, grid.scaleMode)) {
      return { seconds };
    }
    const ticksPerPixel = (samplesPerPixel * beats.bpm * ppqn) / (60 * sampleRate);
    const ticks = { meterEntries: tempo.meterEntries, ppqn, ticksPerPixel };
    return { seconds, tick: (at) => snapTick(at, value, ticks) };
  };
}

function resolve(
  value: SnapTo | SnapFunction | null | undefined,
  beats: BeatsAndBarsContextValue | null,
  sampleRate: number,
  samplesPerPixel: number
): Resolved {
  if (typeof value === 'function') {
    return { snap: value, edge: functionEdgeSnap(value, sampleRate), problem: null };
  }
  if (value == null || value === 'off') return NO_SNAP;
  if (!isSnapTo(value)) return { snap: undefined, problem: 'unknown' };
  if (isMusicalSnap(value) && beats == null) return { snap: undefined, problem: 'no-tempo' };
  // A provider without a tempo (its bpm or meter breaks core's rules) warns
  // itself: a musical value has no grid, nor has 'smart' over the beats ruler.
  if (beats != null && !beats.hasTempo) {
    if (isMusicalSnap(value)) return NO_SNAP;
    if (value === 'smart' && beats.scaleMode === 'beats') return NO_SNAP;
  }
  const grid = viewGrid(beats, sampleRate, samplesPerPixel);
  if (value === 'smart' && !smartHasStep(grid, beats)) return NO_SNAP;
  return {
    snap: (position) => Math.round(snapSample(position, value, grid)),
    edge: gridEdgeSnap(value, grid, beats),
    problem: null,
  };
}

/**
 * The snap a drag uses for a snap value, as `ClipInteractionProvider` builds
 * it: give it to `SnapToGridModifier` and `useClipDragHandlers` in a drag
 * setup of your own. A `SnapTo` value is resolved from the zoom, the sample
 * rate and, when there is one, the `BeatsAndBarsProvider` (its tempo for the
 * musical values, its scale mode for `'smart'`); a function is returned as it
 * is. `undefined` is no snap: `'off'`, `null`, `undefined`, a value that is not
 * a `SnapTo` (with a development warning), a musical value without a
 * `BeatsAndBarsProvider` above the caller (with a development warning) or
 * under one without a tempo (`hasTempo` false; the provider warns), and
 * `'smart'` where the ruler drawn has no step. The function changes only when one of its inputs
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

  const { problem } = resolved;

  // Every caller warns: only the one that reads a value can tell that it does
  // not work there, and the clip drags, the selection and the annotation edges
  // of one page can read different ones. `warnOnce` prints it once.
  const shown = typeof value === 'function' ? '' : shownValue(value);
  useEffect(() => {
    if (problem == null) return;
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnOnce(
          problem === 'unknown'
            ? `snap: ${shown} is not a snap value (core's SnapTo); snapping is off. A boolean snap was replaced by a SnapTo value: see the upgrade guide.`
            : `snap: ${shown} is a musical snap value and needs a BeatsAndBarsProvider for its tempo, above the ClipInteractionProvider and the view (or the useSnapFunction caller); snapping is off.`
        );
      }
    } catch {
      /* no process: production */
    }
  }, [problem, shown]);

  return resolved;
}
