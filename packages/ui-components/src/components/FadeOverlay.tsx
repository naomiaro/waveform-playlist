import React, { FunctionComponent, useMemo } from 'react';
import styled, { useTheme } from 'styled-components';
import {
  DEFAULT_FADE_TYPE,
  fadeGainAt,
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
} from '@waveform-playlist/core';
import type { FadeType } from '@waveform-playlist/core';
import { defaultTheme, type WaveformTheme } from '../wfpl-theme';

interface FadeContainerProps {
  readonly $left: number;
  readonly $width: number;
  readonly $type: 'fadeIn' | 'fadeOut';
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

interface FadeSvgProps {
  readonly $type: 'fadeIn' | 'fadeOut';
}

const FadeSvg = styled.svg<FadeSvgProps>`
  width: 100%;
  height: 100%;
  display: block;
  /* Flip horizontally for fadeOut - makes it mirror of fadeIn */
  transform: ${(props) => (props.$type === 'fadeOut' ? 'scaleX(-1)' : 'none')};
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
    fill-opacity: 0.3;
  }
`;

/* Drawn only in forced colours: no stroke and no fill otherwise. The stroke
   does not scale with the stretched viewBox, so it stays 1 px. */
const FadeCurve = styled.path`
  @media ${FORCED_COLORS_QUERY} {
    forced-color-adjust: none;
    stroke: ${FORCED_SYSTEM_COLORS.fade};
    stroke-width: 1px;
    vector-effect: non-scaling-stroke;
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
  /** Custom fill color (defaults to theme.fadeOverlayColor); not read in forced colours */
  color?: string;
}

const FADE_PATH_HEIGHT = 100;

/** Two decimals is well below a device pixel at any zoom the overlay is drawn at. */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * The points of the fade's curve, `x,y` from left to right, before the
 * fade-out's mirror (CSS `scaleX(-1)`): the fade-in's gain at each x, and
 * for a fade-out the gain at the mirrored x, so after the mirror both show
 * the curve the players schedule (core's `fadeGainAt`; drawn is heard).
 * More overlay where the audio is quiet.
 */
function generateFadePoints(
  width: number,
  height: number,
  curveType: FadeType,
  side: 'fadeIn' | 'fadeOut',
  clipGain: number
): string[] {
  const points: string[] = [];
  const numPoints = Math.max(20, Math.min(width, 100)); // More points for smoother curves

  for (let i = 0; i <= numPoints; i++) {
    const x = (i / numPoints) * width;
    const progress = i / numPoints; // 0 to 1
    const gain =
      side === 'fadeIn'
        ? fadeGainAt(curveType, progress, true, clipGain)
        : fadeGainAt(curveType, 1 - progress, false, clipGain);
    // Y=0 is the top of the SVG: the curve's edge, with the overlay above it.
    const y = (1 - gain) * height;
    points.push(`${round2(x)},${round2(y)}`);
  }

  return points;
}

/** The faded area (closed) and the curve alone (open), for one width, curve and gain. */
function generateFadePaths(
  width: number,
  height: number,
  curveType: FadeType,
  side: 'fadeIn' | 'fadeOut',
  clipGain: number
): { area: string; curve: string } {
  const curve = generateFadePoints(width, height, curveType, side, clipGain).join(' L ');
  // Area: start at bottom-left, draw curve, go to top-right, top-left, close
  return { area: `M 0,${height} L ${curve} L ${width},0 L 0,0 Z`, curve: `M ${curve}` };
}

/**
 * FadeOverlay component - Visual indicator for fade in/out regions on clips
 *
 * Renders a semi-transparent overlay with a curved shape indicating
 * the fade envelope. The shape follows the selected fade curve type. In
 * forced colours: a see-through `GrayText` fill and a 1 px `GrayText` line
 * along the curve (core's `FORCED_SYSTEM_COLORS.fade`).
 */
export const FadeOverlay: FunctionComponent<FadeOverlayProps> = ({
  left,
  width,
  type,
  curveType = DEFAULT_FADE_TYPE,
  gain = 1,
  color,
}) => {
  const theme = useTheme() as WaveformTheme;

  // The path depends only on width, curve and gain; left and colour change far
  // more often (a clip being dragged re-renders its overlays on every pointermove).
  const paths = useMemo(
    () => (width < 1 ? null : generateFadePaths(width, FADE_PATH_HEIGHT, curveType, type, gain)),
    [width, curveType, type, gain]
  );

  // Don't render if width is too small
  if (!paths) return null;

  // Use color prop, then theme color, then fallback
  const fillColor = color || theme?.fadeOverlayColor || defaultTheme.fadeOverlayColor;

  return (
    <FadeContainer $left={left} $width={width} $type={type}>
      <FadeSvg $type={type} viewBox={`0 0 ${width} ${FADE_PATH_HEIGHT}`} preserveAspectRatio="none">
        <FadeArea d={paths.area} fill={fillColor} data-fade-area />
        <FadeCurve d={paths.curve} fill="none" data-fade-curve />
      </FadeSvg>
    </FadeContainer>
  );
};
