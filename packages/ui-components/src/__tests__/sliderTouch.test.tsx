// @vitest-environment jsdom
//
// A finger that scrolls the page from a slider leaves its value (#1293), in
// every slider made from `BaseSlider`: core's `followSliderTouch`, whose rules
// are tested in core, under React's controlled inputs. jsdom moves no thumb:
// the tests set the value as the browser does, past React's own setter.
import React, { useState } from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SLIDER_TOUCH_ACTION } from '@waveform-playlist/core';
import { BaseSlider } from '../styled/BaseSlider';
import { Slider } from '../components/TrackControls/Slider';
import { MasterVolumeControl } from '../components/MasterVolumeControl';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

const finger = { pointerId: 5, pointerType: 'touch', bubbles: true };

/** The browser puts the thumb where the finger landed. */
function browserSets(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
}

type Heard = (value: number) => void;
const own = (Part: typeof BaseSlider) =>
  function OwnSlider({ heard }: { heard: Heard }) {
    const [value, setValue] = useState(100);
    return (
      <Part
        min="0"
        max="100"
        value={value}
        onChange={(e) => {
          setValue(Number(e.target.value));
          heard(Number(e.target.value));
        }}
      />
    );
  };
function Master({ heard }: { heard: Heard }) {
  const [volume, setVolume] = useState(1);
  return (
    <MasterVolumeControl
      volume={volume}
      onChange={(next) => {
        setVolume(next);
        heard(next * 100);
      }}
    />
  );
}

const sliders: Array<[string, React.FC<{ heard: Heard }>]> = [
  ['BaseSlider', own(BaseSlider)],
  ['Slider', own(Slider as typeof BaseSlider)],
  ['MasterVolumeControl', Master],
];

describe.each(sliders)('%s under a finger', (_name, Part) => {
  function mount() {
    const heard = vi.fn<Heard>();
    const { getByRole } = render(
      <ThemeProvider theme={defaultTheme}>
        <Part heard={heard} />
      </ThemeProvider>
    );
    return { heard, input: getByRole('slider') as HTMLInputElement };
  }

  it('a scroll leaves the value and calls no onChange', () => {
    const { heard, input } = mount();
    fireEvent.pointerDown(input, { ...finger, clientX: 50, clientY: 50 });
    browserSets(input, '20');
    fireEvent.pointerCancel(input, { ...finger, clientX: 50, clientY: 30 });
    fireEvent.touchEnd(input);
    expect(input.value).toBe('100');
    expect(heard).not.toHaveBeenCalled();
  });

  it('a tap calls onChange once', () => {
    const { heard, input } = mount();
    fireEvent.pointerDown(input, { ...finger, clientX: 50, clientY: 50 });
    browserSets(input, '20');
    fireEvent.pointerUp(input, { ...finger, clientX: 50, clientY: 50 });
    expect(heard.mock.calls).toEqual([[20]]);
    expect(input.value).toBe('20');
  });

  it('leaves a vertical pan and a pinch to the page', () => {
    const { input } = mount();
    expect(getComputedStyle(input).getPropertyValue('touch-action')).toBe(SLIDER_TOUCH_ACTION);
  });
});

it("an app's own onPointerDownCapture is still called", () => {
  const onPointerDownCapture = vi.fn();
  const { getByRole } = render(
    <ThemeProvider theme={defaultTheme}>
      <Slider defaultValue={1} onPointerDownCapture={onPointerDownCapture} />
    </ThemeProvider>
  );
  fireEvent.pointerDown(getByRole('slider'), finger);
  expect(onPointerDownCapture).toHaveBeenCalledOnce();
});
