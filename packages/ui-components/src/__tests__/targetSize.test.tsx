// #1111: the track controls' pointer targets are core's minimum (WCAG 2.5.8).
// The drawn sizes are measured in a browser: e2e/target-size.spec.ts.
import React from 'react';
import { render, cleanup, screen } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider } from 'styled-components';
import { INSET_FOCUS_RING_OFFSET, MIN_TARGET_SIZE } from '@waveform-playlist/core';
import { Button } from '../components/TrackControls/Button';
import { CloseButton } from '../components/TrackControls/CloseButton';
import { ReorderRail } from '../components/TrackControls/ReorderRail';
import { Slider } from '../components/TrackControls/Slider';
import { TrackMenu } from '../components/TrackMenu';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

const noop = () => {};
const SIZE = `${MIN_TARGET_SIZE}px`;

const mount = (ui: React.ReactElement) =>
  render(<ThemeProvider theme={defaultTheme}>{ui}</ThemeProvider>);

describe('pointer target sizes of the track controls', () => {
  it.each([
    ['Button', <Button key="b">Mute</Button>],
    ['CloseButton', <CloseButton key="c" onClick={noop} />],
    ['TrackMenu', <TrackMenu key="m" items={[]} />],
  ])('%s is at least the minimum each way', (_name, ui) => {
    mount(ui);
    const { minWidth, minHeight, boxSizing } = getComputedStyle(screen.getByRole('button'));
    expect([minWidth, minHeight, boxSizing]).toEqual([SIZE, SIZE, 'border-box']);
  });

  it('the three buttons of the reorder rail are the minimum and touch', () => {
    mount(<ReorderRail onMoveUp={noop} onMoveDown={noop} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(3);
    for (const button of buttons) {
      const { width, height, boxSizing } = getComputedStyle(button);
      expect([width, height, boxSizing]).toEqual([SIZE, SIZE, 'border-box']);
    }
    expect(getComputedStyle(buttons[0].parentElement!).gap).toBe('');
  });

  it('a track slider is as high as the minimum, with a transparent box', () => {
    mount(<Slider aria-label="Volume" />);
    const { height, minWidth, margin, backgroundColor } = getComputedStyle(
      screen.getByRole('slider')
    );
    expect([height, minWidth, margin]).toEqual([SIZE, SIZE, '0px 2px']);
    expect(['transparent', 'rgba(0, 0, 0, 0)']).toContain(backgroundColor);
  });

  it("the controls at the panel's edge draw their focus ring inside", () => {
    mount(
      <>
        <CloseButton onClick={noop} />
        <ReorderRail onMoveUp={noop} onMoveDown={noop} />
        <Slider aria-label="Volume" />
      </>
    );
    const rules = Array.from(document.styleSheets).flatMap((sheet) => Array.from(sheet.cssRules));
    const inset = rules.filter(
      (rule): rule is CSSStyleRule =>
        rule instanceof CSSStyleRule &&
        rule.style.getPropertyValue('outline-offset') === `${INSET_FOCUS_RING_OFFSET}px`
    );
    for (const control of [...screen.getAllByRole('button'), screen.getByRole('slider')]) {
      expect(
        inset.some((rule) => control.matches(rule.selectorText.replace(':focus-visible', ''))),
        control.getAttribute('aria-label') ?? ''
      ).toBe(true);
    }
  });
});
