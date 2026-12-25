/**
 * Given peaks at a zoom they do not reach (#1262): the clip is blank there,
 * its rows kept, and the page is told once per file or `waveformData`.
 */
import type WaveformData from 'waveform-data';
import { finestZoomOfPeaks } from '@waveform-playlist/core';
import type { PeakData } from '@waveform-playlist/core';

/** The peaks of a blank clip. Its rows come from core's `drawnRows`. */
export const BLANK_PEAKS: PeakData = { length: 0, data: [], bits: 16 };

const warned = new WeakSet<WaveformData>();

export function warnCoarsePeaks(data: WaveformData, viewRate: number, clipId: string): void {
  if (warned.has(data)) return;
  warned.add(data);
  console.warn(
    '[dawcore] Clip "' +
      clipId +
      '" is blank at zooms finer than ' +
      finestZoomOfPeaks(data.scale, viewRate, data.sample_rate) +
      ' samples per pixel, where its pre-computed peaks end. Give it finer peaks, or set ' +
      "regenerate-peaks to draw closer zooms from the clip's audio"
  );
}
