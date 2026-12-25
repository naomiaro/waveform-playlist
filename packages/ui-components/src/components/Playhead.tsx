import React, { useRef, useEffect, useLayoutEffect } from 'react';
import styled, { css } from 'styled-components';
import {
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  playheadEdgeCss,
  snapToDevicePixel,
  snapWidthToDevicePixel,
} from '@waveform-playlist/core';
import { useDevicePixelRatio } from '../contexts/DevicePixelRatio';

/**
 * Forced colours force a background to the page colour, which hid the line:
 * there it takes a system colour (#1140).
 */
const forcedPlayheadFill = css`
  @media ${FORCED_COLORS_QUERY} {
    forced-color-adjust: none;
    background: ${FORCED_SYSTEM_COLORS.playhead};
  }
`;

/**
 * Width in pixels of the line of both exported playheads. What React renders
 * is the exact width and position, the same on a server as in the browser; a
 * layout effect then writes them on whole device pixels. A value that depends
 * on the ratio must not be rendered: a server does not know the ratio, and
 * hydration keeps the server's style.
 */
const LINE_WIDTH = 2;

interface PlayheadLineProps {
  readonly $position: number;
  readonly $color: string;
  readonly $edgeColor?: string;
}

const PlayheadLine = styled.div.attrs<PlayheadLineProps>((props) => ({
  style: {
    transform: `translate3d(${props.$position}px, 0, 0)`,
  },
}))<PlayheadLineProps>`
  position: absolute;
  top: 0;
  left: 0;
  width: ${LINE_WIDTH}px;
  background: ${(props) => props.$color};
  height: 100%;
  z-index: 100; /* Above clips (10), fades (50) and the selection (60) beside it; the track controls are outside the scroll area */
  pointer-events: none;
  will-change: transform;
  ${(props) => playheadEdgeCss(props.$color, props.$edgeColor)}
  ${forcedPlayheadFill}
`;

/**
 * Props passed to a `renderPlayhead` function (and taken by `Playhead` and
 * `PlayheadWithMarker`).
 * The same seven under `WebAudioProvider` and
 * `MediaElementProvider`. The raw playback position is not a prop: a playhead
 * that needs it calls `usePlaybackRefs()` from `@waveform-playlist/browser`
 * and reads `currentTimeRef`. Engine values (`getPlaybackTime`,
 * `getAudioContextTime`, `playbackStartTimeRef`, `audioStartPositionRef`) are
 * not props either: a playhead for `WebAudioProvider` that needs them calls
 * `useEngineRefs()` from `@waveform-playlist/browser`.
 */
export interface PlayheadProps {
  /** Position in pixels from left edge (only valid when not playing) */
  position: number;
  /** Playhead color (default: #ff0000) */
  color?: string;
  /**
   * The 1 px edge on each side of the line: the theme's `playheadEdgeColor`.
   * Unset or empty, the built-in playheads take black or white, whichever
   * contrasts more with `color`.
   */
  edgeColor?: string;
  /** Whether audio is currently playing */
  isPlaying: boolean;
  /**
   * Ref to the time a playhead should be drawn at, in seconds. Under
   * `WebAudioProvider`, while playing, it is the audible time (raw
   * minus output latency and look-ahead), and at rest the commanded position
   * (seek, pause, stop). Under `MediaElementProvider` it is the same
   * ref as `usePlaybackRefs().currentTimeRef`. The provider keeps it current
   * on every frame of playback, so a playhead that reads it stays in step with
   * the progress fill.
   */
  visualTimeRef: React.RefObject<number>;
  /** Samples per pixel - for converting time to pixels */
  samplesPerPixel: number;
  /** Sample rate - for converting time to pixels */
  sampleRate: number;
}

/**
 * Type for custom playhead render functions.
 * Receives position, color, and animation refs for smooth 60fps animation.
 * Custom playheads should use requestAnimationFrame with the refs during playback.
 */
export type RenderPlayheadFunction = (props: PlayheadProps) => React.ReactNode;

/**
 * A 2 px vertical line at `position`, for `renderPlayhead`. Not the playhead
 * `<WaveformPlayhead>` draws without `renderPlayhead`: that is browser's own
 * line, `progressBarWidth` wide and moved by the provider's animation loop.
 * Uses a transform for the position, on the nearest whole device pixel.
 */
