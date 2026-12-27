import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { clipControlsText } from '@waveform-playlist/core';
import type { ClipControlsText } from '@waveform-playlist/core';
import type { ClipFacts } from '@waveform-playlist/engine';
import type { ClipControlsHost } from '../interactions/clip-controls-host';
import type { DawClipControlsElement } from '../elements/daw-clip-controls';

const KICK: ClipFacts = {
  trackId: 't1',
  clipId: 'kick',
  name: 'Kick',
  start: 4,
  duration: 8,
  editable: true,
};

/** What the panel asks of an editor, and no more. */
class FakeEditor extends HTMLElement implements ClipControlsHost {
  clip: ClipFacts | null = KICK;
  words: Partial<ClipControlsText> = {};
  readonly listeners = new Set<() => void>();
  readonly _clipEditing = { step: vi.fn(), setStart: vi.fn(), setDuration: vi.fn() };
  readonly _removeClipAsEdit = vi.fn();
  _selectedClip = () => this.clip;
  _clipControlsText = () => clipControlsText(this.words);
  _subscribeClipControls(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  show(clip: ClipFacts | null): void {
    this.clip = clip;
    this.listeners.forEach((listener) => listener());
  }
}

beforeAll(async () => {
  customElements.define('daw-editor', FakeEditor);
  await import('../elements/daw-clip-controls');
});
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const editorOf = (id = 'editor') => {
  const editor = document.createElement('daw-editor') as unknown as FakeEditor;
  editor.id = id;
  return editor;
};
/** After the observers of the page have run. */
const settled = () => new Promise((resolve) => setTimeout(resolve));
async function setup(given: { clip?: ClipFacts | null; words?: Partial<ClipControlsText> } = {}) {
  const editor = editorOf();
  Object.assign(editor, given);
  const panel = document.createElement('daw-clip-controls');
  panel.for = 'editor';
  document.body.append(editor, panel);
  await panel.updateComplete;
  return { editor, panel };
}
const root = (panel: DawClipControlsElement) => panel.shadowRoot as ShadowRoot;
const field = (panel: DawClipControlsElement, id: string) =>
  root(panel).getElementById(id) as HTMLInputElement;
const buttons = (panel: DawClipControlsElement) => [...root(panel).querySelectorAll('button')];
const button = (panel: DawClipControlsElement, name: string) =>
  buttons(panel).find((each) => each.textContent?.trim() === name) as HTMLButtonElement;
async function type(panel: DawClipControlsElement, id: string, value: string) {
  field(panel, id).value = value;
  field(panel, id).dispatchEvent(new Event('input'));
  await panel.updateComplete;
}
async function press(panel: DawClipControlsElement, id: string, key: string, isComposing = false) {
  const event = new KeyboardEvent('keydown', { key, isComposing, cancelable: true });
  field(panel, id).dispatchEvent(event);
  await panel.updateComplete;
  return event;
}
async function leave(panel: DawClipControlsElement, id: string) {
  field(panel, id).dispatchEvent(new Event('blur'));
  await panel.updateComplete;
}

describe('<daw-clip-controls>', () => {
  it('is a group named by the selected clip, with its times', async () => {
    const { panel } = await setup();
    const group = root(panel).querySelector('[role=group]') as HTMLElement;
    const names = group.getAttribute('aria-labelledby')?.split(' ') ?? [];
    expect(names.map((id) => root(panel).getElementById(id)?.textContent)).toEqual([
      'Selected clip',
      'Kick',
    ]);
    expect(field(panel, 'start').value).toBe('0:04.000');
    expect(field(panel, 'length').value).toBe('0:08.000');
    expect(
      [...root(panel).querySelectorAll('label')].map((l) => [l.htmlFor, l.textContent])
    ).toEqual([
      ['start', 'Start'],
      ['length', 'Length'],
    ]);
  });

  it.each([
    ['Move earlier', 'moveEarlier'],
    ['Move later', 'moveLater'],
    ['Trim start earlier', 'trimStartEarlier'],
    ['Trim start later', 'trimStartLater'],
    ['Trim end earlier', 'trimEndEarlier'],
    ['Trim end later', 'trimEndLater'],
  ])('%s asks for that step', async (name, action) => {
    const { editor, panel } = await setup();
    button(panel, name).click();
    expect(editor._clipEditing.step.mock.calls).toEqual([['kick', action]]);
  });

  it('removes the clip, once for a held Enter', async () => {
    const { editor, panel } = await setup();
    button(panel, 'Remove clip').click();
    expect(editor._removeClipAsEdit.mock.calls).toEqual([['kick']]);
    const repeat = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, cancelable: true });
    button(panel, 'Remove clip').dispatchEvent(repeat);
    expect(repeat.defaultPrevented).toBe(true);
  });

