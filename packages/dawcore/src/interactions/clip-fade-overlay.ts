import { html, nothing } from 'lit';
import type { TemplateResult } from 'lit';
import { drawnClipFades, fadeCurvePaths } from '@waveform-playlist/core';
import type { DrawnFade, Fade, FadedClip, TimelineAxis } from '@waveform-playlist/core';

/**
 * A clip's fade drawings (`<daw-editor fades>`, #1267): one `<svg>` per fade
 * inside the clip's `.clip-container`, the counterpart of React's
 * `FadeOverlay`. The fade-in is anchored to the clip's left edge, the
 * fade-out to its right edge, so the trim preview, which rewrites the
 * container's left and width, keeps each on its edge; the preview sets the
 * widths of a trim shorter than the fades (`previewClipFades`).
 *
 * Each draws a see-through fill above the fade curve and a 1 px line along
 * it: the path data is core's `fadeCurvePaths`, and the widths are core's
 * `drawnClipFades`, those React's `Clip` draws (at the lengths the
 * players play: fades that together run longer than the clip are
 * shortened). Colours, and the forced colours rule, are in the editor's
 * stylesheet (`clipStyles`).
 */

/** The y extent of the path data; the `<svg>` stretches it to its height. */
const FADE_PATH_HEIGHT = 100;

/** How the editor turns timeline seconds into pixels. */
export interface FadePixelScale {
  readonly _axis: TimelineAxis;
}

/** What a clip's fades are drawn from. */
export interface ClipFadeSource extends FadedClip {
  /** The clip's gain: an exponential fade's shape depends on it. */
  readonly gain?: number;
}

function fadeSvg(
  side: 'fadeIn' | 'fadeOut',
  { width, xAt }: DrawnFade,
  top: number,
  height: number,
  fade: Fade | null | undefined,
  gain: number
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
  const drawn = drawnClipFades(clip, scale._axis);
  const gain = clip.gain ?? 1;
  const [fadeIn, fadeOut] = (['fadeIn', 'fadeOut'] as const).map((side) =>
    drawn[side].width >= 1 ? fadeSvg(side, drawn[side], top, height, clip[side], gain) : nothing
  );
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
  const { fadeIn, fadeOut } = clip;
  const drawn = drawnClipFades({ start, duration, fadeIn, fadeOut }, scale._axis);
  for (const [side, width] of [
    ['in', drawn.fadeIn.width],
    ['out', drawn.fadeOut.width],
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
