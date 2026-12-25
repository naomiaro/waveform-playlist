// @vitest-environment jsdom
//
// In forced colours an app's class must not replace the system's colours of a
// control: one that opts out would show the app's, and the app's colour of an
// unavailable button would be forced to that of an available one. A selector
// of the app's can name any number of classes, so each colour is !important.
// The rules for an app's own content (`:where(…) > *`) are left to the app.
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { describe, it, expect, afterEach } from 'vitest';
import { BaseButton } from '../styled/BaseButton';
import { BaseControlButton } from '../styled/BaseControlButton';
import { BaseSelect } from '../styled/BaseSelect';
import { BaseSlider } from '../styled/BaseSlider';
import { Button } from '../components/TrackControls/Button';
import { Slider } from '../components/TrackControls/Slider';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

const CONTROLS: [string, React.ReactElement][] = [
  ['BaseButton', <BaseButton key="a" />],
  ['BaseControlButton', <BaseControlButton key="b" />],
  ['BaseSelect', <BaseSelect key="c" />],
  ['BaseSlider', <BaseSlider key="d" />],
  ['TrackControls Button', <Button key="e" />],
  ['TrackControls Slider', <Slider key="f" />],
];

describe('forced colours outweigh an app', () => {
  it.each(CONTROLS)('%s', (_name, control) => {
    const { container } = render(<ThemeProvider theme={defaultTheme}>{control}</ThemeProvider>);
    const classes = [...container.firstElementChild!.classList];
    const css = [...document.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
    const media = /@media \(forced-colors: active\)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g;
    const declarations = [...css.matchAll(media)]
      .flatMap(([, body]) => [...body.matchAll(/([^{}]+)\{([^{}]*)\}/g)])
      .filter(([, selector]) => classes.some((c) => selector.includes(`.${c}`)))
      .filter(([, selector]) => !/>\s*\*/.test(selector))
      .flatMap(([, , body]) => body.split(';').map((d) => d.trim()))
      .filter((d) => d !== '' && !d.startsWith('opacity'));
    expect(declarations.length).toBeGreaterThan(1);
    expect(declarations.filter((d) => !d.endsWith('!important'))).toEqual([]);
  });
});
