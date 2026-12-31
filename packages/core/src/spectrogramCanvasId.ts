import type { ClipSegment } from './clipSegments';
import type { ClipId } from './ids';
import { shownValue } from './shownValue';
/**
 * Canonical spectrogram canvas-ID contract.
 *
 * Spectrogram canvases are identified by `${clipId}-ch${channelIndex}-chunk${chunkIndex}`,
 * followed by `@${viewNumber}` when the canvas belongs to a numbered view
 * (#803; React's views number every canvas, so a page with one view has ids
 * ending `@1`).
 * This format is produced (builders) and consumed (parsers) by several packages
 * — the React `SpectrogramProvider`/`SpectrogramChannel`, the `<daw-spectrogram>`
 * Lit element, and the `@dawcore/spectrogram` worker pool. Single-sourcing the
 * build + parse here prevents the drift class where a format change lands in some
 * sites but not others (the pool's no-match fallback then routes every channel to
 * worker 0 → channel 0's data rendered for all channels — #556).
 *
 * `@waveform-playlist/core` is the home because it is zero-dependency and already
 * a dependency of every producer and consumer (unlike `@dawcore/spectrogram`,
 * which `@dawcore/react/ui` does not depend on). The format is a
 * pure string contract with no FFT/compute dependency.
 */

/**
 * What a spectrogram canvas registers with: the canvas handed over to the
 * worker and where it sits. Declared here, once, because the component that
 * registers (React's `SpectrogramChannel`, in the `ui` entry), the context
 * that carries the call (the provider code) and the provider that receives it
 * (the `spectrogram` entry) are layers of `@dawcore/react` that do not all
 * reach each other, and all depend on core.
 *
 * The receiver looks the track up from `clipId` and derives the canvas's pixel
 * offset from `chunkIndex`.
 *
 * A canvas registers with the range of the audio it is drawn for: the view
 * may draw a clip with a geometry the tracks do not have yet (a trim being
 * dragged), so the receiver draws `offsetSamples` / `durationSamples` from
 * here and falls back to the clip's own when a registration has none. A canvas
 * is registered once, so a new range means new canvases (`SpectrogramChannel`
 * keys them on it).
 *
 * Several views under one provider draw the same clip, each at its own row
 * height and scroll position. A canvas of such a view registers with the
 * number the provider gave the view (`usePlaybackControls().getViewNumber`),
 * which is also in its id, and with a getter for the view's scrolling element:
 * the receiver draws each view's visible chunks first. It is a getter because
 * a canvas registers on mount, in an effect that runs before a value carried
 * by the view's state could reach it. Without a view number the canvas is the
 * one view's; without a getter, or when it returns `null`, the receiver
 * measures against the provider's first view.
 */
export interface SpectrogramCanvasRegistration {
  canvasId: string;
  canvas: OffscreenCanvas;
  clipId: ClipId;
  channelIndex: number;
  chunkIndex: number;
  widthPx: number;
  heightPx: number;
  /** Where in the audio the drawn clip starts, in samples. Omitted: the clip's own. */
  offsetSamples?: number;
  /** How much of the audio the drawn clip covers, in samples. Omitted: the clip's own. */
  durationSamples?: number;
  /**
   * The stretches of a clip whose pixels are of different lengths, in samples from
   * `offsetSamples`. Omitted: pixels of one length, that of the zoom.
   */
  segments?: readonly ClipSegment[];
  /** The provider's number for the view the canvas is drawn in. Omitted: the one view. */
  viewNumber?: number;
  /** The scrolling element of that view, read when the receiver draws. */
  getScrollContainer?: () => HTMLElement | null;
  /**
   * The drawn clip's left edge on the timeline, in CSS pixels, read when the
   * receiver classifies chunks into viewport tiers (a left-trim drag shifts
   * the clip before the tracks commit it). Omitted: the clip's committed box.
   */
  getClipLeft?: () => number | undefined;
  /**
   * Called once, when the canvas has first been drawn. Until then the view keeps
   * the picture the clip had, while its edge is trimmed for example; a receiver
   * that never calls it holds that picture for 1.5 seconds at each change.
   */
  onDrawn?: () => void;
}

export interface SpectrogramCanvasIdParts {
  clipId: ClipId;
  channelIndex: number;
  chunkIndex: number;
  /** A safe integer of 1 or more; omitted, the id has no view part. */
  viewNumber?: number;
}

/**
 * Anchored to the trailing `-ch{N}-chunk{M}` segment and its optional `@{V}`.
 * The greedy first group lets the clip ID contain hyphens, an `@`, and even a
 * `-ch{N}-chunk{M}`-looking substring without misrouting: it always binds to
 * the LAST such segment, and a view part is digits only, so no clip ID can be
 * read as one.
 */
const CANVAS_ID_RE = /^(.+)-ch(\d+)-chunk(\d+)(?:@(\d+))?$/;

/**
 * Build a spectrogram canvas ID from its parts. A `viewNumber` that is not a
 * safe integer of 1 or more is a `TypeError`: the parser could not read it back.
 */
export function buildSpectrogramCanvasId(parts: SpectrogramCanvasIdParts): string {
  const base = `${parts.clipId}-ch${parts.channelIndex}-chunk${parts.chunkIndex}`;
  const { viewNumber } = parts;
  if (viewNumber === undefined) return base;
  if (!Number.isSafeInteger(viewNumber) || viewNumber < 1) {
    throw new TypeError(
      `[waveform-playlist] a spectrogram canvas view number is a safe integer of 1 or more; got ${shownValue(viewNumber)}`
    );
  }
  return `${base}@${viewNumber}`;
}

/**
 * Parse a spectrogram canvas ID into its parts, or `null` when it doesn't match
 * the `${clipId}-ch${channelIndex}-chunk${chunkIndex}[@${viewNumber}]` format.
 * `viewNumber` is present only when the id has a view part.
 */
export function parseSpectrogramCanvasId(canvasId: string): SpectrogramCanvasIdParts | null {
  const match = canvasId.match(CANVAS_ID_RE);
  if (!match) return null;
  const parts: SpectrogramCanvasIdParts = {
    clipId: match[1],
    channelIndex: parseInt(match[2], 10),
    chunkIndex: parseInt(match[3], 10),
  };
  return match[4] === undefined ? parts : { ...parts, viewNumber: parseInt(match[4], 10) };
}
