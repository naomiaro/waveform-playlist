// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import {
  handleKeyboardEvent,
  isComposingKey,
  matchesKeyBinding,
  keyBelongsToFocusedControl,
} from '../keyboard';
import type { KeyboardShortcut } from '../keyboard';

function makeKeyboardEvent(
  key: string,
  overrides: Partial<KeyboardEventInit & { repeat: boolean }> = {}
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    ...overrides,
  });
  Object.defineProperty(event, 'target', { value: document.body });
  return event;
}

describe('handleKeyboardEvent', () => {
  let action: Mock<() => void>;
  let shortcuts: KeyboardShortcut[];

  beforeEach(() => {
    action = vi.fn();
    shortcuts = [{ key: ' ', action, description: 'Play/Pause', preventDefault: true }];
  });

  it('calls action on matching keydown', () => {
    handleKeyboardEvent(makeKeyboardEvent(' '), shortcuts, true);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('does not call action when disabled', () => {
    handleKeyboardEvent(makeKeyboardEvent(' '), shortcuts, false);
    expect(action).not.toHaveBeenCalled();
  });

  it('does not call action on key repeat', () => {
    handleKeyboardEvent(makeKeyboardEvent(' ', { repeat: true }), shortcuts, true);
    expect(action).not.toHaveBeenCalled();
  });

  it('does not call action for non-matching key', () => {
    handleKeyboardEvent(makeKeyboardEvent('a'), shortcuts, true);
    expect(action).not.toHaveBeenCalled();
  });

  it('matches keys case-insensitively', () => {
    const sAction = vi.fn();
    const sShortcuts: KeyboardShortcut[] = [{ key: 's', action: sAction, description: 'Split' }];
    handleKeyboardEvent(makeKeyboardEvent('S'), sShortcuts, true);
    expect(sAction).toHaveBeenCalledTimes(1);
  });

  it('does not call action when target is an input element', () => {
    const input = document.createElement('input');
    const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true });
    Object.defineProperty(event, 'target', { value: input });
    handleKeyboardEvent(event, shortcuts, true);
    expect(action).not.toHaveBeenCalled();
  });

  it('does not call action when target is a textarea element', () => {
    const textarea = document.createElement('textarea');
    const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true });
    Object.defineProperty(event, 'target', { value: textarea });
    handleKeyboardEvent(event, shortcuts, true);
    expect(action).not.toHaveBeenCalled();
  });

  it('does not call action when target is contentEditable', () => {
    const div = document.createElement('div');
    Object.defineProperty(div, 'isContentEditable', { value: true });
    const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true });
    Object.defineProperty(event, 'target', { value: div });
    handleKeyboardEvent(event, shortcuts, true);
    expect(action).not.toHaveBeenCalled();
  });

  describe('keys that belong to the focused control (#710)', () => {
    let escape: Mock<() => void>;
    let zero: Mock<() => void>;
    let all: KeyboardShortcut[];

    beforeEach(() => {
      escape = vi.fn();
      zero = vi.fn();
      all = [
        { key: ' ', action },
        { key: 'Escape', action: escape },
        { key: '0', action: zero },
      ];
    });

    /** A keydown whose target is `el`; `path` simulates what composedPath() reports. */
    function keydownOn(el: Element, key: string, path?: EventTarget[]) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      Object.defineProperty(event, 'target', { value: path ? path[path.length - 1] : el });
      if (path) Object.defineProperty(event, 'composedPath', { value: () => path });
      return event;
    }

    /** Makes `el.matches(selector)` answer for the pseudo-classes the handler asks about. */
    function withPseudo(el: Element, answers: Record<string, boolean>) {
      const original = el.matches.bind(el);
      el.matches = (selector: string) =>
        selector in answers ? answers[selector] : original(selector);
      return el;
    }

    it('leaves every key to a <select>', () => {
      const select = document.createElement('select');
      for (const key of [' ', 'Escape', '0']) {
        const event = keydownOn(select, key);
        handleKeyboardEvent(event, all, true);
        expect(event.defaultPrevented).toBe(false);
      }
      expect(action).not.toHaveBeenCalled();
      expect(escape).not.toHaveBeenCalled();
      expect(zero).not.toHaveBeenCalled();
    });

    it('leaves Escape to an open modal dialog, wherever focus is inside it', () => {
      const dialog = withPseudo(document.createElement('dialog'), { ':modal': true });
      dialog.setAttribute('open', '');
      const inner = document.createElement('div');
      dialog.appendChild(inner);
      document.body.appendChild(dialog);

      const event = keydownOn(inner, 'Escape');
      handleKeyboardEvent(event, all, true);
      expect(escape).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);

      // Other shortcuts still work with focus inside the dialog.
      handleKeyboardEvent(keydownOn(inner, '0'), all, true);
      expect(zero).toHaveBeenCalledTimes(1);
      dialog.remove();
    });

    it('leaves Escape to an open modal dialog when focus is outside it', () => {
      // Clicking the dialog's padding can leave focus on <body>.
      const dialog = withPseudo(document.createElement('dialog'), { ':modal': true });
      dialog.setAttribute('open', '');
      document.body.appendChild(dialog);

      const event = keydownOn(document.body, 'Escape');
      handleKeyboardEvent(event, all, true);
      expect(escape).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
      expect(keyBelongsToFocusedControl(event)).toBe(true);

      // Only Escape: other shortcuts are unaffected, and so is Escape once it closes.
      handleKeyboardEvent(keydownOn(document.body, '0'), all, true);
      expect(zero).toHaveBeenCalledTimes(1);
      dialog.remove();
      handleKeyboardEvent(keydownOn(document.body, 'Escape'), all, true);
      expect(escape).toHaveBeenCalledTimes(1);
    });

    it('leaves Escape to an aria-modal container', () => {
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      const inner = document.createElement('div');
      modal.appendChild(inner);
      document.body.appendChild(modal);
      handleKeyboardEvent(keydownOn(inner, 'Escape'), all, true);
      expect(escape).not.toHaveBeenCalled();
      modal.remove();
    });

    it('ignores an aria-modal container that is hidden', () => {
      // A closed custom dialog left in the page with the attribute still set.
      const modal = document.createElement('div');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('hidden', '');
      document.body.appendChild(modal);
      handleKeyboardEvent(keydownOn(document.body, 'Escape'), all, true);
      expect(escape).toHaveBeenCalledTimes(1);

      const invisible = document.createElement('div');
      invisible.setAttribute('aria-modal', 'true');
      // visibility: hidden / opacity: 0 (an animated modal while closed) need
      // the options; without them checkVisibility only sees display: none.
      const checkVisibility = vi.fn((options?: Record<string, boolean>) =>
        options?.visibilityProperty && options?.opacityProperty ? false : true
      );
      (invisible as unknown as { checkVisibility: typeof checkVisibility }).checkVisibility =
        checkVisibility;
      document.body.appendChild(invisible);
      handleKeyboardEvent(keydownOn(document.body, 'Escape'), all, true);
      expect(escape).toHaveBeenCalledTimes(2);
      expect(checkVisibility).toHaveBeenCalled();

      const ariaHidden = document.createElement('div');
      ariaHidden.setAttribute('aria-modal', 'true');
      ariaHidden.setAttribute('aria-hidden', 'true');
      document.body.appendChild(ariaHidden);
      handleKeyboardEvent(keydownOn(document.body, 'Escape'), all, true);
      expect(escape).toHaveBeenCalledTimes(3);
      modal.remove();
      invisible.remove();
      ariaHidden.remove();
    });

    it('leaves Escape to an open modal even when the event has no element target', () => {
      const dialog = withPseudo(document.createElement('dialog'), { ':modal': true });
      dialog.setAttribute('open', '');
      document.body.appendChild(dialog);
      const event = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(event, 'target', { value: document });
      handleKeyboardEvent(event, all, true);
      expect(escape).not.toHaveBeenCalled();
      dialog.remove();
    });

    it('still handles Escape in a non-modal or closed dialog', () => {
      const nonModal = withPseudo(document.createElement('dialog'), { ':modal': false });
      nonModal.setAttribute('open', '');
      document.body.appendChild(nonModal);
      handleKeyboardEvent(keydownOn(nonModal, 'Escape'), all, true);
      expect(escape).toHaveBeenCalledTimes(1);

      const closed = withPseudo(document.createElement('dialog'), { ':modal': true });
      document.body.appendChild(closed);
      handleKeyboardEvent(keydownOn(closed, 'Escape'), all, true);
      expect(escape).toHaveBeenCalledTimes(2);
      nonModal.remove();
      closed.remove();
    });

    describe('buttons, links and inputs', () => {
      let host: HTMLElement;

      beforeEach(() => {
        host = document.createElement('div');
        document.body.appendChild(host);
      });

      afterEach(() => {
        host.remove();
      });

      function make(kind: string): HTMLElement {
        const el = document.createElement(kind === 'role' ? 'div' : kind);
        if (kind === 'a') el.setAttribute('href', '#x');
        if (kind === 'role') el.setAttribute('role', 'button');
        host.appendChild(el);
        return el;
      }

      describe.each(['button', 'summary'])('%s', (kind) => {
        it('keeps Space and Enter while it has focus', () => {
          const el = make(kind);
          const enter = vi.fn();
          const withEnter = [...all, { key: 'Enter', action: enter }];
          for (const key of [' ', 'Enter']) {
            const event = keydownOn(el, key);
            handleKeyboardEvent(event, withEnter, true);
            expect(event.defaultPrevented).toBe(false);
          }
          expect(action).not.toHaveBeenCalled();
          expect(enter).not.toHaveBeenCalled();
        });

        it('does not keep other keys', () => {
          const el = make(kind);
          handleKeyboardEvent(keydownOn(el, '0'), all, true);
          handleKeyboardEvent(keydownOn(el, 'Escape'), all, true);
          expect(zero).toHaveBeenCalledTimes(1);
          expect(escape).toHaveBeenCalledTimes(1);
        });
      });

      it('a link keeps Enter but not Space: Space does not activate a link', () => {
        const link = make('a');
        const enter = vi.fn();
        const withEnter = [...all, { key: 'Enter', action: enter }];
        const enterEvent = keydownOn(link, 'Enter');
        handleKeyboardEvent(enterEvent, withEnter, true);
        expect(enter).not.toHaveBeenCalled();
        expect(enterEvent.defaultPrevented).toBe(false);

        handleKeyboardEvent(keydownOn(link, ' '), withEnter, true);
        expect(action).toHaveBeenCalledTimes(1);
      });

      it('a disabled button keeps nothing', () => {
        const button = make('button') as HTMLButtonElement;
        button.disabled = true;
        handleKeyboardEvent(keydownOn(button, ' '), all, true);
        expect(action).toHaveBeenCalledTimes(1);
      });

      it('a button with aria-disabled="true" keeps nothing: Space and Enter reach the shortcuts', () => {
        // An unavailable button keeps focus (#726) and uses no keys, as a
        // disabled one does: after Stop, Space plays.
        const button = make('button');
        button.setAttribute('aria-disabled', 'true');
        const enter = vi.fn();
        const withEnter = [...all, { key: 'Enter', action: enter }];
        const space = keydownOn(button, ' ');
        handleKeyboardEvent(space, withEnter, true);
        handleKeyboardEvent(keydownOn(button, 'Enter'), withEnter, true);
        expect(action).toHaveBeenCalledTimes(1);
        expect(enter).toHaveBeenCalledTimes(1);
        expect(space.defaultPrevented).toBe(true);
      });

      it('a button with aria-disabled="false" keeps Space and Enter', () => {
        const button = make('button');
        button.setAttribute('aria-disabled', 'false');
        handleKeyboardEvent(keydownOn(button, ' '), all, true);
        expect(action).not.toHaveBeenCalled();
      });

      it.each(['range', 'checkbox', 'text'])('<input type="%s"> keeps every key', (type) => {
        const input = document.createElement('input');
        input.setAttribute('type', type);
        host.appendChild(input);
        for (const key of [' ', 'Enter', '0', 'Escape']) {
          const event = keydownOn(input, key);
          handleKeyboardEvent(event, [...all, { key: 'Enter', action }], true);
          expect(event.defaultPrevented).toBe(false);
        }
        expect(action).not.toHaveBeenCalled();
        expect(zero).not.toHaveBeenCalled();
        expect(escape).not.toHaveBeenCalled();
      });

      it('a <select> keeps every key', () => {
        // A focused dropdown behaves as it does everywhere else: Space opens it.
        const select = document.createElement('select');
        host.appendChild(select);
        for (const key of [' ', 'Enter', 'Escape', '0']) {
          const event = keydownOn(select, key);
          handleKeyboardEvent(event, [...all, { key: 'Enter', action }], true);
          expect(event.defaultPrevented).toBe(false);
        }
        expect(action).not.toHaveBeenCalled();
        expect(escape).not.toHaveBeenCalled();
        expect(zero).not.toHaveBeenCalled();
      });

      it('does not yield to an ARIA-role widget: only its own script knows its keys', () => {
        // e.g. a drag handle of the app's: role="button", focusable, pointer-only.
        handleKeyboardEvent(keydownOn(make('role'), ' '), all, true);
        expect(action).toHaveBeenCalledTimes(1);
      });

      it('treats a link without href as plain content', () => {
        const a = document.createElement('a');
        host.appendChild(a);
        handleKeyboardEvent(keydownOn(a, ' '), all, true);
        expect(action).toHaveBeenCalledTimes(1);
      });

      it('a shortcut gets Space once focus is not on a control', () => {
        const event = keydownOn(document.body, ' ');
        handleKeyboardEvent(event, all, true);
        expect(action).toHaveBeenCalledTimes(1);
        expect(event.defaultPrevented).toBe(true);
      });
    });

    it('looks through shadow DOM: the real target is the first entry of composedPath()', () => {
      // At a document listener, event.target is retargeted to the shadow host.
      const host = document.createElement('div');
      document.body.appendChild(host);

      const input = document.createElement('input');
      handleKeyboardEvent(keydownOn(input, ' ', [input, host, document.body]), all, true);
      expect(action).not.toHaveBeenCalled();

      // A modal dialog further up the composed path still owns Escape.
      const dialog = withPseudo(document.createElement('dialog'), { ':modal': true });
      dialog.setAttribute('open', '');
      const span = document.createElement('span');
      handleKeyboardEvent(
        keydownOn(span, 'Escape', [span, host, dialog, document.body]),
        all,
        true
      );
      expect(escape).not.toHaveBeenCalled();
      host.remove();
    });
  });

  it('calls preventDefault when shortcut.preventDefault is true', () => {
    const event = makeKeyboardEvent(' ');
    const spy = vi.spyOn(event, 'preventDefault');
    handleKeyboardEvent(event, shortcuts, true);
    expect(spy).toHaveBeenCalled();
  });

  it('does not call preventDefault when shortcut.preventDefault is false', () => {
    const noPrevent: KeyboardShortcut[] = [
      { key: ' ', action, description: 'test', preventDefault: false },
    ];
    const event = makeKeyboardEvent(' ');
    const spy = vi.spyOn(event, 'preventDefault');
    handleKeyboardEvent(event, noPrevent, true);
    expect(spy).not.toHaveBeenCalled();
  });

  describe('modifier key matching', () => {
    it('matches ctrlKey when specified', () => {
      const ctrlShortcuts: KeyboardShortcut[] = [
        { key: 'z', action, ctrlKey: true, description: 'Undo' },
      ];
      handleKeyboardEvent(makeKeyboardEvent('z', { ctrlKey: true }), ctrlShortcuts, true);
      expect(action).toHaveBeenCalledTimes(1);

      handleKeyboardEvent(makeKeyboardEvent('z', { ctrlKey: false }), ctrlShortcuts, true);
      expect(action).toHaveBeenCalledTimes(1); // Still 1 — not called again
    });

    it('matches shiftKey when specified', () => {
      const shiftShortcuts: KeyboardShortcut[] = [
        { key: 's', action, shiftKey: true, description: 'Split at selection' },
      ];
      handleKeyboardEvent(makeKeyboardEvent('S', { shiftKey: true }), shiftShortcuts, true);
      expect(action).toHaveBeenCalledTimes(1);

      handleKeyboardEvent(makeKeyboardEvent('s', { shiftKey: false }), shiftShortcuts, true);
      expect(action).toHaveBeenCalledTimes(1);
    });

    // #823: a binding that names no Ctrl, Cmd or Alt is the key alone. Before,
    // an unset modifier matched any state, so `s` also ran on Cmd+S and took
    // the browser's own shortcut with it.
    it.each(['ctrlKey', 'metaKey', 'altKey'] as const)(
      'a shortcut that does not name %s does not run while it is held',
      (modifier) => {
        const event = makeKeyboardEvent(' ', { [modifier]: true });
        const prevent = vi.spyOn(event, 'preventDefault');
        handleKeyboardEvent(event, shortcuts, true);
        expect(action).not.toHaveBeenCalled();
        expect(prevent).not.toHaveBeenCalled();
      }
    );

    it('a shortcut that does not name shiftKey runs with Shift held or not', () => {
      handleKeyboardEvent(makeKeyboardEvent(' ', { shiftKey: true }), shortcuts, true);
      handleKeyboardEvent(makeKeyboardEvent(' '), shortcuts, true);
      expect(action).toHaveBeenCalledTimes(2);
    });

    it('the key alone and the key with a modifier are two shortcuts, in either order', () => {
      const plain = vi.fn();
      const withMeta = vi.fn();
      const list: KeyboardShortcut[] = [
        { key: 's', action: plain },
        { key: 's', metaKey: true, action: withMeta },
      ];
      handleKeyboardEvent(makeKeyboardEvent('s', { metaKey: true }), list, true);
      expect(withMeta).toHaveBeenCalledTimes(1);
      expect(plain).not.toHaveBeenCalled();

      handleKeyboardEvent(makeKeyboardEvent('s'), [...list].reverse(), true);
      expect(plain).toHaveBeenCalledTimes(1);
      expect(withMeta).toHaveBeenCalledTimes(1);
    });

    it('of two shortcuts for the same combination the first in the list runs', () => {
      const first = vi.fn();
      const second = vi.fn();
      handleKeyboardEvent(
        makeKeyboardEvent('s'),
        [
          { key: 's', action: first },
          { key: 's', action: second },
        ],
        true
      );
      expect(first).toHaveBeenCalledTimes(1);
      expect(second).not.toHaveBeenCalled();
    });
  });

  describe('multiple shortcuts', () => {
    it('calls the correct action for each key', () => {
      const playAction = vi.fn();
      const stopAction = vi.fn();
      const multi: KeyboardShortcut[] = [
        { key: ' ', action: playAction, description: 'Play' },
        { key: 'Escape', action: stopAction, description: 'Stop' },
      ];

      handleKeyboardEvent(makeKeyboardEvent(' '), multi, true);
      expect(playAction).toHaveBeenCalledTimes(1);
      expect(stopAction).not.toHaveBeenCalled();

      handleKeyboardEvent(makeKeyboardEvent('Escape'), multi, true);
      expect(stopAction).toHaveBeenCalledTimes(1);
    });
  });
});

