import { use, useMemo } from 'react';
import { WaveformViewInfoContext } from '../contexts/WaveformViewInfo';
import { useBeatsAndBars } from '../contexts/BeatsAndBars';
import type { RulerTick } from '../components/TimeScale';
import {
  MAX_CANVAS_WIDTH,
  PPQN,
  beatStripeRanges,
  computeMusicalTicks,
  computeTimeTicks,
  ticksToSamples,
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
 * How the beats ruler maps ticks to pixels: the one place the ticks and the
 * stripes take their meter, pixel rule and zoom from, so they cannot drift apart.
 */
function beatsPixelMapping(
  bpm: number,
  numerator: number,
  denominator: number,
  samplesPerPixel: number,
  sampleRate: number
) {
  return {
    meterEntries: [{ tick: 0, numerator, denominator }],
    // A tick is drawn at the pixel a clip starting at it is drawn at.
    pixelOf: (tick: number) => Math.floor(ticksToSamples(tick, bpm, sampleRate) / samplesPerPixel),
    ticksPerPixel: (samplesPerPixel * bpm * PPQN) / (60 * sampleRate),
  };
}

/**
 * The beat grid's inputs, read once: the tempo and meter of the beats scale,
 * or `null` in time mode and without a tempo.
 */
function useBeatsGrid() {
  const { samplesPerPixel, sampleRate } = use(WaveformViewInfoContext);
  const beatsAndBars = useBeatsAndBars();
  const beats = beatsAndBars?.scaleMode === 'beats' ? beatsAndBars : null;
  return {
    mode: beats ? ('beats' as const) : ('temporal' as const),
    bpm: beats?.bpm ?? 0,
    numerator: beats?.timeSignature[0] ?? 0,
    denominator: beats?.timeSignature[1] ?? 0,
    // A beats ruler without a tempo (a bpm or meter that breaks core's rules) draws no ticks.
    hasTempo: beats?.hasTempo ?? false,
    samplesPerPixel,
    sampleRate,
  };
}

/**
 * The ticks of one chunk, from core, for the chunk's pixels only. The
 * function's identity is the cue to redraw, so it changes with the ticks
 * (width, zoom, rate, meter, scale mode, label width) and nothing else.
 * Shared by the ruler and the grid, so both draw the same pixels.
 */
export function useRulerChunkTicks(
  widthX: number,
  labelCharWidth: number
): {
  mode: 'beats' | 'temporal';
  chunkTicks: (chunkIndex: number) => ReadonlyArray<LabelledTick>;
} {
  const { mode, bpm, numerator, denominator, hasTempo, samplesPerPixel, sampleRate } =
    useBeatsGrid();

  const chunkTicks = useMemo<(chunkIndex: number) => ReadonlyArray<LabelledTick>>(() => {
    if (widthX === 0) return () => NO_TICKS;
    const range = (i: number) => chunkRange(widthX, i);

    if (mode === 'beats') {
      if (!hasTempo) return () => NO_TICKS;
      const { meterEntries, pixelOf, ticksPerPixel } = beatsPixelMapping(
        bpm,
        numerator,
        denominator,
        samplesPerPixel,
        sampleRate
      );
      return (i) =>
        computeMusicalTicks({
          meterEntries,
          ticksPerPixel,
          ...range(i),
          ppqn: PPQN,
          pixelOf,
          labelCharWidth,
        }).ticks;
    }

    return (i) =>
      computeTimeTicks({
        samplesPerPixel,
        sampleRate,
        width: widthX,
        ...range(i),
        labelCharWidth,
      });
  }, [
    widthX,
    samplesPerPixel,
    sampleRate,
    mode,
    hasTempo,
    bpm,
    numerator,
    denominator,
    labelCharWidth,
  ]);

  return { mode, chunkTicks };
}

/**
 * The striped beats of one chunk (every other beat), at the pixels the ruler's
 * beats are drawn at. Empty in time mode and without a tempo. The identity
 * changes with the same inputs as the ticks.
 */
export function useBeatStripes(
  widthX: number
): (chunkIndex: number) => ReadonlyArray<BeatStripeRange> {
  const { mode, bpm, numerator, denominator, hasTempo, samplesPerPixel, sampleRate } =
    useBeatsGrid();

  return useMemo(() => {
    if (widthX === 0 || mode !== 'beats' || !hasTempo) return () => NO_STRIPES;
    const { meterEntries, pixelOf, ticksPerPixel } = beatsPixelMapping(
      bpm,
      numerator,
      denominator,
      samplesPerPixel,
      sampleRate
    );
    return (i: number) =>
      beatStripeRanges({
        meterEntries,
        ticksPerPixel,
        ppqn: PPQN,
        ...chunkRange(widthX, i),
        pixelOf,
      });
  }, [widthX, samplesPerPixel, sampleRate, mode, hasTempo, bpm, numerator, denominator]);
}
