import { formatTime } from './time-format';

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
  for (const [resolution, config] of timeinfo) {
    if (samplesPerPixel < resolution) {
      return config;
    }
  }
  return { marker: 30000, bigStep: 10000, smallStep: 5000 };
}

export interface TickData {
  /** Map of pixel position → tick height */
  canvasInfo: Map<number, number>;
  /** Labeled ticks with pixel positions */
  labels: Array<{ pix: number; text: string }>;
  /** Total width in pixels */
  widthX: number;
}

/**
 * Compute temporal tick data for a ruler.
 *
 * Pure function — no DOM dependencies.
 */
export function computeTemporalTicks(
  samplesPerPixel: number,
  sampleRate: number,
  duration: number,
  rulerHeight: number
): TickData {
  const widthX = Math.ceil((duration * sampleRate) / samplesPerPixel);
  const canvasInfo = new Map<number, number>();
  const labels: Array<{ pix: number; text: string }> = [];
  // A width that is not finite (an endless duration or sample rate, a zoom of
  // 0, a value that is not a number) is an empty ruler: `pix < Infinity`
  // below never ends.
  if (!Number.isFinite(widthX)) return { widthX: 0, canvasInfo, labels };

  const config = getScaleInfo(samplesPerPixel);
  const { marker, bigStep, smallStep } = config;

  // Each tick's pixel comes from its own time (an integer counter in
  // milliseconds), in one division (#722): the floor of
  // samples / samplesPerPixel, as the editor draws a clip at that time. With
  // an integer zoom and an integer sample rate both operands are integers,
  // exact while each is below 2^53 (milliseconds times sample rate reaches it
  // after about 5.9 years at 48000 Hz), and then the floor is exact.
  // `(counter / 1000) * pixPerSec` rounds twice and put some ticks one pixel
  // early, also at the default 1024 samples per pixel.
  //
  // The loop also ends one step past the duration. A tick later than that is
  // past the width whenever a step is a pixel or more, so there the bound
  // changes nothing. When a step is less than a pixel (its samples under
  // the zoom: any zoom above five times the sample rate, and for example at
  // 8000 Hz also 4001 to 4999 and 8001 to 11999 samples per pixel) the
  // pixel alone hardly advances: the loop ran on through every time that
  // still fell into the last pixel, which set that pixel's height and stacked
  // their labels on it, and with a zoom or a rate far out of range it ran for
  // as many steps as the numbers allow. One step of slack keeps the tick at
  // the end itself, whatever `duration * 1000` rounds to.
  //
  // The loop still takes duration / step turns, so a finite but absurd
  // duration (1e300 s) would not return. Past MAX_TICK_STEPS the ruler is
  // empty, as it is for a width that is not finite.
  if ((duration * 1000) / smallStep > MAX_TICK_STEPS) return { widthX: 0, canvasInfo, labels };
  const lastCounter = duration * 1000 + smallStep;
  for (let counter = 0; counter <= lastCounter; counter += smallStep) {
    const pix = Math.floor((counter * sampleRate) / (1000 * samplesPerPixel));
    // Written as `!(<)` so a NaN pixel ends the loop too.
    if (!(pix < widthX)) break;

    if (counter % marker === 0) {
      canvasInfo.set(pix, rulerHeight);
      labels.push({ pix, text: formatTime(counter) });
    } else if (counter % bigStep === 0) {
      canvasInfo.set(pix, Math.floor(rulerHeight / 2));
    } else if (counter % smallStep === 0) {
      canvasInfo.set(pix, Math.floor(rulerHeight / 5));
    }
  }

  return { widthX, canvasInfo, labels };
}