describe('the labels of a shortcut (#770)', () => {
  // Core draws no text for a shortcut: the words for keys and modifiers are the
  // app's, in its own language. `getShortcutLabel` (English only) is removed.
  it('are not built by core', async () => {
    expect(Object.keys(await import('../index'))).not.toContain('getShortcutLabel');
  });
});

describe('matchesKeyBinding', () => {
  it('reads an event without modifier fields as no modifier held', () => {
    const bare = { key: 'k' } as KeyboardEvent;
    expect(matchesKeyBinding(bare, { key: 'k' })).toBe(true);
    expect(matchesKeyBinding(bare, { key: 'k', shiftKey: false })).toBe(true);
    expect(matchesKeyBinding(bare, { key: 'k', ctrlKey: true })).toBe(false);
    expect(matchesKeyBinding(bare, { key: 'k', shiftKey: true })).toBe(false);
  });

  const ev = (init: KeyboardEventInit) => new KeyboardEvent('keydown', init);

  it('matches key case-insensitively', () => {
    expect(matchesKeyBinding(ev({ key: 'S' }), { key: 's' })).toBe(true);
  });

  it.each(['ctrlKey', 'metaKey', 'altKey'] as const)(
    'an unset %s must NOT be pressed',
    (modifier) => {
      expect(matchesKeyBinding(ev({ key: 'a', [modifier]: true }), { key: 'a' })).toBe(false);
      expect(matchesKeyBinding(ev({ key: 'a' }), { key: 'a' })).toBe(true);
    }
  );

  it('null reads as unset, for every modifier (plain JavaScript)', () => {
    const binding = {
      key: 'a',
      ctrlKey: null,
      metaKey: null,
      altKey: null,
      shiftKey: null,
    } as unknown as Parameters<typeof matchesKeyBinding>[1];
    expect(matchesKeyBinding(ev({ key: 'a' }), binding)).toBe(true);
    expect(matchesKeyBinding(ev({ key: 'a', ctrlKey: true }), binding)).toBe(false);
    expect(matchesKeyBinding(ev({ key: 'A', shiftKey: true }), binding)).toBe(true);
  });

  it('an unset shiftKey matches either state: Shift changes the key itself', () => {
    expect(matchesKeyBinding(ev({ key: '{', shiftKey: true }), { key: '{' })).toBe(true);
    expect(matchesKeyBinding(ev({ key: '?', shiftKey: true }), { key: '?' })).toBe(true);
    expect(matchesKeyBinding(ev({ key: 'A', shiftKey: true }), { key: 'a' })).toBe(true);
  });

  it('shiftKey: false must NOT be pressed', () => {
    expect(matchesKeyBinding(ev({ key: 'S', shiftKey: true }), { key: 's', shiftKey: false })).toBe(
      false
    );
    expect(matchesKeyBinding(ev({ key: 's' }), { key: 's', shiftKey: false })).toBe(true);
  });

  it('a named modifier with another one held does not match', () => {
    expect(
      matchesKeyBinding(ev({ key: 'z', ctrlKey: true, altKey: true }), { key: 'z', ctrlKey: true })
    ).toBe(false);
  });

  it('explicit false modifier must NOT be pressed', () => {
    expect(matchesKeyBinding(ev({ key: 'a', ctrlKey: true }), { key: 'a', ctrlKey: false })).toBe(
      false
    );
  });

  it('explicit true modifier must be pressed', () => {
    expect(matchesKeyBinding(ev({ key: 'z', shiftKey: true }), { key: 'z', shiftKey: true })).toBe(
      true
    );
    expect(matchesKeyBinding(ev({ key: 'z' }), { key: 'z', shiftKey: true })).toBe(false);
  });
});

