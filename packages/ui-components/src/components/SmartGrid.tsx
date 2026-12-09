import React, { FunctionComponent, memo, use, useMemo } from 'react';
import styled, { useTheme } from 'styled-components';
import { WaveformViewInfoContext } from '../contexts/WaveformViewInfo';
import { useVisibleChunkIndices } from '../contexts/ScrollViewport';
import { useBeatStripes, useRulerChunkTicks, type LabelledTick } from '../hooks/useRulerChunkTicks';
import { defaultTheme } from '../wfpl-theme';
import {
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  MAX_CANVAS_WIDTH,
  isPositiveFinite,
  secondsToPixels,
  type BeatStripeRange,
} from '@waveform-playlist/core';

export interface SmartGridProps {
  /**
   * Length of the timeline in milliseconds: with the zoom it gives the ticks the
   * same width `SmartScale` computes, so the grid's lines are the ruler's ticks.
   */
  readonly durationMs: number;
  /** Width of the timeline in pixels: the grid is this wide, never wider. */
  readonly width: number;
  /** Height of the grid's box in pixels. */
  readonly height: number;
}

/**
 * The label width the ticks are asked for with. It only spaces labels and
 * never moves a tick or changes its type, and the grid draws no labels, so a
 * constant keeps a root font-size change from rebuilding the grid.
 */
const GRID_LABEL_CHAR_WIDTH = 7.5;

interface GridBoxProps {
  readonly $width: number;
  readonly $height: number;
  readonly $major: string;
  readonly $minor: string;
  readonly $highlight: string;
}

/*
 * Every line is a 0-wide element with a 1 px left border at its tick's pixel,
 * solid in the normal colours; in forced colours the border is GrayText, and
 * dashed for the minor lines. The colours are in this rule, never inline: an
 * inline style would win over the forced-colours rule.
 */
const GridBox = styled.div.attrs<GridBoxProps>((props) => ({
  style: { width: `${props.$width}px`, height: `${props.$height}px` },
}))<GridBoxProps>`
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
  overflow: hidden;

  & > [data-grid-chunk] {
    position: absolute;
    top: 0;
    bottom: 0;
  }
  & [data-grid-line],
  & [data-grid-stripe] {
    position: absolute;
    top: 0;
    bottom: 0;
  }
  & [data-grid-line] {
    width: 0;
    border-left: 1px solid ${(props) => props.$minor};
  }
  & [data-grid-line='major'] {
    border-left-color: ${(props) => props.$major};
  }
  & [data-grid-stripe] {
    background: ${(props) => props.$highlight};
  }

  @media ${FORCED_COLORS_QUERY} {
    forced-color-adjust: none;
    & [data-grid-line] {
      border-left: 1px dashed ${FORCED_SYSTEM_COLORS.gridLine};
    }
    & [data-grid-line='major'] {
      border-left: 1px solid ${FORCED_SYSTEM_COLORS.gridLine};
    }
    & [data-grid-stripe] {
      display: none;
    }
  }
`;

interface GridChunkProps {
  readonly index: number;
  /** Where the chunk ends: the timeline width or the next chunk. */
  readonly right: number;
  readonly chunkTicks: (chunkIndex: number) => ReadonlyArray<LabelledTick>;
  readonly stripes: (chunkIndex: number) => ReadonlyArray<BeatStripeRange>;
}

/**
 * One 1000 px chunk of the grid, its lines and stripes at chunk-local pixels.
 * Memoised on the tick and stripe functions, whose identity changes only with
 * their inputs: a scroll that keeps a chunk visible does not rebuild it.
 */
const GridChunk = memo(function GridChunk({ index, right, chunkTicks, stripes }: GridChunkProps) {
  const left = index * MAX_CANVAS_WIDTH;
  const lines = useMemo(
    () =>
      chunkTicks(index)
        .filter((t) => t.pixel >= left && t.pixel < right)
        // Index keys: a zoom moves the same elements instead of replacing them.
        .map((t, i) => (
          <div
            key={i}
            data-grid-line={t.type === 'major' ? 'major' : 'minor'}
            style={{ left: `${t.pixel - left}px` }}
          />
        )),
    [chunkTicks, index, left, right]
  );
  const stripeElements = useMemo(
    () =>
      stripes(index).flatMap(({ start, end }, i) => {
        // A stripe across a chunk edge is cut at it in both chunks.
        const from = Math.max(start, left);
        const to = Math.min(end, right);
        if (!(to > from)) return [];
        return [
          <div
            key={i}
            data-grid-stripe=""
            style={{ left: `${from - left}px`, width: `${to - from}px` }}
          />,
        ];
      }),
    [stripes, index, left, right]
  );
  return (
    <div data-grid-chunk={index} style={{ left: `${left}px`, width: `${right - left}px` }}>
      {stripeElements}
      {lines}
    </div>
  );
});

const SmartGridImpl: FunctionComponent<SmartGridProps> = ({ durationMs, width, height }) => {
  const theme = useTheme() as Partial<typeof defaultTheme> | undefined;
  const majorColor = theme?.gridMajorLineColor ?? defaultTheme.gridMajorLineColor!;
  const minorColor = theme?.gridMinorLineColor ?? defaultTheme.gridMinorLineColor!;
  const highlightColor = theme?.gridHighlightColor ?? defaultTheme.gridHighlightColor!;
  const { samplesPerPixel, sampleRate } = use(WaveformViewInfoContext);

  const cssWidth = isPositiveFinite(width) ? width : 0;
  const cssHeight = isPositiveFinite(height) ? height : 0;
  const rawWidth = secondsToPixels(durationMs / 1000, samplesPerPixel, sampleRate);
  const tickWidth = isPositiveFinite(rawWidth) ? rawWidth : 0;

  const { chunkTicks } = useRulerChunkTicks(tickWidth, GRID_LABEL_CHAR_WIDTH);
  const stripes = useBeatStripes(tickWidth);
  const visibleChunkIndices = useVisibleChunkIndices(cssWidth, MAX_CANVAS_WIDTH);

  const drawn = cssWidth > 0 && cssHeight > 0;
  return (
    <GridBox
      $width={cssWidth}
      $height={cssHeight}
      $major={majorColor}
      $minor={minorColor}
      $highlight={highlightColor}
      aria-hidden="true"
      data-waveform-grid=""
    >
      {drawn &&
        visibleChunkIndices.map((i) => (
          <GridChunk
            key={i}
            index={i}
            right={Math.min(cssWidth, (i + 1) * MAX_CANVAS_WIDTH)}
            chunkTicks={chunkTicks}
            stripes={stripes}
          />
        ))}
    </GridBox>
  );
};

/** The timeline grid: lines at the ruler's ticks, and in beats mode every other beat striped. */
export const SmartGrid = memo(SmartGridImpl);
