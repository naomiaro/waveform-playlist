import React, { FunctionComponent, useLayoutEffect } from 'react';
import styled from 'styled-components';
import {
  DEFAULT_BAR_GAP,
  DEFAULT_BAR_WIDTH,
  DEFAULT_WAVE_HEIGHT,
  type Peaks,
  type Bits,
  type ClipSegment,
  type SampleLine,
  type WaveformDrawMode,
} from '@waveform-playlist/core';
import { WaveformColor, isWaveformGradient, waveformColorToCss } from '../wfpl-theme';
import { useVisibleChunkIndices } from '../contexts/ScrollViewport';
import { useClipViewportOrigin } from '../contexts/ClipViewportOrigin';
import { useChunkedCanvasRefs } from '../hooks/useChunkedCanvasRefs';
import { canvasPixels, scaleToCanvas } from '../utils/canvasPixels';
import { useIdentityVersion } from '../hooks/useIdentityVersion';
import {
  MAX_CANVAS_WIDTH,
  FORCED_SYSTEM_COLORS,
  SAMPLE_LINE_STYLE,
  addBarToPath,
  addSampleLineToPath,
  aggregatePeaks,
  scalePeakByGain,
  segmentDrawing,
  calculateBarRects,
  calculateFirstBarPosition,
  barStep,
} from '@waveform-playlist/core';
import { useForcedColors } from '../hooks/useForcedColors';

// Re-export WaveformColor for consumers
export type { WaveformColor } from '../wfpl-theme';

/**
 * Creates a Canvas gradient from a WaveformColor configuration
 */
function createCanvasFillStyle(
  ctx: CanvasRenderingContext2D,
  color: WaveformColor,
  width: number,
  height: number
): string | CanvasGradient {
  if (!isWaveformGradient(color)) {
    return color;
  }

  let gradient: CanvasGradient;
  if (color.direction === 'vertical') {
    gradient = ctx.createLinearGradient(0, 0, 0, height);
  } else {
    gradient = ctx.createLinearGradient(0, 0, width, 0);
  }

  for (const stop of color.stops) {
    gradient.addColorStop(stop.offset, stop.color);
  }

  return gradient;
}

/**
 * The samples of one canvas as lines, in the canvas's fill style. In the
 * inverted mode they are cut out of the canvas, which the caller has painted
 * there, so that what lies behind (the wave's colour, the progress) shows
 * through as it does in bars.
 */
function strokeSampleLines(
  ctx: CanvasRenderingContext2D,
  lines: readonly SampleLine[],
  width: number,
  drawMode: WaveformDrawMode
): void {
  ctx.save();
  if (drawMode === 'inverted') {
    ctx.globalCompositeOperation = 'destination-out';
    // Opaque: a see-through colour would cut only part of it out.
    ctx.strokeStyle = '#000';
  } else {
    ctx.strokeStyle = ctx.fillStyle;
  }
  Object.assign(ctx, SAMPLE_LINE_STYLE);
  ctx.beginPath();
  for (const line of lines) addSampleLineToPath(ctx, line, 0, width);
  ctx.stroke();
  ctx.restore();
}

interface WaveformProps {
  readonly $cssWidth: number;
  readonly $waveHeight: number;
  readonly $left: number;
}

const Waveform = styled.canvas.attrs<WaveformProps>((props) => ({
  style: {
    width: `${props.$cssWidth}px`,
    height: `${props.$waveHeight}px`,
    left: `${props.$left}px`,
  },
}))<WaveformProps>`
  position: absolute;
  top: 0;
  /* Disable image rendering interpolation */
  image-rendering: pixelated;
  image-rendering: crisp-edges;
`;

interface WrapperProps {
  readonly $index: number;
  readonly $cssWidth: number;
  readonly $waveHeight: number;
  readonly $waveFillColor: string; // CSS background value (solid or gradient)
}

