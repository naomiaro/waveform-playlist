// @vitest-environment jsdom
//
// The track button: a toggle (`aria-pressed`) flips once however long Enter is
// held; a button of an app's that is no toggle repeats as a native one does.
import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { afterEach, expect, it, vi } from 'vitest';
import { Button } from '../components/TrackControls/Button';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

const mount = (props: React.ComponentProps<typeof Button>) =>
  render(
    <ThemeProvider theme={defaultTheme}>
      <Button {...props}>B</Button>
    </ThemeProvider>
  ).getByRole('button');

/** Whether the browser would press the focused button for this keydown. */
const presses = (button: HTMLElement, repeat: boolean) =>
  fireEvent.keyDown(button, { key: 'Enter', repeat });

it.each([true, false])('a toggle (aria-pressed=%s) flips once', (pressed) => {
  const button = mount({ 'aria-pressed': pressed });
  expect(presses(button, false)).toBe(true);
  expect(presses(button, true)).toBe(false);
});

it("runs an app's own onKeyDown too", () => {
  const onKeyDown = vi.fn();
  const button = mount({ 'aria-pressed': false, onKeyDown });
  expect(presses(button, true)).toBe(false);
  expect(onKeyDown).toHaveBeenCalledTimes(1);
});

it('a button that is no toggle repeats', () => {
  expect(presses(mount({}), true)).toBe(true);
});
