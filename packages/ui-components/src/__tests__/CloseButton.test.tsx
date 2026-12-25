// #1109: the close button's name and tooltip.
import React from 'react';
import { render, cleanup, screen } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { ThemeProvider } from 'styled-components';
import { FORCED_COLORS_QUERY } from '@waveform-playlist/core';
import { CloseButton } from '../components/TrackControls/CloseButton';
import { TrackMenu } from '../components/TrackMenu';
import { defaultTheme } from '../wfpl-theme';
import { forcedRules } from './helpers/forcedRules';

afterEach(() => {
  cleanup();
});

const mount = (props: Partial<React.ComponentProps<typeof CloseButton>>) => {
  render(
    <ThemeProvider theme={defaultTheme}>
      <CloseButton onClick={() => {}} {...props} />
    </ThemeProvider>
  );
  return screen.getByRole('button');
};

describe('CloseButton', () => {
  it('is GrayText in forced colours while it is unavailable', () => {
    const rules = forcedRules(mount({ 'aria-disabled': true }));
    expect(
      rules.map((r) => [r.selector.replace(/\.[\w-]+/g, '&').trim(), r.declarations])
    ).toContainEqual(["&[aria-disabled='true']", 'color: GrayText']);
  });

  it('is named and titled "Remove track" by default, and does not submit a form', () => {
    const button = mount({});
    expect(button.getAttribute('aria-label')).toBe('Remove track');
    expect(button.getAttribute('title')).toBe('Remove track');
    expect(button.getAttribute('type')).toBe('button');
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('a title given alone names it too, as before aria-label existed', () => {
    const button = mount({ title: 'Supprimer' });
    expect(button.getAttribute('aria-label')).toBe('Supprimer');
    expect(button.getAttribute('title')).toBe('Supprimer');
  });

  it('an aria-label is the title too, unless a title is given', () => {
    expect(mount({ 'aria-label': 'Remove track Kick' }).getAttribute('title')).toBe(
      'Remove track Kick'
    );
    cleanup();
    const button = mount({ 'aria-label': 'Remove track Kick', title: 'Remove' });
    expect(button.getAttribute('aria-label')).toBe('Remove track Kick');
    expect(button.getAttribute('title')).toBe('Remove');
  });
});

describe('an unavailable CloseButton', () => {
  it('says so, keeps the focus, and its click reaches nothing', () => {
    const onClick = vi.fn();
    const above = vi.fn();
    const button = mount({ onClick, 'aria-disabled': true });
    button.parentElement!.addEventListener('click', above);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect((button as HTMLButtonElement).disabled).toBe(false);
    button.focus();
    expect(document.activeElement).toBe(button);
    button.click();
    expect(onClick).not.toHaveBeenCalled();
    expect(above).not.toHaveBeenCalled();
  });

  it('available, it has no aria-disabled, and a click arrives', () => {
    const onClick = vi.fn();
    const button = mount({ onClick, 'aria-disabled': false });
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    button.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

// #1116: the selected track's mark is the highlight colour there, as the
// browser's ring is, and both buttons sit at the edge the mark is drawn on.
describe('the focus ring in forced colours', () => {
  it.each([
    ['the remove button', () => mount({})],
    [
      'the menu button',
      () => {
        render(<TrackMenu items={[]} />);
        return screen.getByRole('button');
      },
    ],
  ])('of %s is CanvasText, inside the button', (_name, button) => {
    const classes = [...button().classList];
    const css = [...document.querySelectorAll('style')].map((s) => s.textContent ?? '').join('');
    const block = classes.map((name) =>
      css.match(
        new RegExp(
          `@media ${FORCED_COLORS_QUERY.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\{\\.${name}:focus-visible\\{([^}]*)\\}`
        )
      )
    );
    expect(block.find(Boolean)?.[1]).toBe('outline:2px solid CanvasText;outline-offset:-2px;');
  });
});