const Wrapper = styled.div.attrs<WrapperProps>((props) => ({
  style: {
    top: `${props.$waveHeight * props.$index}px`,
    width: `${props.$cssWidth}px`,
    height: `${props.$waveHeight}px`,
  },
}))<WrapperProps>`
  position: absolute;
  background: ${(props) => props.$waveFillColor};
  /* Force GPU compositing layer to reduce scroll flickering */
  transform: translateZ(0);
  backface-visibility: hidden;
`;

export interface ChannelProps {
  className?: string;
  index: number;
  data: Peaks;
  bits: Bits;
  length: number;
  devicePixelRatio?: number;
  waveHeight?: number;
  /** Waveform bar color - can be a solid color string or gradient config */
  waveOutlineColor?: WaveformColor;
  /** Waveform background color - can be a solid color string or gradient config */
  waveFillColor?: WaveformColor;
  /** Width in pixels of waveform bars. Default: 1 */
  barWidth?: number;
  /** Spacing in pixels between waveform bars. Default: 0 */
  barGap?: number;
  /**
   * Draw bars with pill-shaped rounded caps (radius barWidth/2). Most visible
   * with barWidth >= 3 and a non-zero barGap. In 'inverted' draw mode the
   * canvas paints the complement around the rounded bars, so gap columns and
   * regions without peak data are covered by waveOutlineColor (square inverted
   * mode leaves them transparent). Default: false
   */
  roundedBars?: boolean;
  /**
   * Linear gain applied to the DRAWN bars (clamped to the channel height) —
   * pass a clip's gain so a levelled clip looks the way it sounds.
   * Display-only: peak data is untouched. Default: 1 (source level)
   */
  gain?: number;
  /**
   * `PeakData.lineSamplesPerPixel` of the data: each pair is one sample, and
   * this many fill a pixel. They are drawn as a line through the samples, and
   * the bar options do not apply. Omitted: bars, one pair per pixel.
   */
  lineSamplesPerPixel?: number;
  /**
   * `PeakData.segments` of the data: the clip's pixels are of different lengths,
   * and these say which peaks lie under which of them (core's `segmentDrawing`).
   * With `lineSamplesPerPixel`, a stretch at the closest zooms is a line and any
   * other has bars.
   */
  segments?: readonly ClipSegment[];
  /** If true, background is transparent (for use with external progress overlay) */
  transparentBackground?: boolean;
  /**
   * Drawing mode:
   * - 'inverted': Canvas draws waveOutlineColor where there's NO audio, revealing waveFillColor background as bars (default). Good for gradient bars.
   * - 'normal': Canvas draws waveFillColor where there IS audio. Use with transparentBackground for progress overlays.
   */
  drawMode?: WaveformDrawMode;
}

