import React, { FunctionComponent, memo, use, useLayoutEffect } from 'react';
import styled, { useTheme } from 'styled-components';
import { WaveformViewInfoContext } from '../contexts/WaveformViewInfo';
import { useDevicePixelRatio } from '../contexts/DevicePixelRatio';
import { useVisibleChunkIndices } from '../contexts/ScrollViewport';
import { useChunkedCanvasRefs } from '../hooks/useChunkedCanvasRefs';
import { useIdentityVersion } from '../hooks/useIdentityVersion';
import { useForcedColors } from '../hooks/useForcedColors';
import { useRootFontSize } from '../hooks/useRootFontSize';
import { useBeatStripes, useRulerChunkTicks } from '../hooks/useRulerChunkTicks';
import { canvasPixels, scaleToCanvas } from '../utils/canvasPixels';
import { defaultTheme } from '../wfpl-theme';
import {
  FORCED_GRID_MINOR_DASH,
  FORCED_SYSTEM_COLORS,
  MAX_CANVAS_WIDTH,
  isPositiveFinite,
  secondsToPixels,
} from '@waveform-playlist/core';

export interface SmartGridProps {
  /**
   * Length of the timeline in milliseconds: with the zoom it gives the ticks the
   * same width `SmartScale` computes, so the grid's lines are the ruler's ticks.
   */
  readonly durationMs: number;
  /** Width of the timeline in pixels: the grid is this wide, never wider. */
  readonly width: number;
  /** Height of the grid in pixels. */
  readonly height: number;
}

/** The ruler's default label width: it only spaces labels, and the grid draws none. */
const LABEL_CHAR_EM = 0.625;
const LABEL_FONT_REM = 0.75;

interface GridBoxProps {
  readonly $width: number;
  readonly $height: number;
}
const GridBox = styled.div.attrs<GridBoxProps>((props) => ({
  style: { width: `${props.$width}px`, height: `${props.$height}px` },
}))<GridBoxProps>`
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
  overflow: hidden;
`;

interface GridChunkProps {
  readonly $cssWidth: number;
  readonly $height: number;
  readonly $left: number;
}
const GridChunk = styled.canvas.attrs<GridChunkProps>((props) => ({
  style: {
    width: `${props.$cssWidth}px`,
    height: `${props.$height}px`,
    left: `${props.$left}px`,
  },
}))<GridChunkProps>`
  position: absolute;
  top: 0;
`;

/** Strokes the vertical lines of `pixels` (chunk-relative) as one path. */
function strokeLines(ctx: CanvasRenderingContext2D, pixels: number[], height: number) {
  if (pixels.length === 0) return;
  ctx.beginPath();
  for (const x of pixels) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, height);
  }
  ctx.stroke();
}

const SmartGridImpl: FunctionComponent<SmartGridProps> = ({ durationMs, width, height }) => {
  const theme = useTheme() as Partial<typeof defaultTheme> | undefined;
  const majorColor = theme?.gridMajorLineColor ?? defaultTheme.gridMajorLineColor!;
  const minorColor = theme?.gridMinorLineColor ?? defaultTheme.gridMinorLineColor!;
  const highlightColor = theme?.gridHighlightColor ?? defaultTheme.gridHighlightColor!;
  const { samplesPerPixel, sampleRate } = use(WaveformViewInfoContext);
  const devicePixelRatio = useDevicePixelRatio();
  const forcedColors = useForcedColors();
  const rootFontPx = useRootFontSize();
  const { canvasRef, canvasMapRef } = useChunkedCanvasRefs();

  const cssWidth = isPositiveFinite(width) ? width : 0;
  const cssHeight = isPositiveFinite(height) ? height : 0;
  const rawWidth = secondsToPixels(durationMs / 1000, samplesPerPixel, sampleRate);
  const tickWidth = isPositiveFinite(rawWidth) ? rawWidth : 0;

  const { chunkTicks } = useRulerChunkTicks(tickWidth, LABEL_CHAR_EM * LABEL_FONT_REM * rootFontPx);
  const stripes = useBeatStripes(tickWidth);
  const visibleChunkIndices = useVisibleChunkIndices(cssWidth, MAX_CANVAS_WIDTH);

  const ticksVersion = useIdentityVersion(chunkTicks);
  const stripesVersion = useIdentityVersion(stripes);
  const drawVersion = `${ticksVersion}-${stripesVersion}-${cssWidth}-${cssHeight}-${devicePixelRatio}-${majorColor}-${minorColor}-${highlightColor}-${forcedColors}`;

  useLayoutEffect(() => {
    for (const [chunkIdx, canvas] of canvasMapRef.current.entries()) {
      if (canvas.dataset.drawVersion === drawVersion) continue;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      const chunkLeft = chunkIdx * MAX_CANVAS_WIDTH;
      const chunkRight = Math.min(cssWidth, chunkLeft + MAX_CANVAS_WIDTH);
      ctx.resetTransform();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      scaleToCanvas(ctx, canvas, chunkRight - chunkLeft, cssHeight);

      // The stripes sit under the lines; forced colours draw none.
      if (!forcedColors) {
        ctx.fillStyle = highlightColor;
        for (const { start, end } of stripes(chunkIdx)) {
          const left = Math.max(start, chunkLeft);
          const right = Math.min(end, chunkRight);
          if (right > left) ctx.fillRect(left - chunkLeft, 0, right - left, cssHeight);
        }
      }

      const minor: number[] = [];
      const major: number[] = [];
      for (const { pixel, type } of chunkTicks(chunkIdx)) {
        if (pixel < chunkLeft || pixel >= chunkRight) continue;
        (type === 'major' ? major : minor).push(pixel - chunkLeft);
      }

      ctx.lineWidth = 1;
      ctx.strokeStyle = forcedColors ? FORCED_SYSTEM_COLORS.gridLine : minorColor;
      ctx.setLineDash(forcedColors ? [...FORCED_GRID_MINOR_DASH] : []);
      strokeLines(ctx, minor, cssHeight);
      ctx.strokeStyle = forcedColors ? FORCED_SYSTEM_COLORS.gridLine : majorColor;
      ctx.setLineDash([]);
      strokeLines(ctx, major, cssHeight);

      canvas.dataset.drawVersion = drawVersion;
    }
  }, [
    canvasMapRef,
    chunkTicks,
    stripes,
    drawVersion,
    cssWidth,
    cssHeight,
    forcedColors,
    majorColor,
    minorColor,
    highlightColor,
    visibleChunkIndices,
  ]);

  const drawn = cssWidth > 0 && cssHeight > 0;
  return (
    <GridBox $width={cssWidth} $height={cssHeight} aria-hidden="true" data-waveform-grid="">
      {drawn &&
        visibleChunkIndices.map((i) => {
          const chunkLeft = i * MAX_CANVAS_WIDTH;
          const chunkWidth = Math.min(cssWidth - chunkLeft, MAX_CANVAS_WIDTH);
          return (
            <GridChunk
              key={`grid-${i}`}
              $cssWidth={chunkWidth}
              $height={cssHeight}
              $left={chunkLeft}
              width={canvasPixels(chunkWidth, devicePixelRatio)}
              height={canvasPixels(cssHeight, devicePixelRatio)}
              data-index={i}
              ref={canvasRef}
            />
          );
        })}
    </GridBox>
  );
};

/** The timeline grid: lines at the ruler's ticks, and in beats mode every other beat striped. */
export const SmartGrid = memo(SmartGridImpl);
