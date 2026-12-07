import React, { FunctionComponent, useLayoutEffect, use, type ReactNode } from 'react';
import styled, { withTheme, DefaultTheme } from 'styled-components';
import { WaveformViewInfoContext } from '../contexts/WaveformViewInfo';
import { useDevicePixelRatio } from '../contexts/DevicePixelRatio';
import { useVisibleChunkIndices } from '../contexts/ScrollViewport';
import { useChunkedCanvasRefs } from '../hooks/useChunkedCanvasRefs';
import { canvasPixels, scaleToCanvas } from '../utils/canvasPixels';
import { useIdentityVersion } from '../hooks/useIdentityVersion';
import { useForcedColors } from '../hooks/useForcedColors';
import { MAX_CANVAS_WIDTH, FORCED_SYSTEM_COLORS } from '@waveform-playlist/core';
import type { TickType } from '@waveform-playlist/core';
import { defaultTheme } from '../wfpl-theme';

/** Opacity of minor and minorMinor ticks when `timeMinorTickColor` is not set. */
const MINOR_TICK_ALPHA = 0.6;
/**
 * Every tier's colour in forced colours: a system colour, which a canvas
 * resolves to the forced palette (the browser does not force what a canvas
 * draws, and does force the background behind it).
 */
const FORCED_TICK_COLOR = FORCED_SYSTEM_COLORS.rulerTick;

interface TimeScaleScrollProps {
  readonly $cssWidth: number;
  readonly $timeScaleHeight: number;
}
const TimeScaleScroll = styled.div.attrs<TimeScaleScrollProps>((props) => ({
  style: {
    width: `${props.$cssWidth}px`,
    height: `${props.$timeScaleHeight}px`,
  },
}))<TimeScaleScrollProps>`
  position: relative;
  overflow: visible; /* Allow time labels to render above the container */
  border-bottom: 1px solid ${(props) => props.theme?.timeColor ?? defaultTheme.timeColor};
  box-sizing: border-box;
`;

interface TimeTickChunkProps {
  readonly $cssWidth: number;
  readonly $timeScaleHeight: number;
  readonly $left: number;
}
const TimeTickChunk = styled.canvas.attrs<TimeTickChunkProps>((props) => ({
  style: {
    width: `${props.$cssWidth}px`,
    height: `${props.$timeScaleHeight}px`,
    left: `${props.$left}px`,
  },
}))<TimeTickChunkProps>`
  position: absolute;
  bottom: 0;
`;

/** What the timescale draws of a tick: where it is and its tier. */
export interface RulerTick {
  /** Pixel position on the timeline. */
  pixel: number;
  /** Major: full height. Minor: a quarter. MinorMinor: an eighth. */
  type: TickType;
}

export interface TimeScaleProps {
  readonly theme?: DefaultTheme;
  /** Width of the whole timescale in pixels. */
  readonly widthX: number;
  /**
   * The ticks of chunk `chunkIndex`, the pixels
   * `[chunkIndex * MAX_CANVAS_WIDTH, min(widthX, (chunkIndex + 1) * MAX_CANVAS_WIDTH))`.
   * Called for the visible chunks only. A new function redraws every chunk on
   * screen: keep its identity while the ticks are unchanged.
   */
  readonly chunkTicks: (chunkIndex: number) => ReadonlyArray<RulerTick>;
  /** The label elements of chunk `chunkIndex`, rendered for each visible chunk. */
  readonly renderChunkLabels: (chunkIndex: number) => ReactNode;
}

/** Height of a tick of `type` on a timescale `height` pixels high, drawn from the bottom. */
function tickHeight(type: TickType, height: number): number {
  if (type === 'major') return height;
  return type === 'minor' ? height / 4 : height / 8;
}

/** Fills the ticks `include` accepts that lie inside the chunk, from its bottom. */
function fillTicks(
  ctx: CanvasRenderingContext2D,
  ticks: ReadonlyArray<RulerTick>,
  chunkLeft: number,
  chunkRight: number,
  height: number,
  include: (type: TickType) => boolean
) {
  for (const { pixel, type } of ticks) {
    if (!include(type) || pixel < chunkLeft || pixel >= chunkRight) continue;
    const h = tickHeight(type, height);
    ctx.fillRect(pixel - chunkLeft, height - h, 1, h);
  }
}