export const Channel: FunctionComponent<ChannelProps> = (props) => {
  const {
    data,
    bits,
    length,
    index,
    className,
    devicePixelRatio = 1,
    waveHeight = DEFAULT_WAVE_HEIGHT,
    waveOutlineColor = '#E0EFF1',
    waveFillColor = 'grey',
    barWidth = DEFAULT_BAR_WIDTH,
    barGap = DEFAULT_BAR_GAP,
    roundedBars = false,
    gain = 1,
    lineSamplesPerPixel,
    segments,
    transparentBackground = false,
    drawMode = 'inverted',
  } = props;
  const { canvasRef, canvasMapRef } = useChunkedCanvasRefs();
  const clipOriginX = useClipViewportOrigin();
  // Forced colours (#1140): the browser forces the colours of elements, not
  // what a canvas draws. The inverted mode's bars are holes showing a DOM
  // background the browser forces to the page colour, so the canvas draws the
  // bars themselves, solid, in the system text colour, whatever the draw
  // mode, gradient or selection says; the rest stays transparent.
  const forcedColors = useForcedColors();
  const effectiveDrawMode: WaveformDrawMode = forcedColors ? 'normal' : drawMode;

  const visibleChunkIndices = useVisibleChunkIndices(length, MAX_CANVAS_WIDTH, clipOriginX);

  // Draw waveform bars on visible canvas chunks.
  // visibleChunkIndices changes only when chunks mount/unmount, not on every scroll pixel.
  // useLayoutEffect so canvas drawing completes before the browser paints —
  // prevents flicker from clearRect being visible for one frame.
  // Track data reference changes with a monotonic counter — typed arrays
  // with the same length/values but different references must trigger a
  // redraw (e.g., trim produces new array with same length + first sample).
  const dataVersion = useIdentityVersion(data);
  const segmentsVersion = useIdentityVersion(segments);

  // Compute a fingerprint of the drawing parameters — when this changes,
  // all chunks need redrawing. When only visibleChunkIndices changes,
  // existing chunks can be skipped (only new mounts need drawing).
  const drawVersion =
    `${dataVersion}-${bits}-${waveHeight}-${devicePixelRatio}-${length}-${barWidth}-${barGap}-${drawMode}-${roundedBars}-${gain}-${lineSamplesPerPixel}-${segmentsVersion}` +
    `-${waveformColorToCss(waveOutlineColor)}-${waveformColorToCss(waveFillColor)}-${forcedColors}`;

  useLayoutEffect(() => {
    const step = barStep(barWidth, barGap);
    const drawing = segments && segmentDrawing(segments, lineSamplesPerPixel !== undefined);

    for (const [canvasIdx, canvas] of canvasMapRef.current.entries()) {
      // Skip chunks already drawn with the current parameters.
      // data-draw-version is stamped after drawing; cleared when the
      // canvas remounts (new DOM element) or when drawVersion changes.
      if (canvas.dataset.drawVersion === drawVersion) continue;
      const globalPixelOffset = canvasIdx * MAX_CANVAS_WIDTH;

      const ctx = canvas.getContext('2d');
      const h2 = Math.floor(waveHeight / 2);

      if (ctx) {
        ctx.resetTransform();
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.imageSmoothingEnabled = false;

        // Create gradient using CSS pixel coordinates (after scaling)
        // This ensures the gradient aligns with the drawing coordinates
        const canvasWidth = Math.min(length - globalPixelOffset, MAX_CANVAS_WIDTH);
        scaleToCanvas(ctx, canvas, canvasWidth, waveHeight);

        // Choose canvas fill color based on draw mode:
        // Normal: canvas draws the bars directly
        // Inverted: canvas masks non-audio areas, background shows as bars
        const fillColor: WaveformColor = forcedColors
          ? FORCED_SYSTEM_COLORS.waveform
          : effectiveDrawMode === 'normal'
            ? waveFillColor
            : waveOutlineColor;
        ctx.fillStyle = createCanvasFillStyle(ctx, fillColor, canvasWidth, waveHeight);

        const samples = { data, bits, halfHeight: h2, gain };
        if (!drawing && lineSamplesPerPixel !== undefined) {
          if (effectiveDrawMode === 'inverted') ctx.fillRect(0, 0, canvasWidth, waveHeight);
          const line = {
            ...samples,
            x: -globalPixelOffset,
            samplesPerPixel: lineSamplesPerPixel,
          };
          strokeSampleLines(ctx, [line], canvasWidth, effectiveDrawMode);
          canvas.dataset.drawVersion = drawVersion;
          continue;
        }

        const canvasStartGlobal = globalPixelOffset;
        const canvasEndGlobal = globalPixelOffset + canvasWidth;
        const firstBarGlobal = calculateFirstBarPosition(canvasStartGlobal, barWidth, step);

        // Rounded bars always use the normal-mode (peak region) rect and
        // batch every bar of the chunk into ONE path with a single fill.
        // In inverted mode the path is the full chunk rect plus the bar
        // subpaths filled with 'evenodd' — the complement paints once at
        // source alpha (correct for semi-transparent colors) and the bar
        // interiors stay transparent, so the background/progress layering
        // behind the canvas keeps working unchanged. Note: unlike square
        // inverted mode, gap columns and no-peak regions are covered by
        // the complement fill.
        const rectMode = roundedBars ? 'normal' : effectiveDrawMode;
        const barRadius = barWidth / 2;
        const complementFill = roundedBars && effectiveDrawMode === 'inverted';
        if (roundedBars) {
          ctx.beginPath();
        }
        if (complementFill) {
          ctx.rect(0, 0, canvasWidth, waveHeight);
        }

        for (
          let barGlobal = Math.max(0, firstBarGlobal);
          barGlobal < canvasEndGlobal;
          barGlobal += step
        ) {
          const x = barGlobal - canvasStartGlobal;

          // Skip if the entire bar would be before this canvas
          if (x + barWidth <= 0) continue;

          const slotEnd = Math.min(barGlobal + step, length);
          const under = drawing
            ? drawing.peaksUnder(barGlobal, slotEnd)
            : { start: barGlobal, end: slotEnd };
          const sourcePeak = under && aggregatePeaks(data, bits, under.start, under.end);
          if (!under && rectMode === 'inverted' && drawing!.lines(barGlobal, slotEnd).length > 0) {
            // Painted whole: the line is cut out of it below.
            ctx.fillRect(x, 0, slotEnd - barGlobal, waveHeight);
          }

          if (sourcePeak) {
            const peak = scalePeakByGain(sourcePeak, gain);
            const rects = calculateBarRects(x, barWidth, h2, peak.min, peak.max, rectMode);
            for (const rect of rects) {
              if (roundedBars) {
                addBarToPath(ctx, rect, barRadius);
              } else {
                ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
              }
            }
          }
        }

        if (complementFill) {
          ctx.fill('evenodd');
        } else if (roundedBars) {
          ctx.fill();
        }

        const lines = drawing?.lines(canvasStartGlobal, canvasEndGlobal) ?? [];
        if (lines.length > 0) {
          const placed = lines.map((line) => ({
            ...line,
            ...samples,
            x: line.pixelStart - canvasStartGlobal,
          }));
          strokeSampleLines(ctx, placed, canvasWidth, effectiveDrawMode);
        }

        canvas.dataset.drawVersion = drawVersion;
      }
    }
  }, [
    canvasMapRef,
    data,
    bits,
    waveHeight,
    waveOutlineColor,
    waveFillColor,
    devicePixelRatio,
    length,
    barWidth,
    barGap,
    roundedBars,
    gain,
    lineSamplesPerPixel,
    segments,
    drawVersion,
    drawMode,
    effectiveDrawMode,
    forcedColors,
    visibleChunkIndices,
    index,
  ]);

  // Build visible canvas chunk elements
  const waveforms = visibleChunkIndices.map((i) => {
    const chunkLeft = i * MAX_CANVAS_WIDTH;
    const currentWidth = Math.min(length - chunkLeft, MAX_CANVAS_WIDTH);

    return (
      <Waveform
        key={`${length}-${i}`}
        $cssWidth={currentWidth}
        $left={chunkLeft}
        width={canvasPixels(currentWidth, devicePixelRatio)}
        height={canvasPixels(waveHeight, devicePixelRatio)}
        $waveHeight={waveHeight}
        data-index={i}
        ref={canvasRef}
      />
    );
  });

  // Background color depends on draw mode:
  // - inverted: waveFillColor background, canvas masks non-audio areas with waveOutlineColor
  // - normal: waveFillColor background, canvas draws waveFillColor at audio peaks (use with transparentBackground)
  const bgColor = waveFillColor;
  const backgroundCss = transparentBackground ? 'transparent' : waveformColorToCss(bgColor);

  return (
    <Wrapper
      aria-hidden="true"
      $index={index}
      $cssWidth={length}
      className={className}
      $waveHeight={waveHeight}
      $waveFillColor={backgroundCss}
    >
      {waveforms}
    </Wrapper>
  );
};
