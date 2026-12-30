import React, { FunctionComponent, useMemo } from 'react';
import styled, { useTheme } from 'styled-components';
import {
  DEFAULT_FADE_TYPE,
  fadeCurvePaths,
  FORCED_COLORS_QUERY,
  FORCED_FADE_FILL_OPACITY,
  FORCED_SYSTEM_COLORS,
} from '@waveform-playlist/core';
import type { FadeType } from '@waveform-playlist/core';
import { defaultTheme, type WaveformTheme } from '../wfpl-theme';

interface FadeContainerProps {
  readonly $left: number;
  readonly $width: number;
}

// Use .attrs() for left/width to avoid generating new CSS classes on every render
const FadeContainer = styled.div.attrs<FadeContainerProps>((props) => ({
  style: {
    left: `${props.$left}px`,
    width: `${props.$width}px`,
  },
}))<FadeContainerProps>`
  position: absolute;
  top: 0;
  bottom: 0;
  pointer-events: none;
  z-index: 50;
`;

const FadeSvg = styled.svg`
  width: 100%;
  height: 100%;
  display: block;
`;

/* Chromium does not force the fill of an SVG path, so in forced colours the
   fade kept its own colour. There a stylesheet rule, which wins over the
   `fill` attribute, draws the faded part as a see-through fill of a system
   colour (`fill-opacity`, so `fill` stays the same token as the line's
   `stroke`) and a solid line along the curve (#1140). */
const FadeArea = styled.path`
  @media ${FORCED_COLORS_QUERY} {
    forced-color-adjust: none;
    fill: ${FORCED_SYSTEM_COLORS.fade};
    fill-opacity: ${FORCED_FADE_FILL_OPACITY};
  }
`;

/* A 1 px line along the curve, in the theme's `fadeCurveColor` (its
   `stroke` attribute), and in forced colours in the system colour. The
   stroke does not scale with the stretched viewBox, so it stays 1 px. The
   fill alone is under 3:1 against what it covers (WCAG 1.4.11): the line
   shows the curve. */
const FadeCurve = styled.path`
  stroke-width: 1px;
  vector-effect: non-scaling-stroke;
  @media ${FORCED_COLORS_QUERY} {
    forced-color-adjust: none;
    stroke: ${FORCED_SYSTEM_COLORS.fade};
  }
`;

export interface FadeOverlayProps {
  /** Position in pixels from the start of the clip */
  left: number;
  /** Width of the fade region in pixels */
  width: number;
  /** Type of fade: fadeIn or fadeOut */
  type: 'fadeIn' | 'fadeOut';
  /** Fade curve type; none is core's `DEFAULT_FADE_TYPE`, the curve the players play */
  curveType?: FadeType;
  /** The clip's linear gain (default 1). The curve is drawn as a fraction of
   *  it, and an exponential fade's shape depends on it: the players ramp it
   *  from an absolute floor, and play it as a line at a gain at or below
   *  that floor (core's `fadeGainAt`). */
  gain?: number;
  /**
   * The pixel of a part of the fade's time (0 to 1), where a tempo spreads that
   * time unevenly: `DrawnFade.xAt` of core's `drawnClipFades`. Another function is
   * another drawing, so keep it while nothing changes. Without it: evenly.
   */
  xAt?: (fraction: number) => number;
  /** Custom fill color (defaults to theme.fadeOverlayColor); not read in forced colours */
  color?: string;
}

const FADE_PATH_HEIGHT = 100;

/**
 * FadeOverlay component - Visual indicator for fade in/out regions on clips
 *
 * Renders a semi-transparent overlay with a curved shape indicating
 * the fade envelope, and a 1 px line along the curve (the theme's
 * `fadeCurveColor`, else its `clipBoundaryColor`). The shape is core's
 * `fadeCurvePaths`, the curve the players play. In
 * forced colours: a see-through `GrayText` fill and a 1 px `GrayText` line
 * along the curve (core's `FORCED_SYSTEM_COLORS.fade`).
 */
export const FadeOverlay: FunctionComponent<FadeOverlayProps> = ({
  left,
  width,
  type,
  curveType = DEFAULT_FADE_TYPE,
  gain = 1,
  xAt,
  color,
}) => {
  const theme = useTheme() as WaveformTheme;

  // The path depends only on width, curve, gain and `xAt`; left and colour change far
  // more often (a clip being dragged re-renders its overlays on every pointermove).
  const paths = useMemo(
    () =>
      width >= 1
        ? fadeCurvePaths({
            width,
            height: FADE_PATH_HEIGHT,
            type: curveType,
            side: type,
            gain,
            xAt,
          })
        : null,
    [width, curveType, type, gain, xAt]
  );

  // Don't render if width is too small
  if (!paths) return null;

  // Use color prop, then theme color, then fallback
  const fillColor = color || theme?.fadeOverlayColor || defaultTheme.fadeOverlayColor;
  const lineColor =
    theme?.fadeCurveColor || theme?.clipBoundaryColor || defaultTheme.clipBoundaryColor;

  return (
    <FadeContainer $left={left} $width={width}>
      <FadeSvg viewBox={`0 0 ${width} ${FADE_PATH_HEIGHT}`} preserveAspectRatio="none">
        <FadeArea d={paths.area} fill={fillColor} data-fade-area />
        <FadeCurve d={paths.curve} fill="none" stroke={lineColor} data-fade-curve />
      </FadeSvg>
    </FadeContainer>
  );
};
