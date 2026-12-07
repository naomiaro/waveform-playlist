import React, { FunctionComponent, use, useMemo, type ReactNode } from 'react';
import styled from 'styled-components';
import { WaveformViewInfoContext } from '../contexts/WaveformViewInfo';
import { useBeatsAndBars } from '../contexts/BeatsAndBars';
import { StyledTimeScale } from './TimeScale';
import { defaultTheme } from '../wfpl-theme';
import { useForcedColors } from '../hooks/useForcedColors';
import { useRootFontSize } from '../hooks/useRootFontSize';
import type { RulerTick } from './TimeScale';
import {
  MAX_CANVAS_WIDTH,
  PPQN,
  computeMusicalTicks,
  computeTimeTicks,
  secondsToPixels,
  ticksToSamples,
} from '@waveform-playlist/core';

export interface SmartScaleProps {
  /**
   * Length of the timeline the scale covers, in milliseconds. A prop and not a
   * field of `WaveformViewInfoContext` (#768): the length changes on every pointer
   * move of a trim at the end of the audio, and every channel and track
   * reads that context.
   */
  readonly durationMs: number;
  /**
   * Draws a tick label in place of the default one: `label` is already
   * formatted for the scale mode, `pixelPosition` is the tick's pixel on the
   * timeline. Called for the labelled ticks of the visible chunks, on each
   * render of the scale. The output is decorative: it is inside the
   * timescale's `aria-hidden` wrapper, hidden from assistive technology, so it
   * must not be focusable or interactive (no buttons, links or `tabIndex`).
   */
  readonly renderTick?: (label: string, pixelPosition: number) => ReactNode;
  /**
   * Width of one label character in pixels, which spaces the labels so they do
   * not overlap. Set it when `renderTick` draws labels in another size than the
   * default ones. Default: 0.625 × the default labels' font size (0.75rem) at
   * the page's root font size.
   */
  readonly labelCharWidth?: number;
}

/** Width of a label character in ems of the label's font: an estimate for digits and colons. */
const LABEL_CHAR_EM = 0.625;
/** The default labels' font size in rem (`RulerLabel` below). */
const LABEL_FONT_REM = 0.75;
/** A label's distance from its tick, in pixels. */
const LABEL_OFFSET_PX = 2;
/** Opacity of a minor label when `timeMinorLabelColor` is not set. */
const MINOR_LABEL_OPACITY = 0.75;

interface RulerLabelProps {
  readonly $left: number;
  readonly $major: boolean;
  /** Forced colours: the browser forces the colour, and a minor label is not faded. */
  readonly $forcedColors: boolean;
}
const RulerLabel = styled.div.attrs<RulerLabelProps>(({ $left, $major, $forcedColors, theme }) => ({
  style: {
    left: `${$left + LABEL_OFFSET_PX}px`,
    fontWeight: $major ? 'bold' : 'normal',
    // Without a ThemeProvider styled-components passes {}: the default theme's colour.
    color: $major
      ? (theme.timeColor ?? defaultTheme.timeColor)
      : (theme.timeMinorLabelColor ?? theme.timeColor ?? defaultTheme.timeColor),
    opacity:
      !$major && !$forcedColors && theme.timeMinorLabelColor === undefined
        ? MINOR_LABEL_OPACITY
        : undefined,
  },
}))<RulerLabelProps>`
  position: absolute;
  top: 1px;
  font-size: ${LABEL_FONT_REM}rem;
  line-height: 1;
  white-space: nowrap;
`;

/** A tick as core returns it: drawn by TimeScale, labelled here. */
interface LabelledTick extends RulerTick {
  label?: string;
}

const NO_TICKS: ReadonlyArray<LabelledTick> = [];

