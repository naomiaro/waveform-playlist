import { useEffect, useMemo, useRef } from 'react';
import {
  PPQN,
  beatRulerSteps,
  constantTempo,
  isMusicalSnap,
  isSnapTo,
  snapSample,
  timeRulerSteps,
  type SampleSnapGrid,
  type SnapTo,
  shownValue,
} from '@waveform-playlist/core';
import { useBeatsAndBars, type BeatsAndBarsContextValue } from '@waveform-playlist/ui-components';
import { useAudioSettings, useZoom } from '../contexts/providerContexts';
import { useClipInteraction, type SnapFunction } from '../contexts/ClipInteractionContext';

/** Why a value gives no snap, when the app should hear about it. */
type Problem = 'unknown' | 'no-tempo';

interface Resolved {
  snap: SnapFunction | undefined;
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

function resolve(
  value: SnapTo | SnapFunction | null | undefined,
  beats: BeatsAndBarsContextValue | null,
  sampleRate: number,
  samplesPerPixel: number
): Resolved {
  if (typeof value === 'function') return { snap: value, problem: null };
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
  return { snap: (position) => Math.round(snapSample(position, value, grid)), problem: null };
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
  return useResolvedSnap(value, true);
}

/**
 * The snap of the view (`ClipInteractionOptions`) for the drags the view wires
 * itself: the selection drag and the annotation edges. Quiet where clips can
 * be dragged: whoever wired that drag resolves the same value and warns.
 * Internal: not exported from the package.
 */
export function useViewSnap({ warns }: { warns: boolean }): SnapFunction | undefined {
  const { snap, enabled } = useClipInteraction();
  return useResolvedSnap(snap, warns && !enabled);
}

function useResolvedSnap(
  value: SnapTo | SnapFunction | null | undefined,
  warns: boolean
): SnapFunction | undefined {
  const { sampleRate } = useAudioSettings();
  const { samplesPerPixel } = useZoom();
  const beats = useBeatsAndBars();
  const resolved = useMemo(
    () => resolve(value, beats, sampleRate, samplesPerPixel),
    [value, beats, sampleRate, samplesPerPixel]
  );

  // One warning per value and problem for this caller (the set survives
  // StrictMode's second run of the effect).
  const warned = useRef(new Set<string>());
  const { problem } = resolved;
  const shown = typeof value === 'function' ? '' : shownValue(value);
  useEffect(() => {
    if (problem == null || !warns) return;
    const key = `${problem}:${shown}`;
    if (warned.current.has(key)) return;
    warned.current.add(key);
    try {
      if (process.env.NODE_ENV !== 'production') {
        console.warn(
          problem === 'unknown'
            ? `useSnapFunction: ${shown} is not a snap value (core's SnapTo); snapping is off. A boolean snap was replaced by a SnapTo value: see the upgrade guide.`
            : `useSnapFunction: ${shown} is a musical snap value and needs a BeatsAndBarsProvider for its tempo, above the ClipInteractionProvider (or the useSnapFunction caller); snapping is off.`
        );
      }
    } catch {
      /* no process: production */
    }
  }, [problem, shown, warns]);

  return resolved.snap;
}
