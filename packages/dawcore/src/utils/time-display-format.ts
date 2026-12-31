/**
 * Time display formats for <daw-time-display> / <daw-time-format> and the
 * editor's `time-format` attribute. The three formats come from the
 * web-components-migration spec ("Element Registry": hh:mm:ss.sss | hh:mm:ss
 * | seconds).
 */

import { isPositiveFinite } from '@waveform-playlist/core';
export type TimeDisplayFormat = 'hh:mm:ss.sss' | 'hh:mm:ss' | 'seconds';

export const TIME_DISPLAY_FORMATS: readonly TimeDisplayFormat[] = [
  'hh:mm:ss.sss',
  'hh:mm:ss',
  'seconds',
];

export const DEFAULT_TIME_DISPLAY_FORMAT: TimeDisplayFormat = 'hh:mm:ss.sss';

export function isTimeDisplayFormat(value: unknown): value is TimeDisplayFormat {
  return TIME_DISPLAY_FORMATS.includes(value as TimeDisplayFormat);
}

/** The format `target` shows times in; the default for one that does not say. */
export function timeFormatOf(target: unknown): TimeDisplayFormat {
  const format = (target as { timeFormat?: unknown } | null)?.timeFormat;
  return isTimeDisplayFormat(format) ? format : DEFAULT_TIME_DISPLAY_FORMAT;
}

function clockFormat(totalSeconds: number, decimals: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const secsRem = totalSeconds % 60;
  // Truncate (not round) to prevent overflow across the minute boundary
  // (59.9999s -> 59.999, not 60.000). The epsilon compensates for binary
  // float representation (1.001 * 1000 === 1000.9999...; plain floor would
  // render it 1ms low); the Math.min clamp keeps the boundary guard airtight
  // for values the epsilon would otherwise push over (59.9999999...).
  let secs: string;
  if (decimals === 0) {
    secs = String(Math.min(Math.floor(secsRem + 1e-6), 59)).padStart(2, '0');
  } else {
    const factor = 10 ** decimals;
    const truncated = Math.min(Math.floor(secsRem * factor + 1e-6), 60 * factor - 1);
    secs = (truncated / factor).toFixed(decimals).padStart(decimals + 3, '0');
  }
  return String(hours).padStart(2, '0') + ':' + String(minutes).padStart(2, '0') + ':' + secs;
}

/** Format seconds for display. Non-finite or negative input renders as 0. */
export function formatDisplayTime(seconds: number, format: TimeDisplayFormat): string {
  const safe = isPositiveFinite(seconds) ? seconds : 0;
  switch (format) {
    case 'seconds':
      // 'seconds' rounds via toFixed; clock formats truncate. Rounding is safe here since no minute-boundary overflow can occur in plain seconds.
      return safe.toFixed(3);
    case 'hh:mm:ss':
      return clockFormat(safe, 0);
    case 'hh:mm:ss.sss':
    default:
      return clockFormat(safe, 3);
  }
}