  it('has nothing to do without a clip, and keeps its controls', async () => {
    const { editor, panel } = await setup();
    const remove = button(panel, 'Remove clip');
    editor.show(null);
    await panel.updateComplete;
    expect(root(panel).getElementById('name')?.textContent).toBe('No clip selected');
    expect(button(panel, 'Remove clip')).toBe(remove);
    const heard = vi.fn();
    document.body.addEventListener('click', heard);
    for (const each of buttons(panel)) {
      expect(each.getAttribute('aria-disabled')).toBe('true');
      expect(each.disabled).toBe(false);
      expect(each.getAttribute('part')).toBe('button unavailable');
      each.click();
    }
    document.body.removeEventListener('click', heard);
    expect(heard).not.toHaveBeenCalled();
    expect(editor._clipEditing.step).not.toHaveBeenCalled();
    expect(editor._removeClipAsEdit).not.toHaveBeenCalled();
    expect(field(panel, 'start').readOnly).toBe(true);
    expect(field(panel, 'start').value).toBe('');
  });

  it('does not do what a press began while it could not', async () => {
    const { editor, panel } = await setup({ clip: null });
    const later = button(panel, 'Move later');
    const down = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    later.focus();
    later.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    editor.show(KICK);
    await panel.updateComplete;
    const held = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, cancelable: true });
    later.dispatchEvent(held);
    expect(held.defaultPrevented).toBe(true);
    later.click();
    expect(editor._clipEditing.step).toHaveBeenCalledTimes(1);
  });

  it('only removes a clip that is still loading', async () => {
    const { editor, panel } = await setup({ clip: { ...KICK, duration: null, editable: false } });
    expect(field(panel, 'start').value).toBe('0:04.000');
    expect(field(panel, 'start').readOnly).toBe(true);
    expect(field(panel, 'length').value).toBe('');
    expect(button(panel, 'Move later').getAttribute('aria-disabled')).toBe('true');
    button(panel, 'Move later').click();
    expect(editor._clipEditing.step).not.toHaveBeenCalled();
    expect(button(panel, 'Remove clip').hasAttribute('aria-disabled')).toBe(false);
  });

  it("says the page's words", async () => {
    const { panel } = await setup({ words: { start: 'Anfang', removeClip: 'Clip entfernen' } });
    expect(root(panel).querySelector('label')?.textContent).toBe('Anfang');
    expect(button(panel, 'Clip entfernen')).toBeDefined();
  });
});

