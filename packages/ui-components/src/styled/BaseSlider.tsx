import styled from 'styled-components';
import type { InputHTMLAttributes, PointerEvent } from 'react';
import {
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  SLIDER_TOUCH_ACTION,
  followSliderTouch,
} from '@waveform-playlist/core';
import { focusRing } from './focusRing';

/** Off the thumb, which is 5 px higher than the line on each side. */
const RING_OFFSET = 6;

/**
 * BaseSlider - Themed range input for volume controls, etc.
 *
 * Uses theme values for consistent styling across light/dark modes.
 * Provides custom styling for the track and thumb, and core's system colours
 * for both in forced colours. A finger that scrolls the page from it leaves
 * its value as it was (core's `followSliderTouch`, #1293).
 */
export const BaseSlider = styled.input.attrs(
  ({ onPointerDownCapture }: InputHTMLAttributes<HTMLInputElement>) => ({
    type: 'range',
    onPointerDownCapture: (event: PointerEvent<HTMLInputElement>) => {
      followSliderTouch(event.currentTarget, event.nativeEvent);
      onPointerDownCapture?.(event);
    },
  })
)`
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 6px;
  background: ${(props) => props.theme.sliderTrackColor};
  border-radius: 3px;
  cursor: pointer;
  touch-action: ${SLIDER_TOUCH_ACTION};

  /* WebKit (Chrome, Safari) */
  &::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 16px;
    height: 16px;
    background: ${(props) => props.theme.sliderThumbColor};
    border: 2px solid ${(props) => props.theme.inputBackground};
    border-radius: 50%;
    cursor: pointer;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
    transition:
      transform 0.15s ease,
      box-shadow 0.15s ease;
  }

  &::-webkit-slider-thumb:hover {
    transform: scale(1.1);
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.3);
  }

  /* Firefox */
  &::-moz-range-thumb {
    width: 16px;
    height: 16px;
    background: ${(props) => props.theme.sliderThumbColor};
    border: 2px solid ${(props) => props.theme.inputBackground};
    border-radius: 50%;
    cursor: pointer;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
    transition:
      transform 0.15s ease,
      box-shadow 0.15s ease;
  }

  &::-moz-range-thumb:hover {
    transform: scale(1.1);
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.3);
  }

  &::-moz-range-track {
    background: ${(props) => props.theme.sliderTrackColor};
    border-radius: 3px;
    height: 6px;
  }

  ${focusRing(RING_OFFSET)}

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  &:disabled::-webkit-slider-thumb {
    cursor: not-allowed;
  }

  &:disabled::-moz-range-thumb {
    cursor: not-allowed;
  }

  /* Forced colours would paint the track and the thumb, both backgrounds, in
     the page colour (#1149): core's system colours instead, the thumb ringed
     with the page colour so it stays apart from the track. The opt-out would
     keep the browser's focus ring in its own colour: core's focus-ring colour.
     All !important: after the opt-out an app's own rule would show. */
  @media ${FORCED_COLORS_QUERY} {
    forced-color-adjust: none !important;
    background: ${FORCED_SYSTEM_COLORS.sliderTrack} !important;

    &:focus-visible {
      outline: 2px solid ${FORCED_SYSTEM_COLORS.focusRing} !important;
    }

    &::-webkit-slider-thumb {
      background: ${FORCED_SYSTEM_COLORS.sliderThumb} !important;
      border: 2px solid Canvas !important;
      box-shadow: none !important;
    }

    &::-moz-range-thumb {
      background: ${FORCED_SYSTEM_COLORS.sliderThumb} !important;
      border: 2px solid Canvas !important;
      box-shadow: none !important;
    }

    /* The line is the input's own background here. */
    &::-webkit-slider-runnable-track {
      background: transparent !important;
    }

    &::-moz-range-track {
      background: ${FORCED_SYSTEM_COLORS.sliderTrack} !important;
    }

    /* The focused thumb: a Highlight ring. */
    &:focus::-webkit-slider-thumb {
      border-color: Highlight !important;
    }

    &:focus::-moz-range-thumb {
      border-color: Highlight !important;
    }
  }
`;
