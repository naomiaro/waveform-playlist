import { use, useMemo } from 'react';
import { WaveformViewInfoContext } from '../contexts/WaveformViewInfo';
import { useBeatsAndBars } from '../contexts/BeatsAndBars';
import type { RulerTick } from '../components/TimeScale';
import {
  MAX_CANVAS_WIDTH,
  beatStripeRanges,
  computeMusicalTicks,
  computeTimeTicks,
  songGrid,
  type BeatStripeRange,
} from '@waveform-playlist/core';

/** A tick as core returns it: drawn by TimeScale, labelled by SmartScale. */
export interface LabelledTick extends RulerTick {
  label?: string;
}

const NO_TICKS: ReadonlyArray<LabelledTick> = [];
const NO_STRIPES: ReadonlyArray<BeatStripeRange> = [];

/** The pixel range of chunk `i` on a timeline `widthX` pixels wide. */
function chunkRange(widthX: number, i: number) {
  return {
    startPixel: i * MAX_CANVAS_WIDTH,
    endPixel: Math.min(widthX, (i + 1) * MAX_CANVAS_WIDTH),
  };
}

/**
 * The view's zoom, and the song's grid while the beats scale is drawn (`null` in
 * time mode): the one place the ticks and the stripes take the beats from, so
 * they cannot drift apart.
 */
function useViewGrid() {
  const { samplesPerPixel, sampleRate } = use(WaveformViewInfoContext);
  const { scaleMode, musicalTime } = useBeatsAndBars();
  const beats = useMemo(
    () => (scaleMode === 'beats' ? songGrid(musicalTime, { sampleRate, samplesPerPixel }) : null),
    [scaleMode, musicalTime, sampleRate, samplesPerPixel]
  );
  return { beats, samplesPerPixel, sampleRate };
}

/**
 * The ticks of one chunk, from core, for the chunk's pixels only. The
 * function's identity is the cue to redraw, so it changes with the ticks
 * (width, zoom, rate, tempos and meters, scale mode, label width) and nothing
 * else. Shared by the ruler and the grid, so both draw the same pixels.
 */
export function useRulerChunkTicks(
  widthX: number,
  labelCharWidth: number
): {
  mode: 'beats' | 'temporal';
  chunkTicks: (chunkIndex: number) => ReadonlyArray<LabelledTick>;
} {
  const { beats, samplesPerPixel, sampleRate } = useViewGrid();

  const chunkTicks = useMemo<(chunkIndex: number) => ReadonlyArray<LabelledTick>>(() => {
    if (widthX === 0) return () => NO_TICKS;
    const range = (i: number) => chunkRange(widthX, i);
    if (beats) return (i) => computeMusicalTicks({ ...beats, ...range(i), labelCharWidth }).ticks;
    return (i) =>
      computeTimeTicks({
        samplesPerPixel,
        sampleRate,
        width: widthX,
        ...range(i),
        labelCharWidth,
      });
  }, [widthX, samplesPerPixel, sampleRate, beats, labelCharWidth]);

  return { mode: beats ? 'beats' : 'temporal', chunkTicks };
}

/**
 * The striped beats of one chunk (every other beat), at the pixels the ruler's
 * beats are drawn at. Empty in time mode. The identity changes with the same
 * inputs as the ticks.
 */
export function useBeatStripes(
  widthX: number
): (chunkIndex: number) => ReadonlyArray<BeatStripeRange> {
  const { beats } = useViewGrid();
  return useMemo(() => {
    if (widthX === 0 || !beats) return () => NO_STRIPES;
    return (i: number) => beatStripeRanges({ ...beats, ...chunkRange(widthX, i) });
  }, [widthX, beats]);
}