describe('an Escape that was already handled', () => {
  // A drag that took the key (dnd-kit's pointer sensor, <daw-editor>'s drag
  // cancel) has prevented its default: the Escape cancelled the drag and does
  // nothing else (#848).
  const handled = (key: string) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    event.preventDefault();
    return event;
  };

  it('does not run an Escape shortcut when the default was prevented', () => {
    const action = vi.fn();
    handleKeyboardEvent(handled('Escape'), [{ key: 'Escape', action }], true);
    expect(action).not.toHaveBeenCalled();
  });

  it('still runs an Escape shortcut when the default was not prevented', () => {
    const action = vi.fn();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    handleKeyboardEvent(event, [{ key: 'Escape', action }], true);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('an Escape one shortcut list handled still reaches a second list', () => {
    // Two lists that both bind Escape (playback's Stop and an app's own, or
    // the annotation deselect): before #848 both ran (review of #915).
    const first = vi.fn();
    const second = vi.fn();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    handleKeyboardEvent(event, [{ key: 'Escape', action: first }], true);
    handleKeyboardEvent(event, [{ key: 'Escape', action: second }], true);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('still runs a non-Escape shortcut whose default was prevented', () => {
    const action = vi.fn();
    handleKeyboardEvent(handled(' '), [{ key: ' ', action }], true);
    expect(action).toHaveBeenCalledTimes(1);
  });
});

describe('isComposingKey (#1292)', () => {
  it('detects active IME composition via isComposing, Process key, or legacy keyCode 229', () => {
    expect(isComposingKey(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }))).toBe(
      true
    );
    expect(isComposingKey(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true }))).toBe(
      true
    );
    expect(isComposingKey(new KeyboardEvent('keydown', { key: 'Process' }))).toBe(true);
    expect(isComposingKey({ isComposing: false, key: 'Enter', keyCode: 229 })).toBe(true);
    expect(isComposingKey(new KeyboardEvent('keydown', { key: 'Enter' }))).toBe(false);
  });

  it('ignores shortcuts while an IME composition is active', () => {
    const action = vi.fn();
    handleKeyboardEvent(
      makeKeyboardEvent('Escape', { isComposing: true }),
      [{ key: 'Escape', action }],
      true
    );
    expect(action).not.toHaveBeenCalled();
  });
});
