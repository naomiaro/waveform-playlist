import { html, nothing } from 'lit';
import type { TemplateResult } from 'lit';
import { clipFadeLengths, clipFadePixelWidths, fadeCurvePaths } from '@waveform-playlist/core';
import type { Fade } from '@waveform-playlist/core';

/**
 * A clip's fade drawings (`<daw-editor fades>`, #1267): one `<svg>` per fade
 * inside the clip's `.clip-container`, the counterpart of React's
 * `FadeOverlay`. The fade-in is anchored to the clip's left edge, the
 * fade-out to its right edge, so the trim preview, which rewrites the
 * container's left and width, keeps each on its edge; the preview sets the
 * widths of a trim shorter than the fades (`previewClipFades`).
 *
 * Each draws a see-through fill above the fade curve and a 1 px line along
 * it: the path data is core's `fadeCurvePaths`; the widths are core's
 * `clipFadePixelWidths` in time mode (the widths React draws), else the
 * ticks of each fade's ends at its `clipFadeLengths` length (the lengths the
 * players play: fades that together run longer than the clip are
 * shortened). Colours, and the forced colours rule, are in the editor's
 * stylesheet (`clipStyles`).
 */

/** The y extent of the path data; the `<svg>` stretches it to its height. */
const FADE_PATH_HEIGHT = 100;

/** How the editor turns timeline seconds into pixels (the `ClipPointerHost` fields). */
export interface FadePixelScale {
  readonly scaleMode: 'temporal' | 'beats';
  readonly ticksPerPixel: number;
  readonly effectiveSampleRate: number;
  readonly renderSamplesPerPixel: number;
  readonly _secondsToTicks: (seconds: number) => number;
}

/** What a clip's fades are drawn from. */
export interface ClipFadeSource {
  /** The clip's start on the timeline, in seconds. */
  readonly start: number;
  /** The clip's length, in seconds. */
  readonly duration: number;
  readonly fadeIn?: Fade | null;
  readonly fadeOut?: Fade | null;
  /** The clip's gain: an exponential fade's shape depends on it. */
  readonly gain?: number;
}

/**
 * In beats mode, the drawn width in pixels of the time from `from` to `to`
 * (seconds): the difference of the two edges' rounded tick pixels, as the
 * editor places a clip.
 */
function beatsPixelsBetween(scale: FadePixelScale, from: number, to: number): number {
  const left = Math.round(scale._secondsToTicks(from) / scale.ticksPerPixel);
  return Math.round(scale._secondsToTicks(to) / scale.ticksPerPixel) - left;
}

/**
 * In beats mode, where a tempo that changes inside a fade spreads its time
 * unevenly over the pixels: the x of `fraction` of the fade's time, from the
 * ticks, held to the drawn width.
 */
function beatsXAt(
  scale: FadePixelScale,
  from: number,
  to: number,
  width: number
): ((fraction: number) => number) | undefined {
  if (scale.scaleMode !== 'beats') return undefined;
  const first = scale._secondsToTicks(from);
  const span = scale._secondsToTicks(to) - first;
  if (!(span > 0)) return undefined;
  return (fraction) =>
    ((scale._secondsToTicks(from + fraction * (to - from)) - first) / span) * width;
}

/**
 * The drawn widths of the clip's fades, at the lengths they play at: in time
 * mode core's `clipFadePixelWidths`, the widths React's `Clip` draws; in beats
 * mode from the ticks of each fade's two ends.
 */
export function clipFadeWidths(
  scale: FadePixelScale,
  clip: Pick<ClipFadeSource, 'start' | 'duration' | 'fadeIn' | 'fadeOut'>
): { fadeIn: number; fadeOut: number } {
  if (scale.scaleMode !== 'beats') {
    return clipFadePixelWidths(
      clip.duration,
      clip.fadeIn,
      clip.fadeOut,
      scale.effectiveSampleRate,
      scale.renderSamplesPerPixel
    );
  }
  const lengths = clipFadeLengths(clip.duration, clip.fadeIn, clip.fadeOut);
  const end = clip.start + clip.duration;
  return {
    fadeIn:
      lengths.fadeIn > 0 ? beatsPixelsBetween(scale, clip.start, clip.start + lengths.fadeIn) : 0,
    fadeOut: lengths.fadeOut > 0 ? beatsPixelsBetween(scale, end - lengths.fadeOut, end) : 0,
  };
}

