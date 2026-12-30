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

/** The rules of each control in forced colours, with the names of their declarations. */
const EXPECTED: Record<string, string[]> = {
  BaseButton: [
    '&:focus-visible: outline-color',
    "&:disabled,&[aria-disabled='true']: color border-color",
  ],
  BaseControlButton: [
    '&:focus-visible: outline-color',
    '&: border padding',
    "&[aria-pressed='true']: forced-color-adjust color background border-color",
    "&[aria-pressed='true']:focus-visible: outline outline-offset",
    "&:disabled,&[aria-disabled='true']: color border-color",
    "&[aria-pressed='true']:disabled,&[aria-pressed='true'][aria-disabled='true']: color background border-color",
  ],
  BaseSelect: [
    '&:focus-visible: outline-color',
    '&: forced-color-adjust color background-color border-color background-image background-repeat background-size background-position',
    '&:focus-visible: outline outline-offset',
    '&:disabled: color border-color background-image',
    '& option: color background',
  ],
  BaseSlider: [
    '&:focus-visible: outline-color',
    '&: forced-color-adjust background',
    '&:focus-visible: outline',
    '&::-webkit-slider-thumb: background border box-shadow',
    '&::-moz-range-thumb: background border box-shadow',
    '&::-webkit-slider-runnable-track: background',
    '&::-moz-range-track: background',
    '&:focus::-webkit-slider-thumb: border-color',
    '&:focus::-moz-range-thumb: border-color',
  ],
  'TrackControls Button': [
    '&:focus-visible: outline-color',
    "&[aria-pressed='true']: forced-color-adjust color background border-color",
    "&[aria-pressed='true']:focus-visible: outline outline-offset",
    "&:disabled,&[aria-disabled='true']: color border-color",
    "&[aria-pressed='true']:disabled,&[aria-pressed='true'][aria-disabled='true']: color background border-color",
  ],
  'TrackControls Slider': [
    '&:focus-visible: outline-color',
    '&: forced-color-adjust background',
    '&:focus-visible: outline',
    '&::-webkit-slider-thumb: background border box-shadow',
    '&::-moz-range-thumb: background border box-shadow',
    '&::-webkit-slider-runnable-track: background',
    '&::-moz-range-track: background',
    '&:focus::-webkit-slider-thumb: border-color',
    '&:focus::-moz-range-thumb: border-color',
    '&: background',
    '&::-webkit-slider-runnable-track,&:focus::-webkit-slider-runnable-track: background',
    '&::-moz-range-track,&:focus::-moz-range-track: background',
    '&::-webkit-slider-thumb: background border',
    '&::-moz-range-thumb: background border',
    '&:focus::-webkit-slider-thumb: border-color',
    '&:focus::-moz-range-thumb: border-color',
  ],
};

/**
 * The edge of a button that does not opt out: whatever border an app gives it
 * instead is painted in a system colour too, and its own padding is its own.
 */
const LEFT_TO_AN_APP = [
  'border:1px solid ButtonText',
  'padding:calc(0.5rem - 1px) calc(1rem - 1px)',
];

describe('forced colours outweigh an app', () => {
  it.each(CONTROLS)('%s', (name, control) => {
    const { container } = render(<ThemeProvider theme={defaultTheme}>{control}</ThemeProvider>);
    const classes = [...container.firstElementChild!.classList];
    const css = [...document.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
    const media = /@media \(forced-colors: active\)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g;
    const rules = [...css.matchAll(media)]
      .flatMap(([, body]) => [...body.matchAll(/([^{}]+)\{([^{}]*)\}/g)])
      .filter(([, selector]) => classes.some((c) => selector.includes(`.${c}`)))
      .filter(([, selector]) => !/>\s*\*/.test(selector))
      .map(([, selector, body]) => ({
        selector: selector.replace(/\.[\w-]+/g, '&').trim(),
        declarations: body
          .split(';')
          .map((d) => d.trim())
          .filter((d) => d !== '' && !d.startsWith('opacity')),
      }));
    const declarations = rules.flatMap((rule) => rule.declarations);
    expect(
      declarations.filter((d) => !d.endsWith('!important') && !LEFT_TO_AN_APP.includes(d))
    ).toEqual([]);
    // What the control sets itself, so that a declaration taken out is noticed:
    // the app's would show in its place.
    expect(
      rules.map(
        (rule) =>
          `${rule.selector}: ${rule.declarations.map((d) => d.slice(0, d.indexOf(':'))).join(' ')}`
      )
    ).toEqual(EXPECTED[name]);
  });
});
