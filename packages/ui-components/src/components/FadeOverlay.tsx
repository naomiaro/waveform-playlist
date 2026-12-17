import React, { FunctionComponent, useMemo } from 'react';
import styled, { useTheme } from 'styled-components';
import {
  DEFAULT_FADE_TYPE,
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
  /** Custom fill color (defaults to theme.fadeOverlayColor); not read in forced colours */
  color?: string;
}

const FADE_PATH_HEIGHT = 100;

/** Two decimals is well below a device pixel at any zoom the overlay is drawn at. */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * The points of a fade in curve, `x,y` from left to right.
 * Always the fadeIn shape - fadeOut is achieved by CSS transform scaleX(-1)
 *
 * The curve shows: more overlay at start (audio quiet), less overlay at end (audio full)
 */
function generateFadePoints(width: number, height: number, curveType: FadeType): string[] {
  const points: string[] = [];
  const numPoints = Math.max(20, Math.min(width, 100)); // More points for smoother curves

  for (let i = 0; i <= numPoints; i++) {
    const x = (i / numPoints) * width;
    const progress = i / numPoints; // 0 to 1

    // Apply curve transformation based on type
    let curvedProgress: number;
    switch (curveType) {
      case 'linear':
        curvedProgress = progress;
        break;
      case 'exponential':
        curvedProgress = progress * progress;
        break;
      case 'sCurve':
        // S-curve using sine
        curvedProgress = (1 - Math.cos(progress * Math.PI)) / 2;
        break;
      case 'logarithmic':
        // Logarithmic curve (more natural for audio)
        curvedProgress = Math.log10(1 + progress * 9) / Math.log10(10);
        break;
      default:
        // Not a curve type (an untyped caller): the default curve.
        return generateFadePoints(width, height, DEFAULT_FADE_TYPE);
    }

    // fadeIn: starts covered (y near 0), ends uncovered (y near height)
    // Y=0 is top of SVG, Y=height is bottom
    // We draw the curve edge, then fill above it
    const y = (1 - curvedProgress) * height;
    points.push(`${round2(x)},${round2(y)}`);
  }

  return points;
}

/** The faded area (closed) and the curve alone (open), for one width and curve. */
function generateFadePaths(
  width: number,
  height: number,
  curveType: FadeType
): { area: string; curve: string } {
  const curve = generateFadePoints(width, height, curveType).join(' L ');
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
  color,
}) => {
  const theme = useTheme() as WaveformTheme;

  // The path depends only on width and curve; left and colour change far more often
  // (a clip being dragged re-renders its overlays on every pointermove).
  const paths = useMemo(
    () => (width < 1 ? null : generateFadePaths(width, FADE_PATH_HEIGHT, curveType)),
    [width, curveType]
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
