// @vitest-environment jsdom
//
// The two buttons that are toggles with `aria-pressed` (the track controls'
// `Button`, `BaseControlButton`) flip once however long Enter is held; without
// it they repeat as a native button does, and so do the move buttons.
import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import styled, { ThemeProvider } from 'styled-components';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReorderRail } from '../components/TrackControls';
import { Button } from '../components/TrackControls/Button';
import { BaseControlButton } from '../styled/BaseControlButton';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

const mount = (element: React.ReactElement) =>
  render(<ThemeProvider theme={defaultTheme}>{element}</ThemeProvider>);

/** Whether the browser would press the focused button for this keydown. */
const presses = (button: HTMLElement, repeat: boolean) =>
  fireEvent.keyDown(button, { key: 'Enter', repeat });

describe.each([
  ['Button', Button],
  ['BaseControlButton', BaseControlButton as typeof Button],
])('%s: a held Enter', (_name, Component) => {
  const button = (props: React.ComponentProps<typeof Button>) =>
    mount(<Component {...props}>B</Component>).getByRole('button');

  it.each([true, false])('flips a toggle once (aria-pressed=%s)', (pressed) => {
    const toggle = button({ 'aria-pressed': pressed });
    expect(presses(toggle, false)).toBe(true);
    expect(presses(toggle, true)).toBe(false);
  });

  it('repeats on a button that is no toggle', () => {
    expect(presses(button({}), true)).toBe(true);
  });

  it("runs the app's own handlers first, both phases", () => {
    const seen: string[] = [];
    const handler = (name: string) => (event: React.KeyboardEvent) => {
      seen.push(name + ' ' + String(event.defaultPrevented));
    };
    const toggle = button({
      'aria-pressed': false,
      onKeyDown: handler('bubble'),
      onKeyDownCapture: handler('capture'),
    });
    expect(presses(toggle, true)).toBe(false);
    expect(seen).toEqual(['capture false', 'bubble false']);
  });

  it("runs the app's own capture handler when it has no other", () => {
    const own = vi.fn();
    expect(presses(button({ 'aria-pressed': false, onKeyDownCapture: own }), true)).toBe(false);
    expect(own).toHaveBeenCalledTimes(1);
  });

  // A wrapper that passes on an optional prop.
  it('flips once with an `onKeyDown` that is undefined', () => {
    expect(presses(button({ 'aria-pressed': false, onKeyDown: undefined }), true)).toBe(false);
  });

  it("flips once when an app's styled button sets `aria-pressed` in its attrs", () => {
    const Toggle = styled(Component).attrs({ 'aria-pressed': true })``;
    expect(presses(mount(<Toggle>B</Toggle>).getByRole('button'), true)).toBe(false);
  });
});

it('a held Enter on a move button of ReorderRail repeats: each is one step', () => {
  const { getByRole } = mount(<ReorderRail onMoveUp={() => {}} onMoveDown={() => {}} />);
  for (const name of ['Move track up', 'Move track down']) {
    const button = getByRole('button', { name });
    expect(presses(button, false)).toBe(true);
    expect(presses(button, true)).toBe(true);
  }
});