describe('its editor', () => {
  it('can be the one around it', async () => {
    const editor = editorOf();
    const panel = document.createElement('daw-clip-controls');
    editor.append(panel);
    document.body.append(editor);
    await panel.updateComplete;
    expect(field(panel, 'start').value).toBe('0:04.000');
    editor.remove();
    await settled();
    expect(editor.listeners.size).toBe(0);
  });

  it('is found when it comes later, gets its id later, and is replaced', async () => {
    const panel = document.createElement('daw-clip-controls');
    panel.for = 'editor';
    const editor = editorOf('other');
    document.body.append(panel, editor);
    await panel.updateComplete;
    expect(field(panel, 'start').value).toBe('');
    editor.id = 'editor';
    await vi.waitFor(() => expect(field(panel, 'start').value).toBe('0:04.000'));
    const next = editorOf();
    next.clip = { ...KICK, start: 6 };
    editor.replaceWith(next);
    await vi.waitFor(() => expect(field(panel, 'start').value).toBe('0:06.000'));
    expect(editor.listeners.size).toBe(0);
  });

  it('changes with for, and is let go when the panel leaves the page', async () => {
    const { editor, panel } = await setup();
    const other = editorOf('other');
    other.clip = { ...KICK, name: 'Snare' };
    document.body.append(other);
    const follow = vi.spyOn(editor, '_subscribeClipControls');
    await settled();
    // A change of the page that is not about its editor.
    expect(follow).not.toHaveBeenCalled();
    panel.for = 'other';
    await panel.updateComplete;
    expect(root(panel).getElementById('name')?.textContent).toBe('Snare');
    expect(editor.listeners.size).toBe(0);
    panel.remove();
    expect(other.listeners.size).toBe(0);
    document.body.append(document.createElement('p'));
    await settled();
    expect(other.listeners.size).toBe(0);
    document.body.append(panel);
    expect(other.listeners.size).toBe(1);
  });

  it('is named in a warning when there is none, or when it is another element', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const panel = document.createElement('daw-clip-controls');
    document.body.append(panel);
    panel.dispatchEvent(new Event('pointerdown'));
    expect(warn.mock.calls.flat().join()).toContain('<daw-clip-controls> has no <daw-editor>');
    const other = document.createElement('div');
    other.id = 'stage';
    document.body.append(other);
    panel.for = 'stage';
    await panel.updateComplete;
    expect(warn.mock.calls.flat().join()).toContain('is a <div>, not a <daw-editor>');
  });

  it.each([['named'], ['around it']])(
    'that offers it nothing (another version of the package) is called that: %s',
    async (link) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const editor = editorOf();
      Object.assign(editor, { _subscribeClipControls: undefined });
      const panel = document.createElement('daw-clip-controls');
      if (link === 'named') {
        panel.for = 'editor';
        document.body.append(editor, panel);
      } else {
        editor.append(panel);
        document.body.append(editor);
      }
      await panel.updateComplete;
      panel.dispatchEvent(new Event('pointerdown'));
      expect(warn.mock.calls).toEqual([
        [
          '[dawcore] <daw-clip-controls>: its <daw-editor> does not support the clip panel, ' +
            'so the panel has nothing to edit. Load both from the same version of @dawcore/components',
        ],
      ]);
    }
  );
});

