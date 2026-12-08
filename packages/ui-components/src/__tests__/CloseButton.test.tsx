// #1109: the close button's name and tooltip.
import React from 'react';
import { render, cleanup, screen } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { ThemeProvider } from 'styled-components';
import { CloseButton } from '../components/TrackControls/CloseButton';
import { defaultTheme } from '../wfpl-theme';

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
