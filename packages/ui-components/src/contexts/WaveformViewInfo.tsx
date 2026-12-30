import { createContext, use } from 'react';
import {
  DEFAULT_BAR_GAP,
  DEFAULT_BAR_WIDTH,
  DEFAULT_PLAYHEAD_WIDTH,
  DEFAULT_SAMPLE_RATE,
  DEFAULT_SAMPLES_PER_PIXEL,
  DEFAULT_TIMESCALE_HEIGHT,
  DEFAULT_WAVE_HEIGHT,
  timeAxis,
  type TimelineAxis,
} from '@waveform-playlist/core';

/**
 * What the drawing primitives (`Track`, `SmartChannel`, `SmartScale`,
 * `TimeScale`) need from the view they are drawn in. The browser package's
 * roots publish it once per view; without one above, the defaults apply.
 */
export type WaveformViewInfo = {
  /**
   * Where times and beats are drawn: core's `timeAxis.create(…)` or `beatsAxis.create(…)`,
   * for the tempos of the song that is drawn (`MusicalTimeContext`). Keep the object
   * until the tempos, the zoom or the rate change.
   */
  axis: TimelineAxis;
  /** Height in pixels of one channel. Default: 100 */
  waveHeight: number;
  /** Height in pixels of the timescale strip; 0 when there is none. Default: 30 */
  timeScaleHeight: number;
  /** Width in pixels of waveform bars. Default: 1 */
  barWidth: number;
  /** Spacing in pixels between waveform bars. Default: 0 */
  barGap: number;
  /** Draw bars with pill-shaped rounded caps (radius barWidth/2). Default: false */
  roundedBars: boolean;
  /** Width in pixels of the playhead line. Default: 1. */
  progressBarWidth: number;
};

const DEFAULT_AXIS = timeAxis.create({
  tempos: [],
  sampleRate: DEFAULT_SAMPLE_RATE,
  samplesPerPixel: DEFAULT_SAMPLES_PER_PIXEL,
});

export const WaveformViewInfoContext = createContext<WaveformViewInfo>({
  axis: DEFAULT_AXIS,
  waveHeight: DEFAULT_WAVE_HEIGHT,
  timeScaleHeight: DEFAULT_TIMESCALE_HEIGHT,
  barWidth: DEFAULT_BAR_WIDTH,
  barGap: DEFAULT_BAR_GAP,
  roundedBars: false,
  progressBarWidth: DEFAULT_PLAYHEAD_WIDTH,
});

export const useWaveformViewInfo = () => use(WaveformViewInfoContext);
