// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { ThemeProvider } from 'styled-components';
import { defaultTheme } from '@waveform-playlist/ui-components';
import type { ClipFacts } from '@waveform-playlist/engine';
import { ClipControlsPanel } from '../components/ClipControlsPanel';
import type { ClipControlsPanelProps } from '../components/ClipControlsPanel';

afterEach(cleanup);

const KICK: ClipFacts = {
  trackId: 't1',
  clipId: 'kick',
  name: 'Kick',
  start: 4,
  duration: 8,
  editable: true,
};

function setup(given: Partial<ClipControlsPanelProps> = {}) {
  const handlers = { onStep: vi.fn(), onStart: vi.fn(), onLength: vi.fn(), onRemove: vi.fn() };
  const panel = (props: Partial<ClipControlsPanelProps>) => (
    <ThemeProvider theme={defaultTheme}>
      <ClipControlsPanel clip={KICK} {...handlers} {...props} />
    </ThemeProvider>
  );
  const { rerender } = render(panel(given));
  return {
    ...handlers,
    show: (props: Partial<ClipControlsPanelProps>) => rerender(panel({ ...given, ...props })),
  };
}
const field = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name });
const button = (name: string) => screen.getByRole('button', { name });
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const press = (name: string, key: string) => {
  const event = createEvent.keyDown(field(name), { key });
  fireEvent(field(name), event);
  return event;
};

