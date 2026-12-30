// @vitest-environment jsdom
//
// #1115: a track menu that closes with the focus in it gives it back to its
// button (the menu-button pattern), and never takes it from elsewhere.
import '../../__tests__/jsdom-polyfills';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { TimeInput } from '../components/TimeInput';
import { TrackMenu, type TrackMenuItem } from '../components/TrackMenu';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

const items = (onClose: () => void): TrackMenuItem[] => [
  { id: 'choice', content: <button onClick={onClose}>Choice</button> },
  { id: 'name', content: <input aria-label="Name" /> },
];

/** The menu open, with the focus on its choice. */
function open() {
  render(
    <ThemeProvider theme={defaultTheme}>
      <TrackMenu items={items} />
      <button>Elsewhere</button>
    </ThemeProvider>
  );
  const button = screen.getByRole('button', { name: 'Track menu' });
  button.focus();
  fireEvent.click(button);
  const choice = screen.getByRole('button', { name: 'Choice' });
  choice.focus();
  return { button, choice };
}
const isOpen = () => screen.queryByRole('button', { name: 'Choice' }) !== null;

describe('the focus when a track menu closes', () => {
  it('goes back to the button on Escape', () => {
    const { button, choice } = open();
    fireEvent.keyDown(choice, { key: 'Escape' });
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it('goes back to the button after a choice', () => {
    const { button, choice } = open();
    fireEvent.click(choice);
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it('goes back to the button when that closes the menu without taking it (WebKit)', () => {
    const { button } = open();
    fireEvent.click(button);
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it('stays in a time input whose edit an Escape drops; the next Escape closes the menu', () => {
    render(
      <ThemeProvider theme={defaultTheme}>
        <TrackMenu
          items={[
            { id: 't', content: <TimeInput id="t" label="Start" value={7} format="seconds" /> },
          ]}
        />
      </ThemeProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Track menu' }));
    const field = screen.getByLabelText<HTMLInputElement>('Start');
    field.focus();
    fireEvent.change(field, { target: { value: 'soon' } });
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByLabelText('Start')).toBe(field);
    expect(field.value).toBe('7');
    expect(document.activeElement).toBe(field);
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByLabelText('Start')).toBeNull();
  });

  it.each([
    ['after', false],
    ['before', true],
  ])(
    'closes on an Escape that the app prevents on the document %s the menu gets it',
    (_, capture) => {
      // The app's Stop shortcut, there before the menu opens and so called first.
      const stop = vi.fn((e: KeyboardEvent) => e.preventDefault());
      document.addEventListener('keydown', stop, { capture });
      try {
        const { button, choice } = open();
        fireEvent.keyDown(choice, { key: 'Escape' });
        expect(stop).toHaveBeenCalledTimes(1);
        expect(isOpen()).toBe(false);
        expect(document.activeElement).toBe(button);
      } finally {
        document.removeEventListener('keydown', stop, { capture });
      }
    }
  );

  it('closes on that Escape also right after one that a field of the menu used', () => {
    const stop = (e: KeyboardEvent) => e.preventDefault();
    document.addEventListener('keydown', stop);
    try {
      render(
        <ThemeProvider theme={defaultTheme}>
          <TrackMenu
            items={[
              { id: 't', content: <TimeInput id="t" label="Start" value={7} format="seconds" /> },
            ]}
          />
        </ThemeProvider>
      );
      fireEvent.click(screen.getByRole('button', { name: 'Track menu' }));
      const field = screen.getByLabelText('Start');
      fireEvent.change(field, { target: { value: 'soon' } });
      fireEvent.keyDown(field, { key: 'Escape' });
      expect(screen.queryByLabelText('Start')).toBe(field);
      // From outside the menu, which the note of the last one must not reach.
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(screen.queryByLabelText('Start')).toBeNull();
    } finally {
      document.removeEventListener('keydown', stop);
    }
  });

  it('goes to the button on Escape when a press on plain text left it nowhere', () => {
    const { button, choice } = open();
    choice.blur();
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it('a held Enter does not press the button it arrives at', () => {
    const { button, choice } = open();
    fireEvent.click(choice);
    expect(document.activeElement).toBe(button);
    expect(fireEvent.keyDown(button, { key: 'Enter', repeat: true })).toBe(false);
    expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(true);
  });

  it('is not pulled back by a press outside, nor from where it is by an Escape', () => {
    const { choice } = open();
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
    fireEvent.mouseDown(elsewhere);
    expect(isOpen()).toBe(false);
    expect(document.activeElement).not.toBe(screen.getByRole('button', { name: 'Track menu' }));
    expect(choice.isConnected).toBe(false);
    cleanup();

    open();
    screen.getByRole('button', { name: 'Elsewhere' }).focus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Elsewhere' }));
  });

  it.each([{ isComposing: true }, { keyCode: 229 }])(
    'stays in the field on an Escape of an input method (%o)',
    (init) => {
      open();
      const field = screen.getByLabelText('Name');
      field.focus();
      fireEvent.keyDown(field, { key: 'Escape', ...init });
      expect(isOpen()).toBe(true);
      expect(document.activeElement).toBe(field);
    }
  );

  it('leaves the Escape to the page as before: one event, from the element in the menu', () => {
    const { choice } = open();
    const seen = vi.fn((e: KeyboardEvent) => [e.target, e.defaultPrevented]);
    window.addEventListener('keydown', seen);
    fireEvent.keyDown(choice, { key: 'Escape' });
    window.removeEventListener('keydown', seen);
    expect(seen.mock.results.map((r) => r.value)).toEqual([[choice, false]]);
  });
});
