import type { TrackId } from '@waveform-playlist/core';
import React, { FunctionComponent, ReactNode } from 'react';
import styled from 'styled-components';
import { useWaveformViewInfo } from '../contexts/WaveformViewInfo';
import { CLIP_HEADER_HEIGHT } from './ClipHeader';

interface ContainerProps {
  readonly $numChannels: number;
  readonly $waveHeight: number;
  readonly $width?: number;
}

interface ContainerWithHeaderProps extends ContainerProps {
  readonly $hasClipHeaders: boolean;
}

const Container = styled.div.attrs<ContainerWithHeaderProps>((props) => ({
  style: {
    height: `${props.$waveHeight * props.$numChannels + (props.$hasClipHeaders ? CLIP_HEADER_HEIGHT : 0)}px`,
    width: props.$width !== undefined ? `${props.$width}px` : undefined,
  },
}))<ContainerWithHeaderProps>`
  position: relative;
`;

interface ChannelContainerProps {
  readonly $backgroundColor?: string;
  readonly $isSelected?: boolean;
  readonly $selectedBackgroundColor?: string;
}
const ChannelContainer = styled.div<ChannelContainerProps>`
  position: relative;
  background: ${(props) => {
    if (props.$isSelected) {
      // A given selected colour wins as given, '' included.
      return (
        props.$selectedBackgroundColor ??
        (props.theme.selectedTrackBackground || props.$backgroundColor || 'transparent')
      );
    }
    return props.$backgroundColor || 'transparent';
  }};
  height: 100%;
`;

export interface TrackProps {
  className?: string;
  children?: ReactNode;
  numChannels: number;
  backgroundColor?: string;
  width?: number; // Total width of the track (for consistent backgrounds across tracks)
  hasClipHeaders?: boolean; // Whether clips have headers (for multi-clip editing)
  onClick?: () => void; // Called when track is clicked (for track selection)
  trackId?: TrackId; // Track ID for identifying which track was clicked
  isSelected?: boolean; // Whether this track is currently selected (for visual feedback)
  selectedBackgroundColor?: string; // Background of a selected track, instead of theme.selectedTrackBackground
}

export const Track: FunctionComponent<TrackProps> = ({
  numChannels,
  children,
  className,
  backgroundColor,
  width,
  hasClipHeaders = false,
  onClick,
  trackId,
  isSelected = false,
  selectedBackgroundColor,
}) => {
  const { waveHeight } = useWaveformViewInfo();
  return (
    <Container
      $numChannels={numChannels}
      className={className}
      $waveHeight={waveHeight}
      $width={width}
      $hasClipHeaders={hasClipHeaders}
    >
      <ChannelContainer
        $backgroundColor={backgroundColor}
        $isSelected={isSelected}
        $selectedBackgroundColor={selectedBackgroundColor}
        onClick={onClick}
        data-track-id={trackId}
      >
        {children}
      </ChannelContainer>
    </Container>
  );
};