export const SmartScale: FunctionComponent<SmartScaleProps> = ({
  durationMs: duration,
  renderTick,
  labelCharWidth,
}) => {
  const { samplesPerPixel, sampleRate } = use(WaveformViewInfoContext);
  const beatsAndBars = useBeatsAndBars();
  const forcedColors = useForcedColors();
  // Followed, so a change of the text size alone spaces the labels again.
  const rootFontPx = useRootFontSize();
  // A width that is not a finite number above 0 means the default here, not
  // core's fixed fallback.
  const charWidth =
    labelCharWidth !== undefined && Number.isFinite(labelCharWidth) && labelCharWidth > 0
      ? labelCharWidth
      : LABEL_CHAR_EM * LABEL_FONT_REM * rootFontPx;

  const rawWidth = secondsToPixels(duration / 1000, samplesPerPixel, sampleRate);
  // A width that is not finite (an endless duration or sample rate, a zoom of
  // 0, a value that is not a number) is an empty scale.
  const widthX = Number.isFinite(rawWidth) && rawWidth > 0 ? rawWidth : 0;
  const beats = beatsAndBars?.scaleMode === 'beats' ? beatsAndBars : null;
  const mode = beats ? 'beats' : 'temporal';
  const bpm = beats?.bpm ?? 0;
  const numerator = beats?.timeSignature[0] ?? 0;
  const denominator = beats?.timeSignature[1] ?? 0;
  // A beats ruler without a tempo (a bpm or meter that breaks core's rules) draws no ticks.
  const hasTempo = beats?.hasTempo ?? false;

  // The ticks of one chunk, from core, for the chunk's pixels only. The
  // function's identity is TimeScale's cue to redraw, so it changes with the
  // ticks (width, zoom, rate, meter, scale mode, label width) and not with
  // `renderTick` or with a duration that keeps the width. The height and the
  // colours are in TimeScale's own draw-version stamp.
  const chunkTicks = useMemo<(chunkIndex: number) => ReadonlyArray<LabelledTick>>(() => {
    if (widthX === 0) return () => NO_TICKS;
    const range = (i: number) => ({
      startPixel: i * MAX_CANVAS_WIDTH,
      endPixel: Math.min(widthX, (i + 1) * MAX_CANVAS_WIDTH),
    });

    if (mode === 'beats') {
      if (!hasTempo) return () => NO_TICKS;
      const meterEntries = [{ tick: 0, numerator, denominator }];
      // A tick is drawn at the pixel a clip starting at it is drawn at.
      const pixelOf = (tick: number) =>
        Math.floor(ticksToSamples(tick, bpm, sampleRate) / samplesPerPixel);
      const ticksPerPixel = (samplesPerPixel * bpm * PPQN) / (60 * sampleRate);
      return (i) =>
        computeMusicalTicks({
          meterEntries,
          ticksPerPixel,
          ...range(i),
          ppqn: PPQN,
          pixelOf,
          labelCharWidth: charWidth,
        }).ticks;
    }

    return (i) =>
      computeTimeTicks({
        samplesPerPixel,
        sampleRate,
        width: widthX,
        ...range(i),
        labelCharWidth: charWidth,
      });
  }, [widthX, samplesPerPixel, sampleRate, mode, hasTempo, bpm, numerator, denominator, charWidth]);

  // The label elements of one chunk. A new `renderTick` gives new labels and
  // leaves `chunkTicks`, and so the canvases, alone.
  const renderChunkLabels = useMemo(
    () =>
      (chunkIndex: number): ReactNode =>
        chunkTicks(chunkIndex).map(({ pixel, type, label }) => {
          if (label === undefined) return null;
          const key = `${mode}-${pixel}`;
          return renderTick ? (
            <React.Fragment key={key}>{renderTick(label, pixel)}</React.Fragment>
          ) : (
            <RulerLabel
              key={key}
              $left={pixel}
              $major={type === 'major'}
              $forcedColors={forcedColors}
            >
              {label}
            </RulerLabel>
          );
        }),
    [chunkTicks, renderTick, mode, forcedColors]
  );

  return (
    <StyledTimeScale
      widthX={widthX}
      chunkTicks={chunkTicks}
      renderChunkLabels={renderChunkLabels}
    />
  );
};