export const TimeScale: FunctionComponent<TimeScaleProps> = (props) => {
  const { theme, widthX, chunkTicks, renderChunkLabels } = props;
  // Without a ThemeProvider there is no theme: the default theme's colour.
  const timeColor = theme?.timeColor ?? defaultTheme.timeColor;
  const timeMinorTickColor = theme?.timeMinorTickColor;
  const timeMinorLabelColor = theme?.timeMinorLabelColor;
  const { canvasRef, canvasMapRef } = useChunkedCanvasRefs();
  const { timeScaleHeight } = use(WaveformViewInfoContext);
  const devicePixelRatio = useDevicePixelRatio();
  const forcedColors = useForcedColors();

  const visibleChunkIndices = useVisibleChunkIndices(widthX, MAX_CANVAS_WIDTH);

  // Fingerprint of everything the drawing depends on. Each canvas is stamped
  // with it after drawing, so when only the set of visible chunks changes
  // (scrolling) the chunks already on screen are skipped. Same scheme as Channel.
  const ticksVersion = useIdentityVersion(chunkTicks);
  // widthX is included because it sets the last chunk's canvas width, and
  // resizing a canvas clears it.
  const drawVersion = `${ticksVersion}-${widthX}-${devicePixelRatio}-${timeColor}-${timeMinorTickColor}-${timeMinorLabelColor}-${timeScaleHeight}-${forcedColors}`;

  // Draw the visible chunks. visibleChunkIndices changes only when chunks
  // mount or unmount, not on every scroll pixel.
  useLayoutEffect(() => {
    const middleY = Math.floor(timeScaleHeight / 2);
    for (const [chunkIdx, canvas] of canvasMapRef.current.entries()) {
      if (canvas.dataset.drawVersion === drawVersion) continue;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      const chunkLeft = chunkIdx * MAX_CANVAS_WIDTH;
      const chunkRight = Math.min(widthX, chunkLeft + MAX_CANVAS_WIDTH);
      const chunkWidth = chunkRight - chunkLeft;
      const ticks = chunkTicks(chunkIdx);

      ctx.resetTransform();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = false;
      scaleToCanvas(ctx, canvas, chunkWidth, timeScaleHeight);

      // The middle line and the major ticks, in the time colour.
      ctx.globalAlpha = 1;
      ctx.fillStyle = forcedColors ? FORCED_TICK_COLOR : timeColor;
      ctx.fillRect(0, middleY, chunkWidth, 1);
      fillTicks(ctx, ticks, chunkLeft, chunkRight, timeScaleHeight, (t) => t === 'major');

      // Minor and minorMinor ticks: their own colour, else the time colour
      // faded; in forced colours the system text colour, solid.
      ctx.fillStyle = forcedColors ? FORCED_TICK_COLOR : (timeMinorTickColor ?? timeColor);
      ctx.globalAlpha = !forcedColors && timeMinorTickColor === undefined ? MINOR_TICK_ALPHA : 1;
      fillTicks(ctx, ticks, chunkLeft, chunkRight, timeScaleHeight, (t) => t !== 'major');
      ctx.globalAlpha = 1;

      canvas.dataset.drawVersion = drawVersion;
    }
  }, [
    canvasMapRef,
    chunkTicks,
    drawVersion,
    forcedColors,
    timeColor,
    timeMinorTickColor,
    timeScaleHeight,
    visibleChunkIndices,
    widthX,
  ]);

  return (
    // Visual only, the labels included (an app's renderTick output too), as a
    // ruler canvas is: a screen reader's virtual cursor does not read them.
    // The labels come after the canvases so their text paints above the
    // middle line.
    <TimeScaleScroll $cssWidth={widthX} $timeScaleHeight={timeScaleHeight} aria-hidden="true">
      {visibleChunkIndices.map((i) => {
        const chunkLeft = i * MAX_CANVAS_WIDTH;
        const chunkWidth = Math.min(widthX - chunkLeft, MAX_CANVAS_WIDTH);
        return (
          <TimeTickChunk
            key={`timescale-${i}`}
            $cssWidth={chunkWidth}
            $left={chunkLeft}
            $timeScaleHeight={timeScaleHeight}
            width={canvasPixels(chunkWidth, devicePixelRatio)}
            height={canvasPixels(timeScaleHeight, devicePixelRatio)}
            data-index={i}
            ref={canvasRef}
          />
        );
      })}
      {visibleChunkIndices.map((i) => (
        <React.Fragment key={i}>{renderChunkLabels(i)}</React.Fragment>
      ))}
    </TimeScaleScroll>
  );
};

export const StyledTimeScale = withTheme(TimeScale) as FunctionComponent<TimeScaleProps>;