export const Playhead: React.FC<PlayheadProps> = ({ position, color = '#ff0000', edgeColor }) => {
  const lineRef = useRef<HTMLDivElement>(null);
  const devicePixelRatio = useDevicePixelRatio();

  useLayoutEffect(() => {
    if (!lineRef.current) return;
    const px = snapToDevicePixel(position, devicePixelRatio);
    lineRef.current.style.transform = `translate3d(${px}px, 0, 0)`;
    lineRef.current.style.width = `${snapWidthToDevicePixel(LINE_WIDTH, devicePixelRatio)}px`;
  }, [position, devicePixelRatio]);

  return <PlayheadLine ref={lineRef} $position={position} $color={color} $edgeColor={edgeColor} />;
};

// === Custom Playhead Variants ===

const PlayheadWithMarkerContainer = styled.div<{ $color: string }>`
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
  z-index: 100; /* Above clips (10), fades (50) and the selection (60) beside it; the track controls are outside the scroll area */
  pointer-events: none;
  will-change: transform;
`;

const MarkerTriangle = styled.div<{ $color: string }>`
  position: absolute;
  top: -10px;
  left: -6px;
  width: 0;
  height: 0;
  border-left: 7px solid transparent;
  border-right: 7px solid transparent;
  border-top: 10px solid ${(props) => props.$color};

  @media ${FORCED_COLORS_QUERY} {
    forced-color-adjust: none;
    border-top-color: ${FORCED_SYSTEM_COLORS.playhead};
  }
`;

const MarkerLine = styled.div<Omit<PlayheadLineProps, '$position'>>`
  position: absolute;
  top: 0;
  left: 0;
  width: ${LINE_WIDTH}px;
  height: 100%;
  background: ${(props) => props.$color};
  ${(props) => playheadEdgeCss(props.$color, props.$edgeColor)}
  ${forcedPlayheadFill}
`;

/**
 * Playhead with a triangle marker at the top.
 * Provides better visual indication of the current position. The line has the
 * edge, the triangle has none: it is above the tracks, beside no waveform.
 * Uses requestAnimationFrame for smooth 60fps animation during playback.
 */
export const PlayheadWithMarker: React.FC<PlayheadProps> = ({
  color = '#ff0000',
  edgeColor,
  isPlaying,
  visualTimeRef,
  samplesPerPixel,
  sampleRate,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const animationFrameRef = useRef<number | null>(null);
  const devicePixelRatio = useDevicePixelRatio();

  useLayoutEffect(() => {
    if (!lineRef.current) return;
    lineRef.current.style.width = `${snapWidthToDevicePixel(LINE_WIDTH, devicePixelRatio)}px`;
  }, [devicePixelRatio]);

  useEffect(() => {
    const updatePosition = () => {
      if (containerRef.current) {
        // visualTimeRef is what the progress fill is drawn from: under
        // WebAudioProvider the audible time while playing and the commanded
        // position at rest; under MediaElementProvider the same ref as
        // usePlaybackRefs().currentTimeRef. The provider updates it on every
        // frame of playback and on seek, pause and stop.
        const time = visualTimeRef.current;
        const pos = snapToDevicePixel((time * sampleRate) / samplesPerPixel, devicePixelRatio);
        containerRef.current.style.transform = `translate3d(${pos}px, 0, 0)`;
      }

      if (isPlaying) {
        animationFrameRef.current = requestAnimationFrame(updatePosition);
      }
    };

    if (isPlaying) {
      animationFrameRef.current = requestAnimationFrame(updatePosition);
    } else {
      updatePosition();
    }

    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
    };
  }, [isPlaying, sampleRate, samplesPerPixel, visualTimeRef, devicePixelRatio]);

  // Update position when stopped (for seeks)
  useEffect(() => {
    if (!isPlaying && containerRef.current) {
      const time = visualTimeRef.current;
      const pos = snapToDevicePixel((time * sampleRate) / samplesPerPixel, devicePixelRatio);
      containerRef.current.style.transform = `translate3d(${pos}px, 0, 0)`;
    }
  });

  return (
    <PlayheadWithMarkerContainer ref={containerRef} $color={color}>
      <MarkerTriangle $color={color} />
      <MarkerLine ref={lineRef} $color={color} $edgeColor={edgeColor} />
    </PlayheadWithMarkerContainer>
  );
};