describe('ClipControlsPanel', () => {
  it('is a group named by the selected clip, with its times', () => {
    setup();
    screen.getByRole('group', { name: 'Selected clip Kick' });
    expect(field('Start').value).toBe('0:04.000');
    expect(field('Length').value).toBe('0:08.000');
  });

  it.each([
    ['Move earlier', 'moveEarlier'],
    ['Move later', 'moveLater'],
    ['Trim start earlier', 'trimStartEarlier'],
    ['Trim start later', 'trimStartLater'],
    ['Trim end earlier', 'trimEndEarlier'],
    ['Trim end later', 'trimEndLater'],
  ])('%s asks for that step', (name, action) => {
    const { onStep } = setup();
    fireEvent.click(button(name));
    expect(onStep.mock.calls).toEqual([['kick', action]]);
  });

  it('removes the clip, once for a held Enter', () => {
    const { onRemove } = setup();
    fireEvent.click(button('Remove clip'));
    expect(onRemove.mock.calls).toEqual([['kick']]);
    const repeat = createEvent.keyDown(button('Remove clip'), { key: 'Enter', repeat: true });
    fireEvent(button('Remove clip'), repeat);
    expect(repeat.defaultPrevented).toBe(true);
  });

  it('has nothing to do without a clip, and every control can still have the focus', () => {
    const { show, onStep, onRemove, onStart } = setup();
    act(() => button('Remove clip').focus());
    show({ clip: null });
    screen.getByRole('group', { name: 'Selected clip No clip selected' });
    expect(document.activeElement).toBe(button('Remove clip'));
    for (const each of screen.getAllByRole('button')) {
      expect(each.getAttribute('aria-disabled')).toBe('true');
      expect(each.hasAttribute('disabled')).toBe(false);
      fireEvent.click(each);
    }
    expect(field('Start').readOnly).toBe(true);
    expect(field('Start').value).toBe('');
    fireEvent.blur(field('Start'));
    expect([onStep, onRemove, onStart].map((fn) => fn.mock.calls.length)).toEqual([0, 0, 0]);
  });

  it('only removes a clip that is still loading', () => {
    const { onStep } = setup({ clip: { ...KICK, duration: null, editable: false } });
    expect(field('Start').value).toBe('0:04.000');
    expect(field('Start').readOnly).toBe(true);
    expect(field('Length').value).toBe('');
    expect(button('Move later').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(button('Move later'));
    expect(onStep).not.toHaveBeenCalled();
    expect(button('Remove clip').hasAttribute('aria-disabled')).toBe(false);
  });

  it("says the app's words", () => {
    setup({ text: { start: 'Anfang', removeClip: 'Clip entfernen', label: ' ' } });
    field('Anfang');
    button('Clip entfernen');
    screen.getByRole('group', { name: 'Selected clip Kick' });
  });
});

describe('a typed time', () => {
  it('is handed over by Enter, which keeps the focus and sends no form', () => {
    const { onStart, onLength } = setup();
    act(() => field('Start').focus());
    type('Start', '1:02.5');
    expect(press('Start', 'Enter').defaultPrevented).toBe(true);
    expect(onStart.mock.calls).toEqual([['kick', 62.5]]);
    expect(onLength).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field('Start'));
    // Until the clip has moved, and when it cannot, the field shows where it is.
    expect(field('Start').value).toBe('0:04.000');
    fireEvent.blur(field('Start'));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('is handed over when the field is left', () => {
    const { onLength } = setup();
    type('Length', '3');
    fireEvent.blur(field('Length'));
    expect(onLength.mock.calls).toEqual([['kick', 3]]);
  });

  it('is dropped when the focus leaves because the panel was hidden', () => {
    const { onStart } = setup();
    type('Start', '9');
    field('Start').checkVisibility = () => false;
    fireEvent.blur(field('Start'));
    expect(onStart).not.toHaveBeenCalled();
    expect(field('Start').value).toBe('0:04.000');
  });

  it('asks for nothing when the field is only passed through, or shows what it did', () => {
    const { onStart } = setup({ clip: { ...KICK, start: 4.00042 } });
    fireEvent.blur(field('Start'));
    type('Start', '0:04.0');
    type('Start', '0:04.000');
    // Nothing is typed any more: Escape is the page's.
    expect(press('Start', 'Escape').defaultPrevented).toBe(false);
    press('Start', 'Enter');
    expect(onStart).not.toHaveBeenCalled();
  });

  it('is exact: a round one replaces a time that only shows as it', () => {
    const { onStart } = setup({ clip: { ...KICK, start: 4.00042 } });
    type('Start', '4');
    press('Start', 'Enter');
    expect(onStart.mock.calls).toEqual([['kick', 4]]);
  });

  it('sends no form from a field that takes none either', () => {
    setup({ clip: null });
    expect(press('Start', 'Enter').defaultPrevented).toBe(true);
  });

  it('is put back by Escape', () => {
    const { onStart } = setup();
    type('Start', '9');
    expect(press('Start', 'Escape').defaultPrevented).toBe(true);
    expect(field('Start').value).toBe('0:04.000');
    fireEvent.blur(field('Start'));
    expect(onStart).not.toHaveBeenCalled();
    // With nothing typed it is not the field's: an open dialog closes.
    expect(press('Start', 'Escape').defaultPrevented).toBe(false);
  });

  it('that cannot be read stays, with a word about it, until it is changed', () => {
    const { onStart } = setup();
    expect(screen.queryByRole('alert')).toBeNull();
    // Its space is there before it is, so that no button moves away from a press.
    const space = field('Start').parentElement?.querySelector('[data-message]');
    expect(space?.getAttribute('data-message')).toBe('Not a time. Write it like 1:23.500');
    type('Start', 'soon');
    expect(field('Start').hasAttribute('aria-invalid')).toBe(false);
    press('Start', 'Enter');
    expect(field('Start').value).toBe('soon');
    expect(field('Start').getAttribute('aria-invalid')).toBe('true');
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('Not a time. Write it like 1:23.500');
    expect(alert.parentElement).toBe(space);
    expect(field('Start').getAttribute('aria-describedby')).toBe(alert.id);
    expect(field('Length').hasAttribute('aria-invalid')).toBe(false);
    type('Start', '5');
    expect(field('Start').hasAttribute('aria-invalid')).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
    press('Start', 'Enter');
    expect(onStart.mock.calls).toEqual([['kick', 5]]);
  });

  it('that cannot be read goes when the clip moves, and text being typed stays', () => {
    const { show } = setup();
    type('Start', 'soon');
    show({ clip: { ...KICK, start: 6 } });
    expect(field('Start').value).toBe('soon');
    press('Start', 'Enter');
    show({ clip: { ...KICK, start: 7 } });
    expect(field('Start').value).toBe('0:07.000');
    expect(screen.queryByRole('alert')).toBeNull();
    show({ clip: { ...KICK, start: 6 } });
    expect(field('Start').value).toBe('0:06.000');
  });

  it('is not taken from a word an input method is composing', () => {
    const { onStart } = setup();
    type('Start', '5');
    fireEvent.keyDown(field('Start'), { key: 'Enter', isComposing: true });
    expect(onStart).not.toHaveBeenCalled();
  });

  it('belongs to its clip: another one shows its own time', () => {
    const { show, onStart } = setup();
    type('Start', '9');
    show({ clip: { ...KICK, clipId: 'snare', name: 'Snare', start: 6 } });
    expect(field('Start').value).toBe('0:06.000');
    fireEvent.blur(field('Start'));
    expect(onStart).not.toHaveBeenCalled();
  });
});