describe('focus()', () => {
  // With delegatesFocus WebKit puts the focus in the first field at a press on a
  // button, which takes none there, and a typed time is not handed over.
  it('goes to the first field, and a press on the panel does not', async () => {
    const { panel } = await setup();
    const { shadowRootOptions } = panel.constructor as typeof DawClipControlsElement;
    expect(shadowRootOptions).not.toHaveProperty('delegatesFocus');
    const focus = vi.spyOn(field(panel, 'start'), 'focus');
    panel.focus({ preventScroll: true });
    expect(root(panel).activeElement).toBe(field(panel, 'start'));
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('does nothing in a panel that was never in the page', () => {
    expect(() => document.createElement('daw-clip-controls').focus()).not.toThrow();
  });
});

describe('a typed time', () => {
  it('is handed over by Enter, which sends no form', async () => {
    const { editor, panel } = await setup();
    await type(panel, 'start', '1:02.5');
    expect((await press(panel, 'start', 'Enter')).defaultPrevented).toBe(true);
    expect(editor._clipEditing.setStart.mock.calls).toEqual([['kick', 62.5]]);
    // Until the clip has moved, and when it cannot, the field shows where it is.
    expect(field(panel, 'start').value).toBe('0:04.000');
    await leave(panel, 'start');
    expect(editor._clipEditing.setStart).toHaveBeenCalledTimes(1);
  });

  it('is handed over when the field is left', async () => {
    const { editor, panel } = await setup();
    await type(panel, 'length', '3');
    await leave(panel, 'length');
    expect(editor._clipEditing.setDuration.mock.calls).toEqual([['kick', 3]]);
    expect(editor._clipEditing.setStart).not.toHaveBeenCalled();
  });

  it('asks for nothing when the field is only passed through, or shows what it did', async () => {
    const { editor, panel } = await setup({ clip: { ...KICK, start: 4.00042 } });
    await leave(panel, 'start');
    await type(panel, 'start', '0:04.0');
    await type(panel, 'start', '0:04.000');
    // Nothing is typed any more: Escape is the page's.
    expect((await press(panel, 'start', 'Escape')).defaultPrevented).toBe(false);
    await press(panel, 'start', 'Enter');
    expect(editor._clipEditing.setStart).not.toHaveBeenCalled();
  });

  it('is exact: a round one replaces a time that only shows as it', async () => {
    const { editor, panel } = await setup({ clip: { ...KICK, start: 4.00042 } });
    await type(panel, 'start', '4');
    await press(panel, 'start', 'Enter');
    expect(field(panel, 'start').value).toBe('0:04.000');
    expect(editor._clipEditing.setStart.mock.calls).toEqual([['kick', 4]]);
  });

  it('sends no form from a field that takes none either', async () => {
    const { panel } = await setup({ clip: null });
    expect((await press(panel, 'start', 'Enter')).defaultPrevented).toBe(true);
  });

  it('is put back by Escape', async () => {
    const { editor, panel } = await setup();
    await type(panel, 'start', '9');
    expect((await press(panel, 'start', 'Escape')).defaultPrevented).toBe(true);
    expect(field(panel, 'start').value).toBe('0:04.000');
    await leave(panel, 'start');
    expect(editor._clipEditing.setStart).not.toHaveBeenCalled();
    // With nothing typed it is not the field's: an open dialog closes.
    expect((await press(panel, 'start', 'Escape')).defaultPrevented).toBe(false);
  });

  it('that cannot be read stays, with a word about it, until it is changed', async () => {
    const { editor, panel } = await setup();
    const alert = () => root(panel).querySelector('[role=alert]');
    expect(alert()).toBeNull();
    // Its space is there before it is, so that no button moves away from a press.
    const space = field(panel, 'start').parentElement?.querySelector('[data-message]');
    expect(space?.getAttribute('data-message')).toBe('Not a time. Write it like 1:23.500');
    await type(panel, 'start', 'soon');
    expect(field(panel, 'start').hasAttribute('aria-invalid')).toBe(false);
    await press(panel, 'start', 'Enter');
    expect(field(panel, 'start').value).toBe('soon');
    expect(field(panel, 'start').getAttribute('aria-invalid')).toBe('true');
    expect(field(panel, 'start').getAttribute('aria-describedby')).toBe('start-problem');
    expect(alert()?.textContent).toBe('Not a time. Write it like 1:23.500');
    expect(alert()?.id).toBe('start-problem');
    expect(alert()?.getAttribute('part')).toBe('problem');
    expect(alert()?.parentElement).toBe(space);
    expect(field(panel, 'length').hasAttribute('aria-invalid')).toBe(false);
    await type(panel, 'start', '5');
    expect(field(panel, 'start').hasAttribute('aria-invalid')).toBe(false);
    expect(alert()).toBeNull();
    await press(panel, 'start', 'Enter');
    expect(editor._clipEditing.setStart.mock.calls).toEqual([['kick', 5]]);
  });

  it('that cannot be read goes when the clip moves, and text being typed stays', async () => {
    const { editor, panel } = await setup();
    const move = async (start: number) => {
      editor.show({ ...KICK, start });
      await panel.updateComplete;
    };
    await type(panel, 'start', 'soon');
    await move(6);
    expect(field(panel, 'start').value).toBe('soon');
    await press(panel, 'start', 'Enter');
    await move(7);
    expect(field(panel, 'start').value).toBe('0:07.000');
    expect(root(panel).querySelector('[role=alert]')).toBeNull();
    await move(6);
    expect(field(panel, 'start').value).toBe('0:06.000');
  });

  it.each([
    ['as Chromium, which first tells the field that it lost the focus', true],
    ['as Firefox and WebKit, which say nothing', false],
  ])('is dropped with the panel: %s', async (_browser, isTold) => {
    const { editor, panel } = await setup();
    await type(panel, 'start', '9');
    if (isTold) field(panel, 'start').dispatchEvent(new Event('blur'));
    panel.remove();
    await settled();
    expect(editor._clipEditing.setStart).not.toHaveBeenCalled();
    editor.after(panel);
    await panel.updateComplete;
    expect(field(panel, 'start').value).toBe('0:04.000');
  });

  it.each([true, false])(
    'is dropped by a move of the panel (told of the blur: %s)',
    async (isTold) => {
      const { editor, panel } = await setup();
      await type(panel, 'start', '9');
      if (isTold) field(panel, 'start').dispatchEvent(new Event('blur'));
      editor.before(panel);
      await settled();
      await panel.updateComplete;
      expect(editor._clipEditing.setStart).not.toHaveBeenCalled();
      expect(field(panel, 'start').value).toBe('0:04.000');
    }
  );

  const CLAPS: ClipFacts = { ...KICK, clipId: 'claps', name: 'Claps', start: 20 };

  // The press on another clip, or the app, selects that clip as it takes the focus.
  it('goes to its own clip, at once, when the focus goes to another one', async () => {
    const { editor, panel } = await setup();
    await type(panel, 'start', '9');
    field(panel, 'start').dispatchEvent(new FocusEvent('blur', { relatedTarget: editor }));
    expect(editor._clipEditing.setStart.mock.calls).toEqual([['kick', 9]]);
    editor.show(CLAPS);
    await panel.updateComplete;
    expect(editor._clipEditing.setStart).toHaveBeenCalledTimes(1);
    expect(field(panel, 'start').value).toBe('0:20.000');
  });

  it.each([true, false])(
    'goes to its own clip when the focus goes nowhere and another is selected (a draw is due: %s)',
    async (isDrawDue) => {
      const { editor, panel } = await setup();
      await type(panel, 'start', '9');
      if (isDrawDue) panel.requestUpdate();
      field(panel, 'start').dispatchEvent(new FocusEvent('blur'));
      editor.show(CLAPS);
      await settled();
      expect(editor._clipEditing.setStart.mock.calls).toEqual([['kick', 9]]);
      expect(field(panel, 'start').value).toBe('0:20.000');
    }
  );

  it('is dropped when the focus goes elsewhere from a panel that was hidden', async () => {
    const { editor, panel } = await setup();
    await type(panel, 'start', '9');
    field(panel, 'start').checkVisibility = () => false;
    field(panel, 'start').dispatchEvent(new FocusEvent('blur', { relatedTarget: editor }));
    await settled();
    expect(editor._clipEditing.setStart).not.toHaveBeenCalled();
    expect(field(panel, 'start').value).toBe('0:04.000');
  });

  it('is dropped when the focus leaves because the panel was hidden', async () => {
    const { editor, panel } = await setup();
    await type(panel, 'start', '9');
    field(panel, 'start').checkVisibility = () => false;
    await leave(panel, 'start');
    expect(editor._clipEditing.setStart).not.toHaveBeenCalled();
    expect(field(panel, 'start').value).toBe('0:04.000');
  });

  it('is not taken from a word an input method is composing', async () => {
    const { editor, panel } = await setup();
    await type(panel, 'start', '5');
    await press(panel, 'start', 'Enter', true);
    expect(editor._clipEditing.setStart).not.toHaveBeenCalled();
  });

  it('belongs to its clip: another one shows its own time', async () => {
    const { editor, panel } = await setup();
    await type(panel, 'start', '9');
    editor.show({ ...KICK, clipId: 'snare', name: 'Snare', start: 6 });
    await panel.updateComplete;
    expect(field(panel, 'start').value).toBe('0:06.000');
    await leave(panel, 'start');
    expect(editor._clipEditing.setStart).not.toHaveBeenCalled();
  });
});
