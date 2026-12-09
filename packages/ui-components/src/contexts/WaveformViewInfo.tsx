import { createContext, use } from 'react';
import {
  DEFAULT_BAR_GAP,
  DEFAULT_BAR_WIDTH,
  DEFAULT_SAMPLE_RATE,
  DEFAULT_SAMPLES_PER_PIXEL,
  DEFAULT_TIMESCALE_HEIGHT,
  DEFAULT_WAVE_HEIGHT,
} from '@waveform-playlist/core';

/**
 * What the drawing primitives (`Track`, `SmartChannel`, `SmartScale`,
 * `TimeScale`) need from the view they are drawn in. The browser package's
 * roots publish it once per view; without one above, the defaults apply.
 */
export type WaveformViewInfo = {
  sampleRate: number;
  samplesPerPixel: number;
  /** Height in pixels of one channel. Default: 80 */
  waveHeight: number;
  /** Height in pixels of the timescale strip; 0 when there is none. Default: 30 */
  timeScaleHeight: number;
  /** Width in pixels of waveform bars. Default: 1 */
  barWidth: number;
  /** Spacing in pixels between waveform bars. Default: 0 */
  barGap: number;
  /** Draw bars with pill-shaped rounded caps (radius barWidth/2). Default: false */
  roundedBars: boolean;
  /** Width in pixels of the playhead line. Default: barWidth + barGap, at least 1. */
  progressBarWidth: number;
};

export const WaveformViewInfoContext = createContext<WaveformViewInfo>({
  sampleRate: DEFAULT_SAMPLE_RATE,
  samplesPerPixel: DEFAULT_SAMPLES_PER_PIXEL,
  waveHeight: DEFAULT_WAVE_HEIGHT,
  timeScaleHeight: DEFAULT_TIMESCALE_HEIGHT,
  barWidth: DEFAULT_BAR_WIDTH,
  barGap: DEFAULT_BAR_GAP,
  roundedBars: false,
  progressBarWidth: DEFAULT_BAR_WIDTH + DEFAULT_BAR_GAP,
});

export const useWaveformViewInfo = () => use(WaveformViewInfoContext);
