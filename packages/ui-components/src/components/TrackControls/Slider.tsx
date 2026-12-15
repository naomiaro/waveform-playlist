import styled from 'styled-components';
import {
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  UNAVAILABLE_TRACK_BUTTON_SHARE,
} from '@waveform-playlist/core';
import { BaseSlider } from '../../styled/index';

/**
 * TrackControls Slider - Compact slider for volume/pan controls
 *
 * Extends BaseSlider with track-specific styling:
 * - Smaller thumb and track for compact layout
 * - Uses theme's sliderThumbColor (dark goldenrod by default)
 */
export const Slider = styled(BaseSlider)`
  width: 75%;
  height: 5px;
  background: ${(props) => props.theme.sliderTrackColor};

  &::-webkit-slider-thumb {
    width: 12px;
    height: 12px;
    background: ${(props) => props.theme.sliderThumbColor};
    border: none;
    margin-top: -4px;
    cursor: ew-resize;
  }

  &::-moz-range-thumb {
    width: 12px;
    height: 12px;
    background: ${(props) => props.theme.sliderThumbColor};
    border: none;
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

  &:focus::-webkit-slider-runnable-track {
    background: ${(props) => props.theme.inputBorder};
  }

  &:focus::-moz-range-track {
    background: ${(props) => props.theme.inputBorder};
  }

  &:focus::-webkit-slider-thumb {
    border: 2px solid ${(props) => props.theme.textColor};
  }

  &:focus::-moz-range-thumb {
    border: 2px solid ${(props) => props.theme.textColor};
  }

  /* Forced colours (#1149): BaseSlider's opt-out, redone for this slider's
     track and borderless thumb, which would otherwise be the page colour. */
  @media ${FORCED_COLORS_QUERY} {
    &::-webkit-slider-runnable-track,
    &:focus::-webkit-slider-runnable-track {
      background: ${FORCED_SYSTEM_COLORS.sliderTrack};
    }

    &::-moz-range-track,
    &:focus::-moz-range-track {
      background: ${FORCED_SYSTEM_COLORS.sliderTrack};
    }

    /* The ring goes around the 12 px thumb (16 px in all), not into it. */
    &::-webkit-slider-thumb {
      box-sizing: content-box;
      background: ${FORCED_SYSTEM_COLORS.sliderThumb};
      border: 2px solid Canvas;
      margin-top: -5.5px;
    }

    &::-moz-range-thumb {
      box-sizing: content-box;
      background: ${FORCED_SYSTEM_COLORS.sliderThumb};
      border: 2px solid Canvas;
    }

    /* The focused thumb's ring, which the theme draws in the text colour. */
    &:focus::-webkit-slider-thumb {
      border-color: Highlight;
    }

    /* Its own rule: a list naming an unknown pseudo-element is dropped whole. */
    &:focus::-moz-range-thumb {
      border-color: Highlight;
    }
  }
`;
