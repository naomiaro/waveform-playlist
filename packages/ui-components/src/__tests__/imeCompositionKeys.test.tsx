// @vitest-environment jsdom
import './jsdom-polyfills';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { TimeInput } from '../components/TimeInput';
import { TrackMenu } from '../components/TrackMenu';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

// The forms in which a browser reports a key that belongs to an input method.
const COMPOSING = [{ isComposing: true }, { keyCode: 229 }];

describe('keys of an input-method composition (#1292)', () => {
  it.each(COMPOSING)('TimeInput: Enter with %o does not end the edit', (init) => {
    const onChange = vi.fn();
    render(
      <ThemeProvider theme={defaultTheme}>
        <TimeInput id="t" label="Start" value={0} format="seconds" onChange={onChange} />
      </ThemeProvider>
    );
    const input = screen.getByLabelText('Start');
    input.focus();
    fireEvent.change(input, { target: { value: '12' } });

    fireEvent.keyDown(input, { key: 'Enter', ...init });
    expect(document.activeElement).toBe(input);
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(document.activeElement).not.toBe(input);
    expect(onChange).toHaveBeenCalledWith(12);
  });

  it.each(COMPOSING)('TrackMenu: Escape with %o does not close the menu', (init) => {
    render(
      <ThemeProvider theme={defaultTheme}>
        <TrackMenu items={[{ id: 'name', content: <input aria-label="Name" /> }]} />
      </ThemeProvider>
    );
    fireEvent.click(screen.getByRole('button'));
    const field = screen.getByLabelText('Name');

    fireEvent.keyDown(field, { key: 'Escape', ...init });
    expect(screen.queryByLabelText('Name')).toBe(field);

    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByLabelText('Name')).toBeNull();
  });
});
