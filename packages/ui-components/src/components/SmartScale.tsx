import React, { FunctionComponent, use, useMemo, type ReactNode } from 'react';
import styled from 'styled-components';
import { WaveformViewInfoContext } from '../contexts/WaveformViewInfo';
import { useBeatsAndBars } from '../contexts/BeatsAndBars';
import { StyledTimeScale } from './TimeScale';
import type { PrecomputedTickData } from './TimeScale';
import {
  PPQN,
  ticksToSamples,
  ticksPerBeat,
  ticksPerBar,
  samplesToPixels,
  secondsToPixels,
} from '@waveform-playlist/core';

/** Format ticks as a 1-indexed bar.beat label. Beat 1 shows bar number only (e.g., "3" not "3.1"). */
function ticksToBarBeatLabel(ticks: number, timeSignature: [number, number], ppqn = PPQN): string {
  const barTicks = ticksPerBar(timeSignature, ppqn);
  const beatTicks = ticksPerBeat(timeSignature, ppqn);
  const bar = Math.floor(ticks / barTicks) + 1;
  const beatInBar = Math.floor((ticks % barTicks) / beatTicks) + 1;
  if (beatInBar === 1) return `${bar}`;
  return `${bar}.${beatInBar}`;
}

export interface SmartScaleProps {
  /**
   * Length of the timeline the scale covers, in milliseconds. A prop and not a
   * field of `WaveformViewInfoContext` (#768): the length changes on every pointer
   * move of a trim at the end of the audio, and every channel and track
   * reads that context.
   */
  readonly durationMs: number;
  readonly renderTick?: (label: string, pixelPosition: number) => ReactNode;
}

const timeinfo = new Map([
  [700, { marker: 1000, bigStep: 500, smallStep: 100 }],
  [1500, { marker: 2000, bigStep: 1000, smallStep: 200 }],
  [2500, { marker: 2000, bigStep: 1000, smallStep: 500 }],
  [5000, { marker: 5000, bigStep: 1000, smallStep: 500 }],
  [10000, { marker: 10000, bigStep: 5000, smallStep: 1000 }],
  [12000, { marker: 15000, bigStep: 5000, smallStep: 1000 }],
  [Infinity, { marker: 30000, bigStep: 10000, smallStep: 5000 }],
]);

// A temporal ruler of more tick steps than this is empty (#1018): the ticks are
// built up front, and a million is over 27 hours at the finest step (100 ms).
const MAX_TICK_STEPS = 1_000_000;

export function getScaleInfo(samplesPerPixel: number) {
  const keys = timeinfo.keys();
  let config;

  for (const resolution of keys) {
    if (samplesPerPixel < resolution) {
      config = timeinfo.get(resolution);
      break;
    }
  }

  if (config === undefined) {
    config = { marker: 30000, bigStep: 10000, smallStep: 5000 };
  }
  return config;
}

function formatTime(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000);
  const s = seconds % 60;
  const m = (seconds - s) / 60;

  return `${m}:${String(s).padStart(2, '0')}`;
}

interface TimeStampProps {
  readonly $left: number;
}
const TimeStamp = styled.div.attrs<TimeStampProps>((props) => ({
  style: {
    left: `${props.$left + 4}px`, // Offset 4px to the right of the tick
  },
}))<TimeStampProps>`
  position: absolute;
  font-size: 0.75rem; /* Smaller font to prevent overflow */
  white-space: nowrap; /* Prevent text wrapping */
  color: ${(props) => props.theme.timeColor}; /* Use theme color instead of inheriting */
`;

interface TickLabel {
  /** Stable React key for the label element */
  id: string;
  pix: number;
  text: string;
  /** Which scale produced it; selects the default label element */
  mode: 'beats' | 'temporal';
}

interface TickLayout {
  widthX: number;
  canvasInfo: Map<number, number>;
  labels: TickLabel[];
}

