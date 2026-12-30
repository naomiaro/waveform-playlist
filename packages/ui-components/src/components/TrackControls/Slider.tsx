import styled from 'styled-components';
import {
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  INSET_FOCUS_RING_OFFSET,
  MIN_TARGET_SIZE,
  UNAVAILABLE_TRACK_BUTTON_SHARE,
} from '@waveform-playlist/core';
import { BaseSlider } from '../../styled/index';

/**
 * TrackControls Slider - Compact slider for volume/pan controls
 *
 * Extends BaseSlider with track-specific styling:
 * - Smaller thumb and track for compact layout
 * - The thumb (theme's sliderThumbColor) is ringed with inputBackground, so
 *   it stands apart from the track whatever their colours; the track is 3:1
 *   against the controls and the ring (#818)
 * - The input is 24 px high (core's `MIN_TARGET_SIZE`), the pointer target,
 *   and transparent: the 5 px line is drawn by the track pseudo-elements
 */
export const Slider = styled(BaseSlider)`
  width: 75%;
  min-width: ${MIN_TARGET_SIZE}px;
  height: ${MIN_TARGET_SIZE}px;
  margin: 0 2px;
  background: transparent;

  /* Inside: two sliders touch, and the panel clips at its edge. */
  &:focus-visible {
    outline-offset: ${INSET_FOCUS_RING_OFFSET}px;
  }

  &::-webkit-slider-thumb {
    box-sizing: border-box;
    width: 14px;
    height: 14px;
    background: ${(props) => props.theme.sliderThumbColor};
    border: 2px solid ${(props) => props.theme.inputBackground};
    margin-top: -4.5px;
    cursor: ew-resize;
  }

  &::-moz-range-thumb {
    box-sizing: border-box;
    width: 14px;
    height: 14px;
    background: ${(props) => props.theme.sliderThumbColor};
    border: 2px solid ${(props) => props.theme.inputBackground};
    cursor: ew-resize;
  }

  &::-webkit-slider-runnable-track {
    height: 5px;
    background: ${(props) => props.theme.sliderTrackColor};
    border-radius: 3px;
  }

  &::-moz-range-track {
    height: 5px;
    background: ${(props) => props.theme.sliderTrackColor};
    border-radius: 3px;
  }

  /* Core's track share, as dawcore's track sliders (a disabled slider has
     no focus, so an opacity on it fades no ring). */
  &:disabled {
    opacity: ${UNAVAILABLE_TRACK_BUTTON_SHARE / 100};
    cursor: not-allowed;
  }

  &:disabled::-webkit-slider-thumb {
    cursor: not-allowed;
  }

  &:disabled::-moz-range-thumb {
    cursor: not-allowed;
  }

  /* Forced colours (#1149): BaseSlider's opt-out, redone for this slider's
     track and thumb, which would otherwise be the page colour. */
  @media ${FORCED_COLORS_QUERY} {
    background: transparent !important;

    &::-webkit-slider-runnable-track,
    &:focus::-webkit-slider-runnable-track {
      background: ${FORCED_SYSTEM_COLORS.sliderTrack} !important;
    }

    &::-moz-range-track,
    &:focus::-moz-range-track {
      background: ${FORCED_SYSTEM_COLORS.sliderTrack} !important;
    }

    /* The thumb's ring in the page colour, as the theme's in inputBackground. */
    &::-webkit-slider-thumb {
      background: ${FORCED_SYSTEM_COLORS.sliderThumb} !important;
      border: 2px solid Canvas !important;
    }

    &::-moz-range-thumb {
      background: ${FORCED_SYSTEM_COLORS.sliderThumb} !important;
      border: 2px solid Canvas !important;
    }

    /* The focused thumb: a Highlight ring. */
    &:focus::-webkit-slider-thumb {
      border-color: Highlight !important;
    }

    /* Its own rule: a list naming an unknown pseudo-element is dropped whole. */
    &:focus::-moz-range-thumb {
      border-color: Highlight !important;
    }
  }
`;
