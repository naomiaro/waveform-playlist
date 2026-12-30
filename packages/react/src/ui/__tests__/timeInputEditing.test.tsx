// @vitest-environment jsdom
//
// How a time is typed: Enter and leaving the field take it, Escape puts the
// old one back, and text that is not a time stays with a message.
import '../../__tests__/jsdom-polyfills'; // must be first
import React, { useState } from 'react';
import { render, cleanup, fireEvent, screen } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ThemeProvider } from 'styled-components';
import { SelectionTimeInputs } from '../components/SelectionTimeInputs';
import { TimeInput, type TimeInputProps } from '../components/TimeInput';
import { defaultTheme } from '../wfpl-theme';

afterEach(cleanup);

/** The field of an app that keeps what it is told, unless `isKept` is false. */
function setup(props: Partial<TimeInputProps> = {}, isKept = true) {
  const onChange = vi.fn();
  const Field = (given: Partial<TimeInputProps>) => {
    const [value, setValue] = useState(7);
    const handleChange = (seconds: number) => {
      onChange(seconds);
      if (isKept) setValue(seconds);
    };
    return (
      <ThemeProvider theme={defaultTheme}>
        <TimeInput
          id="t"
          label="Start"
          value={value}
          format="hh:mm:ss.uuu"
          onChange={handleChange}
          {...given}
        />
      </ThemeProvider>
    );
  };
  const { rerender, container } = render(<Field {...props} />);
  const input = screen.getByLabelText('Start') as HTMLInputElement;
  input.focus();
  return {
    input,
    onChange,
    container,
    give: (given: Partial<TimeInputProps>) => rerender(<Field {...given} />),
    type: (value: string) => fireEvent.change(input, { target: { value } }),
    /** False when the default was prevented. */
    press: (key: string, init = {}) => fireEvent.keyDown(input, { key, ...init }),
  };
}
/** `''` when there is none: an empty alert is a stop for a screen reader's cursor. */
const message = () => {
  const alert = screen.queryByRole('alert');
  if (alert !== null) expect(alert.textContent).not.toBe('');
  return alert?.textContent ?? '';
};

