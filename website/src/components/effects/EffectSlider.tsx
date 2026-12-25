import type { PointerEvent } from 'react';
import styled from 'styled-components';
import {
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  SLIDER_TOUCH_ACTION,
  followSliderTouch,
} from '@waveform-playlist/core';

/**
 * A parameter's slider, in the master rack and in a track's dialog. The track
 * and the thumb are backgrounds, which forced colours take away: there they
 * are drawn in system colours, and so is the focus ring.
 */
export const EffectSlider = styled.input.attrs({
  type: 'range',
  onPointerDownCapture: (e: PointerEvent<HTMLInputElement>) =>
    followSliderTouch(e.currentTarget, e.nativeEvent),
})`
  touch-action: ${SLIDER_TOUCH_ACTION};
  width: 100%;
  height: 6px;
  border-radius: 3px;
  background: var(--ifm-color-emphasis-200, #e0e0e0);
  -webkit-appearance: none;
  appearance: none;
  cursor: pointer;

  &::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--ifm-color-primary, #3578e5);
    transition: transform 0.1s;
  }

  &::-webkit-slider-thumb:hover {
    transform: scale(1.1);
  }

  &::-moz-range-thumb {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--ifm-color-primary, #3578e5);
    border: none;
  }

  @media ${FORCED_COLORS_QUERY} {
    forced-color-adjust: none;
    background: ${FORCED_SYSTEM_COLORS.sliderTrack};

    &:focus-visible {
      outline: 2px solid ${FORCED_SYSTEM_COLORS.focusRing};
      outline-offset: 6px;
    }

    &::-webkit-slider-thumb {
      background: ${FORCED_SYSTEM_COLORS.sliderThumb};
    }

    &::-moz-range-thumb {
      background: ${FORCED_SYSTEM_COLORS.sliderThumb};
    }
  }
`;
