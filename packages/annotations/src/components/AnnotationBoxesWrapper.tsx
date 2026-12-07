import React, { FunctionComponent } from 'react';
import styled from 'styled-components';
import { DEFAULT_ANNOTATION_LANE_HEIGHT } from '@waveform-playlist/core';

interface ContainerProps {
  readonly $height: number;
  readonly $width?: number;
}

const Container = styled.div.attrs<ContainerProps>((props) => ({
  style: {
    height: `${props.$height}px`,
    width: props.$width !== undefined ? `${props.$width}px` : undefined,
  },
}))<ContainerProps>`
  position: relative;
  background: transparent;
  z-index: 110;
`;

const BoxesContainer = styled.div`
  position: relative;
  height: 100%;
`;

export interface AnnotationBoxesWrapperProps {
  className?: string;
  children?: React.ReactNode;
  /** Height of the row in pixels. Default: 32 (core's `DEFAULT_ANNOTATION_LANE_HEIGHT`). */
  height?: number;
  width?: number;
}

export const AnnotationBoxesWrapper: FunctionComponent<AnnotationBoxesWrapperProps> = ({
  children,
  className,
  height = DEFAULT_ANNOTATION_LANE_HEIGHT,
  width,
}) => {
  return (
    <Container className={className} $height={height} $width={width}>
      <BoxesContainer>{children}</BoxesContainer>
    </Container>
  );
};
