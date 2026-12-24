import React, { useRef, useEffect, useLayoutEffect, useId } from 'react';
import styled from 'styled-components';
import {
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  playheadEdgeCss,
  snapToDevicePixel,
  snapWidthToDevicePixel,
} from '@waveform-playlist/core';
import { useDevicePixelRatio, useWaveformViewInfo } from '@waveform-playlist/ui-components';
import {
  useCurrentTime,
  useAudioSettings,
  useZoom,
  usePlaybackRefs,
  useIsPlaying,
} from '../contexts/providerContexts';

// The colour is in the rule, not the inline style, so the forced-colours rule
// below can replace it; it changes only with the theme.
interface PlayheadLineProps {
  $color: string;
  $edgeColor?: string;
  /** The exact width; the component writes it on whole device pixels. */
  $width: number;
}

const PlayheadLine = styled.div<PlayheadLineProps>`
  position: absolute;
  top: 0;
  left: 0;
  width: ${(props) => props.$width}px;
  height: 100%;
  background: ${(props) => props.$color};
  z-index: 100; /* Above clips (10), fades (50) and the selection (60); the track controls are outside the scroll area */
  pointer-events: none;
  will-change: transform;
  ${(props) => playheadEdgeCss(props.$color, props.$edgeColor)}

  /* Forced colours force a background to the page colour, which hid the
     line: there it takes a system colour (#1140). */
  @media ${FORCED_COLORS_QUERY} {
    forced-color-adjust: none;
    background: ${FORCED_SYSTEM_COLORS.playhead};
  }
`;

interface AnimatedPlayheadProps {
  color?: string;
  /** The edge on each side of the line. Unset: black or white, by `color`. */
  edgeColor?: string;
}

/**
 * The default playhead, under either provider. During playback the provider's
 * animation loop moves it (a registered frame callback, no loop of its own);
 * at rest it is placed after each render. It is drawn on whole device pixels.
 */
export const AnimatedPlayhead: React.FC<AnimatedPlayheadProps> = ({
  color = '#ff0000',
  edgeColor,
}) => {
  const playheadRef = useRef<HTMLDivElement>(null);
  // Per instance: two visualizations under one provider each have a playhead,
  // and the registry keeps one callback per id.
  const frameCallbackId = useId();

  const { visualTimeRef, registerFrameCallback, unregisterFrameCallback } = usePlaybackRefs();
  const { isPlaying } = useIsPlaying();
  // Subscribed for the re-render only: the resting-position effect below
  // reads the refs.
  useCurrentTime();
  const { sampleRate } = useAudioSettings();
  // The view option, published by the root (#689).
  const { progressBarWidth } = useWaveformViewInfo();
  const { samplesPerPixel } = useZoom();
  // A change of the ratio (zoom, another screen) places a resting line again.
  const devicePixelRatio = useDevicePixelRatio();

  // The width on whole device pixels is written here, not rendered: a server
  // does not know the ratio, and hydration keeps the server's style.
  useLayoutEffect(() => {
    if (!playheadRef.current) return;
    playheadRef.current.style.width = `${snapWidthToDevicePixel(progressBarWidth, devicePixelRatio)}px`;
  }, [progressBarWidth, devicePixelRatio]);

  // Register per-frame callback during playback
  useEffect(() => {
    if (isPlaying) {
      registerFrameCallback(
        frameCallbackId,
        ({ visualTime, sampleRate: sr, samplesPerPixel: spp }) => {
          if (playheadRef.current) {
            const px = snapToDevicePixel((visualTime * sr) / spp, devicePixelRatio);
            playheadRef.current.style.transform = `translate3d(${px}px, 0, 0)`;
          }
        }
      );
    }
    return () => unregisterFrameCallback(frameCallbackId);
  }, [
    isPlaying,
    frameCallbackId,
    registerFrameCallback,
    unregisterFrameCallback,
    devicePixelRatio,
  ]);

  // Update position when not playing (seeks, stops, etc.) — no rAF needed.
  // Reads visualTimeRef so the static playhead lines up with audible output
  // (the pause/seek paths sync visualTimeRef when they update currentTimeRef).
  useEffect(() => {
    if (!isPlaying && playheadRef.current) {
      const time = visualTimeRef.current;
      const position = snapToDevicePixel((time * sampleRate) / samplesPerPixel, devicePixelRatio);
      playheadRef.current.style.transform = `translate3d(${position}px, 0, 0)`;
    }
  });

  return (
    <PlayheadLine
      ref={playheadRef}
      $color={color}
      $edgeColor={edgeColor}
      $width={progressBarWidth}
      data-playhead
    />
  );
};