describe('a time that is typed', () => {
  it('is taken by Enter once, and the focus stays', () => {
    const { input, onChange, type, press } = setup();
    type('1:02.5');
    // A form around the field is not submitted.
    expect(press('Enter')).toBe(false);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('00:01:02.500');
    fireEvent.blur(input);
    press('Enter');
    expect(onChange.mock.calls).toEqual([[62.5]]);
  });

  it.each([true, false])('is reported once by a held Enter (kept by the app: %s)', (isKept) => {
    const { onChange, type, press } = setup({}, isKept);
    type('9');
    press('Enter');
    // Each repeat is prevented too, or it would submit a form.
    for (let i = 0; i < 3; i++) expect(press('Enter', { repeat: true })).toBe(false);
    expect(onChange.mock.calls).toEqual([[9]]);
  });

  it('is not reported when the text is the one shown', () => {
    const { input, onChange, type, press } = setup({ value: 1.4, format: 'seconds' });
    expect(input.value).toBe('1');
    press('Enter');
    type('12');
    type('1');
    press('Enter');
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('is not reported when it is the value itself', () => {
    const { onChange, type, press } = setup({ value: 1.5 });
    type('1.5');
    press('Enter');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('sets the time when it is written in another form than the rounded one shown', () => {
    const { input, onChange, type, press } = setup({ value: 1.4, format: 'seconds' });
    type('1.0');
    press('Enter');
    expect(onChange.mock.calls).toEqual([[1]]);
    expect(input.value).toBe('1');
  });

  it('is reported when it is finer than what the format shows', () => {
    const { onChange, type, press } = setup({ value: 1, format: 'seconds' });
    type('1.4');
    press('Enter');
    expect(onChange.mock.calls).toEqual([[1.4]]);
  });

  it('is put back by Escape, which then does nothing else', () => {
    const { input, onChange, type, press } = setup();
    type('9');
    expect(press('Escape')).toBe(false);
    expect(input.value).toBe('00:00:07.000');
    expect(document.activeElement).toBe(input);
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('leaves Escape to the page when there is nothing to put back', () => {
    const { type, press } = setup();
    expect(press('Escape')).toBe(true);
    type('9');
    type('00:00:07.000');
    expect(press('Escape')).toBe(true);
  });

  it('leaves the keys of an input method alone', () => {
    const { input, onChange, type, press } = setup();
    type('9');
    expect(press('Enter', { isComposing: true })).toBe(true);
    expect(press('Escape', { isComposing: true })).toBe(true);
    expect(input.value).toBe('9');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('is dropped when the field becomes read-only, where Enter submits no form either', () => {
    const { input, onChange, type, press, give } = setup();
    type('9');
    expect(input.readOnly).toBe(false);
    give({ readOnly: true });
    expect(input.readOnly).toBe(true);
    expect(input.value).toBe('00:00:07.000');
    expect(press('Enter')).toBe(false);
    expect(press('Escape')).toBe(true);
    fireEvent.blur(input);
    give({});
    expect(input.value).toBe('00:00:07.000');
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('text that is not a time', () => {
  it.each(['soon', '', '-3', '00:75:00'])(
    '%j stays, with a message, until it is changed',
    (text) => {
      const { input, onChange, type, press } = setup();
      expect(message()).toBe('');
      type(text);
      expect(message()).toBe('');
      expect(press('Enter')).toBe(false);
      expect(document.activeElement).toBe(input);
      expect(input.value).toBe(text);
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(message()).toBe('Not a time. Write it like 00:01:23.500');
      expect(input.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);
      fireEvent.blur(input);
      expect(input.value).toBe(text);
      expect(message()).not.toBe('');

      type('5');
      expect(message()).toBe('');
      expect(input.hasAttribute('aria-invalid')).toBe(false);
      expect(input.hasAttribute('aria-describedby')).toBe(false);
      press('Enter');
      expect(onChange.mock.calls).toEqual([[5]]);
    }
  );

  // In Chrome, VoiceOver does not say a text its live region had before: the alert is new each time.
  it('has a new alert each time it is refused', () => {
    const { type, press } = setup();
    type('soon');
    press('Enter');
    const first = screen.getByRole('alert');
    press('Escape');
    type('soon');
    press('Enter');
    expect(screen.getByRole('alert')).not.toBe(first);
    expect(first.isConnected).toBe(false);
  });

  it('stays when the field is left, and Escape puts the time back', () => {
    const { input, type, press } = setup();
    type('soon');
    fireEvent.blur(input);
    expect(input.value).toBe('soon');
    expect(message()).not.toBe('');
    expect(press('Escape')).toBe(false);
    expect(input.value).toBe('00:00:07.000');
    expect(message()).toBe('');
  });

  it('gives way to another value, and does not come back with the old one', () => {
    const { input, type, press, give } = setup({ value: 7 });
    type('soon');
    press('Enter');
    give({ value: 9 });
    expect(input.value).toBe('00:00:09.000');
    expect(message()).toBe('');
    give({ value: 7 });
    expect(input.value).toBe('00:00:07.000');
  });

  it('goes with the format it was typed in, and does not come back with it', () => {
    const { input, type, press, give } = setup();
    type('soon');
    press('Enter');
    give({ format: 'seconds' });
    expect(input.value).toBe('7');
    expect(message()).toBe('');
    give({});
    expect(input.value).toBe('00:00:07.000');
  });

  it.each([
    ['seconds', '84'],
    ['thousandths', '83.500'],
    ['hh:mm:ss', '00:01:24'],
    ['hh:mm:ss.u', '00:01:23.5'],
    ['hh:mm:ss.uu', '00:01:23.50'],
  ] as const)('is told how to write it in %s', (format, example) => {
    const { type, press } = setup({ format });
    type('soon');
    press('Enter');
    expect(message()).toBe('Not a time. Write it like ' + example);
  });

  it('has its message on the page only once it is refused', () => {
    // The space for the message is reserved, but not with a text that a reader,
    // a search of the page or a test finds.
    const { container, type, press } = setup();
    const text = () => container.textContent;
    expect(text()).toBe('Start');
    type('soon');
    press('Enter');
    expect(text()).toBe('StartNot a time. Write it like 00:01:23.500');
    expect(screen.getAllByText(/Not a time/)).toHaveLength(1);
  });

  it('is told in the words of the app; blank ones are the English', () => {
    const { type, press, give } = setup({ notATime: 'Keine Zeit' });
    type('soon');
    press('Enter');
    expect(message()).toBe('Keine Zeit');
    give({ notATime: ' ' });
    expect(message()).toBe('Not a time. Write it like 00:01:23.500');
  });
});

describe('SelectionTimeInputs', () => {
  it('each field has its own message, and one keeps its text while the other changes', () => {
    const App = () => {
      const [{ start, end }, setSelection] = useState({ start: 1, end: 5 });
      return (
        <SelectionTimeInputs
          selectionStart={start}
          selectionEnd={end}
          onSelectionChange={(a, b) => setSelection({ start: a, end: b })}
          notATime="Keine Zeit"
        />
      );
    };
    render(<App />);
    const [start, end] = screen.getAllByRole('textbox') as HTMLInputElement[];
    const messageOf = (input: HTMLInputElement) =>
      document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent;
    fireEvent.change(start, { target: { value: 'soon' } });
    fireEvent.blur(start);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect([messageOf(start), messageOf(end)]).toEqual(['Keine Zeit', undefined]);
    fireEvent.change(end, { target: { value: '6' } });
    fireEvent.blur(end);
    expect([start.value, end.value]).toEqual(['soon', '00:00:06.000']);
    fireEvent.change(end, { target: { value: 'later' } });
    fireEvent.blur(end);
    const [startMessage, endMessage] = screen.getAllByRole('alert');
    expect(start.getAttribute('aria-describedby')).toBe(startMessage.id);
    expect(end.getAttribute('aria-describedby')).toBe(endMessage.id);
    expect(messageOf(end)).toBe('Keine Zeit');
    expect(startMessage.id).not.toBe(endMessage.id);
  });
});