export const SmartScale: FunctionComponent<SmartScaleProps> = ({
  durationMs: duration,
  renderTick,
}) => {
  const { samplesPerPixel, sampleRate, timeScaleHeight } = use(WaveformViewInfoContext);
  const beatsAndBars = useBeatsAndBars();

  // Pre-compute tick data for beats & bars mode using integer PPQN math.
  // This avoids millisecond-based modular arithmetic which breaks
  // with non-integer beat durations (e.g., 119 BPM → 504.20ms per beat).
  //
  // Tick positions and label text only. `renderTick` is not an input, so a
  // consumer passing an inline `renderTick` does not rebuild the tick map, and
  // the tick canvases (keyed on that map's identity) are not redrawn.
  const tickLayout = useMemo<TickLayout>(() => {
    const widthX = secondsToPixels(duration / 1000, samplesPerPixel, sampleRate);
    // A width that is not finite (an endless duration or sample rate, a zoom
    // of 0, a value that is not a number) is an empty scale: neither loop
    // below ends on `pix < Infinity`, nor does the chunk count in `TimeScale`.
    if (!Number.isFinite(widthX)) return { widthX: 0, canvasInfo: new Map(), labels: [] };

    if (beatsAndBars && beatsAndBars.scaleMode === 'beats') {
      const { bpm, timeSignature, ticksPerBar: tpBar, ticksPerBeat: tpBeat } = beatsAndBars;
      const canvasInfo = new Map<number, number>();
      const labels: TickLabel[] = [];

      // Total duration in PPQN ticks
      const durationSeconds = duration / 1000;
      const totalTicks = Math.ceil((durationSeconds * bpm * PPQN) / 60);

      // Compute pixel spacing to determine tick density at this zoom level.
      // We pick the finest granularity that keeps ticks >= MIN_TICK_PX apart.
      const pixelsPerBeat = ticksToSamples(tpBeat, bpm, sampleRate) / samplesPerPixel;
      const pixelsPerBar = ticksToSamples(tpBar, bpm, sampleRate) / samplesPerPixel;

      const MIN_TICK_PX = 10; // Minimum pixels between tick marks
      const MIN_LABEL_PX = 30; // Minimum pixels between labels

      // Find the tick step: beat, bar, or N bars
      let tickStep: number;
      if (pixelsPerBeat >= MIN_TICK_PX) {
        tickStep = tpBeat;
      } else if (pixelsPerBar >= MIN_TICK_PX) {
        tickStep = tpBar;
      } else {
        // Skip bars: find smallest multiplier that gives >= MIN_TICK_PX
        const barsPerTick = Math.ceil(MIN_TICK_PX / pixelsPerBar);
        tickStep = tpBar * barsPerTick;
      }

      // Find the label step: beat, bar, or N bars
      let labelStep: number;
      if (pixelsPerBeat >= MIN_LABEL_PX) {
        labelStep = tpBeat;
      } else if (pixelsPerBar >= MIN_LABEL_PX) {
        labelStep = tpBar;
      } else {
        const barsPerLabel = Math.ceil(MIN_LABEL_PX / pixelsPerBar);
        labelStep = tpBar * barsPerLabel;
      }

      for (let tick = 0; tick <= totalTicks; tick += tickStep) {
        const samples = ticksToSamples(tick, bpm, sampleRate);
        const pix = samplesToPixels(samples, samplesPerPixel);
        if (pix >= widthX) break;

        const isBarLine = tick % tpBar === 0;
        const isLabelTick = tick % labelStep === 0;

        // Tick height: bar lines full, labeled ticks half, unlabeled ticks 1/5
        const tickHeight = isBarLine
          ? timeScaleHeight
          : isLabelTick
            ? Math.floor(timeScaleHeight / 2)
            : Math.floor(timeScaleHeight / 5);
        canvasInfo.set(pix, tickHeight);

        if (isLabelTick) {
          labels.push({
            id: `bb-${tick}`,
            pix,
            text: ticksToBarBeatLabel(tick, timeSignature),
            mode: 'beats',
          });
        }
      }

      return { widthX, canvasInfo, labels };
    }

    // Temporal mode — iterate using timeinfo-based millisecond steps,
    // converting to pixel positions for the tick renderer.
    const config = getScaleInfo(samplesPerPixel);
    const { marker, bigStep, smallStep } = config;
    const canvasInfo = new Map<number, number>();
    const labels: TickLabel[] = [];

    // Each tick's pixel comes from its own time, in one division (#722): the
    // floor of samples / samplesPerPixel, as `Clip` draws a clip at that time.
    // With an integer zoom and an integer sample rate both operands are
    // integers, exact while each is below 2^53 (milliseconds times sample
    // rate reaches it after about 5.9 years at 48000 Hz), and then the floor
    // is exact. Adding a fractional pixel step per tick accumulated rounding
    // error at zooms that are not a power of two (48000 Hz, 1000 samples per
    // pixel: 0:02 at 95, not 96), and `(counter / 1000) * pixPerSec` rounds
    // twice (off at 1024 too).
    //
    // The loop also ends one step past the duration. A tick later than that
    // is past the width whenever a step is a pixel or more, so there the
    // bound changes nothing. When a step is less than a pixel (its samples
    // under the zoom: any zoom above five times the sample rate, and for
    // example at 8000 Hz also 4001 to 4999 and 8001 to 11999 per pixel)
    // the pixel alone hardly advances: the loop ran on through every time
    // that still fell into the last pixel, which set that pixel's height and
    // stacked their labels on it, and with a zoom or a rate far out of range
    // it ran for as many steps as the numbers allow. The step of slack keeps
    // a tick just past the end whose pixel is inside the rounded-up width.
    //
    // The loop still takes duration / step turns, so a finite but absurd
    // duration (1e300 s) would not return. Past MAX_TICK_STEPS the ruler is
    // empty, as it is for a width that is not finite.
    if (duration / smallStep > MAX_TICK_STEPS) return { widthX: 0, canvasInfo, labels };
    const lastCounter = duration + smallStep;
    for (let counter = 0; counter <= lastCounter; counter += smallStep) {
      const pix = Math.floor((counter * sampleRate) / (1000 * samplesPerPixel));
      // Written as `!(<)` so a NaN pixel ends the loop too.
      if (!(pix < widthX)) break;

      if (counter % marker === 0) {
        labels.push({
          id: `timestamp-${counter}`,
          pix,
          text: formatTime(counter),
          mode: 'temporal',
        });
        canvasInfo.set(pix, timeScaleHeight);
      } else if (counter % bigStep === 0) {
        canvasInfo.set(pix, Math.floor(timeScaleHeight / 2));
      } else if (counter % smallStep === 0) {
        canvasInfo.set(pix, Math.floor(timeScaleHeight / 5));
      }
    }

    return { widthX, canvasInfo, labels };
  }, [beatsAndBars, duration, samplesPerPixel, sampleRate, timeScaleHeight]);

  // Label elements. Rebuilt when `renderTick` changes; the tick map is not.
  const tickData = useMemo<PrecomputedTickData>(
    () => ({
      widthX: tickLayout.widthX,
      canvasInfo: tickLayout.canvasInfo,
      timeMarkersWithPositions: tickLayout.labels.map(({ id, pix, text, mode }) => ({
        pix,
        element: renderTick ? (
          <React.Fragment key={id}>{renderTick(text, pix)}</React.Fragment>
        ) : mode === 'beats' ? (
          <div
            key={id}
            style={{
              position: 'absolute',
              left: `${pix + 4}px`,
              fontSize: '0.75rem',
              whiteSpace: 'nowrap',
            }}
          >
            {text}
          </div>
        ) : (
          <TimeStamp key={id} $left={pix}>
            {text}
          </TimeStamp>
        ),
      })),
    }),
    [tickLayout, renderTick]
  );

  return <StyledTimeScale tickData={tickData} />;
};