function fadeSvg(
  side: 'fadeIn' | 'fadeOut',
  width: number,
  top: number,
  height: number,
  fade: Fade | null | undefined,
  gain: number,
  xAt: ((fraction: number) => number) | undefined
): TemplateResult {
  const paths = fadeCurvePaths({
    width,
    height: FADE_PATH_HEIGHT,
    type: fade?.type,
    side,
    gain,
    xAt,
  });
  const edge = side === 'fadeIn' ? 'left' : 'right';
  return html`<svg
    class="clip-fade"
    data-fade=${side === 'fadeIn' ? 'in' : 'out'}
    style="${edge}:0;top:${top}px;width:${width}px;height:${height}px;"
    viewBox="0 0 ${width} ${FADE_PATH_HEIGHT}"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    <path class="fade-area" d=${paths.area}></path>
    <path class="fade-curve" d=${paths.curve}></path>
  </svg>`;
}

/**
 * The fade drawings of one clip, or `nothing` when it has none to draw (a
 * fade under 1 px wide is not drawn, as in React).
 *
 * @param top - The header's height: the drawings start below it.
 * @param height - The height of the clip's channels.
 */
export function renderClipFades(
  scale: FadePixelScale,
  clip: ClipFadeSource,
  top: number,
  height: number
): TemplateResult | typeof nothing {
  if (!(height > 0)) return nothing;
  const widths = clipFadeWidths(scale, clip);
  const gain = clip.gain ?? 1;
  const lengths = clipFadeLengths(clip.duration, clip.fadeIn, clip.fadeOut);
  const end = clip.start + clip.duration;
  const fadeIn =
    widths.fadeIn >= 1
      ? fadeSvg(
          'fadeIn',
          widths.fadeIn,
          top,
          height,
          clip.fadeIn,
          gain,
          beatsXAt(scale, clip.start, clip.start + lengths.fadeIn, widths.fadeIn)
        )
      : nothing;
  const fadeOut =
    widths.fadeOut >= 1
      ? fadeSvg(
          'fadeOut',
          widths.fadeOut,
          top,
          height,
          clip.fadeOut,
          gain,
          beatsXAt(scale, end - lengths.fadeOut, end, widths.fadeOut)
        )
      : nothing;
  if (fadeIn === nothing && fadeOut === nothing) return nothing;
  return html`${fadeIn}${fadeOut}`;
}

/**
 * The trim preview: set the widths of the clip's fade drawings for the clip
 * as the drag draws it (`start` and `duration` in seconds). Fades that fit
 * keep their width; a trim shorter than the fades together shortens both,
 * as the release will. The curve stretches with its box until the release
 * draws it again. A drawing whose width falls under 1 px is hidden.
 */
export function previewClipFades(
  container: HTMLElement,
  scale: FadePixelScale,
  clip: Pick<ClipFadeSource, 'fadeIn' | 'fadeOut'>,
  start: number,
  duration: number
): void {
  const widths = clipFadeWidths(scale, {
    start,
    duration,
    fadeIn: clip.fadeIn,
    fadeOut: clip.fadeOut,
  });
  for (const [side, width] of [
    ['in', widths.fadeIn],
    ['out', widths.fadeOut],
  ] as const) {
    const drawing = container.querySelector<SVGElement>(`svg.clip-fade[data-fade="${side}"]`);
    if (!drawing) continue;
    drawing.style.width = width + 'px';
    drawing.style.display = width >= 1 ? '' : 'none';
  }
}

/** Undo `previewClipFades`: the drawings as the last render left them. */
export function restoreClipFades(container: HTMLElement): void {
  for (const drawing of container.querySelectorAll<SVGElement>('svg.clip-fade')) {
    const viewBoxWidth = drawing.getAttribute('viewBox')?.split(' ')[2];
    if (viewBoxWidth) drawing.style.width = viewBoxWidth + 'px';
    drawing.style.display = '';
  }
}
