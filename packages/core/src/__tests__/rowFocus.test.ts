// @vitest-environment happy-dom
//
// #1115: what `createRowFocus` reads from the page. The editors' own tests
// cover their rows; these cover the parts a row of an app's can be made of. A
// list in a closed shadow root: `e2e/focus-after-removal.spec.ts` (happy-dom's
// `activeElement` throws there).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRowFocus, ignoreHeldEnter, type RowFocus } from '../index';

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const addRow = (name: string, html: string, to: ParentNode = document.body): HTMLElement => {
  const row = document.createElement('div');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', name);
  row.innerHTML = html;
  to.append(row);
  return row;
};

/** Rows a, b, … made alike, `make(name)` their content; the focus rule follows them. */
function list(names: string[], make: (name: string) => string, focus: RowFocus = createRowFocus()) {
  const rows = new Map(names.map((name) => [name, addRow(name, make(name))]));
  for (const [id, row] of rows) row.addEventListener('focusin', () => focus.enter(id, row));
  const remove = (id: string, fallback?: HTMLElement) => {
    const before = [...rows.keys()];
    rows.get(id)!.remove();
    rows.delete(id);
    if (!focus.isHeld()) return false;
    focus.move(before, [...rows.keys()], (at) => rows.get(at), fallback);
    return true;
  };
  return { focus, rows, remove };
}
const active = () => document.activeElement as HTMLElement;
const nextTask = () => new Promise((done) => setTimeout(done));

describe('the same control of the next row', () => {
  // Row b has two controls more in front, with no name: neither the place nor a
  // name that was not read finds the control wanted.
  it.each([
    [
      'aria-labelledby',
      (n: string) => `<i id="x-${n}">Freeze</i> <i id="y-${n}">${n}</i>
        <button aria-labelledby="x-${n} y-${n}" class="wanted"></button>`,
    ],
    [
      'a <label>',
      (n: string) => `<label>Level of ${n} <input class="wanted" type="text" /></label>`,
    ],
    ['its title', (n: string) => `<button title="Freeze ${n}" class="wanted"></button>`],
  ])('is found by %s', (_by, control) => {
    const other = '<button></button><input type="text" />';
    const { rows, remove } = list(['a', 'b'], (n) => (n === 'b' ? other + control(n) : control(n)));
    rows.get('a')!.querySelector<HTMLElement>('.wanted')!.focus();
    expect(remove('a')).toBe(true);
    expect(active().className).toBe('wanted');
  });

  it('may be an element with a closed shadow root that delegates its focus', () => {
    const name = 'closed-knob';
    customElements.define(
      name,
      class extends HTMLElement {
        constructor() {
          super();
          this.attachShadow({ mode: 'closed' });
          this.tabIndex = -1;
        }
      }
    );
    // Not in the list of what takes the focus by its markup.
    const { rows, remove } = list(['a', 'b'], () => `<button>FX</button><${name}></${name}>`);
    for (const row of rows.values()) row.querySelector(name)!.removeAttribute('tabindex');
    const knob = (id: string) => rows.get(id)!.querySelector<HTMLElement>(name)!;
    for (const id of ['a', 'b']) {
      vi.spyOn(knob(id), 'focus').mockImplementation(function (this: HTMLElement) {
        this.tabIndex = 0;
        HTMLElement.prototype.focus.call(this);
      });
    }
    knob('a').focus();
    remove('a');
    expect(active()).toBe(rows.get('b')?.querySelector(name));
  });
});

describe('a hold that is let go', () => {
  it('when a key or a click takes the focus out of the row, after its focus events', async () => {
    const { rows, remove } = list(['a', 'b'], () => '<button>Mute</button>');
    const elsewhere = document.body.appendChild(document.createElement('button'));
    const mute = rows.get('a')!.querySelector('button')!;
    mute.focus();
    // The browser runs the microtasks between `blur` and the new focus.
    const own = (event: Event) => event.stopImmediatePropagation();
    window.addEventListener('blur', own, { capture: true, once: true });
    mute.blur();
    mute.dispatchEvent(new FocusEvent('blur', { relatedTarget: elsewhere }));
    await Promise.resolve();
    elsewhere.focus();
    await nextTask();
    elsewhere.blur();
    expect(remove('a')).toBe(false);
    expect(active()).toBe(document.body);
  });

  it('not by a click from a control into its menu, drawn elsewhere: the control is known', async () => {
    const { focus, rows } = list(['a', 'b'], () => '<button>FX</button><button>Menu</button>');
    const item = document.body.appendChild(document.createElement('button'));
    const menu = rows.get('a')!.querySelectorAll('button')[1];
    menu.focus();
    const own = (event: Event) => event.stopImmediatePropagation();
    window.addEventListener('blur', own, { capture: true, once: true });
    menu.blur();
    menu.dispatchEvent(new FocusEvent('blur', { relatedTarget: item }));
    await Promise.resolve();
    item.focus();
    focus.enter('a', rows.get('a')!); // React's onFocus, through the portal
    await nextTask();
    expect(focus.isHeld()).toBe(true);
    rows.get('a')!.remove();
    item.remove();
    focus.move(['a', 'b'], ['b'], (id) => rows.get(id), null);
    expect(active()).toBe(rows.get('b')!.querySelectorAll('button')[1]);
  });

  it('not when the window is left and come back to', async () => {
    const { focus, rows, remove } = list(['a', 'b'], (n) => `<button>Menu ${n}</button>`);
    // A menu of the row, drawn elsewhere: no `focusin` of the row names it again.
    const item = document.body.appendChild(document.createElement('button'));
    rows.get('a')!.querySelector('button')!.focus();
    item.focus();
    focus.enter('a', rows.get('a')!);
    item.dispatchEvent(new FocusEvent('blur'));
    await nextTask();
    expect(focus.isHeld()).toBe(true);
    expect(remove('a')).toBe(true);
    // The focus is still in the menu, which is in the page: left there.
    expect(rows.size).toBe(1);
  });

  it('is not held while the focus is elsewhere, nor moved for an item of no list', () => {
    const { focus, rows } = list(['a', 'b'], () => '<button>Mute</button>');
    const elsewhere = document.body.appendChild(document.createElement('button'));
    rows.get('a')!.querySelector('button')!.focus();
    rows.get('a')!.remove();
    expect(focus.isHeld()).toBe(true);
    elsewhere.focus();
    expect(focus.isHeld()).toBe(false);
    elsewhere.blur();
    focus.move(['b'], ['b'], (id) => rows.get(id), elsewhere);
    expect(active()).toBe(document.body);
  });
});

describe('a key still down from the removal', () => {
  const key = (type: string, k: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true, ...init });
    active().dispatchEvent(event);
    return event.defaultPrevented;
  };
  const arrive = () => {
    const { rows, remove } = list(['a', 'b'], () => '<button>Mute</button>');
    rows.get('a')!.querySelector('button')!.focus();
    remove('a');
    expect(active()).toBe(rows.get('b')!.querySelector('button'));
  };

  it('does nothing, also when Shift is pressed and released meanwhile', () => {
    arrive();
    expect(key('keydown', 'Enter', { repeat: true })).toBe(true);
    expect(key('keydown', 'Shift')).toBe(false);
    expect(key('keydown', 'Enter', { repeat: true, shiftKey: true })).toBe(true);
    key('keyup', 'Shift');
    expect(key('keydown', 'Enter', { repeat: true })).toBe(true);
  });

  // Firefox repeats a held Enter, and clicks, with one of these pressed meanwhile.
  it.each(['ctrlKey', 'altKey', 'metaKey'])('does nothing with %s, an Enter', (modifier) => {
    arrive();
    expect(key('keydown', 'Enter', { repeat: true, [modifier]: true })).toBe(true);
    expect(key('keypress', 'Enter', { [modifier]: true })).toBe(true);
    expect(key('keydown', 'z', { repeat: true, [modifier]: true })).toBe(false);
  });

  it('acts once it is pressed again', () => {
    arrive();
    key('keydown', 'Enter', { repeat: true });
    key('keyup', 'Enter');
    expect(key('keydown', 'Enter')).toBe(false);
    expect(key('keydown', 'Enter', { repeat: true })).toBe(false);
  });

  it('does not stop a held Tab that comes by later', () => {
    arrive();
    const mute = active();
    mute.blur();
    mute.focus();
    expect(key('keydown', 'Tab', { repeat: true })).toBe(false);
  });
});

describe('ignoreHeldEnter on a container', () => {
  const heldOn = (target: Element) => {
    const preventDefault = vi.fn();
    return { key: 'Enter', repeat: true, target, preventDefault };
  };

  it('acts on the inputs that are buttons, and on no other', () => {
    const acts = (type: string) => {
      const input = document.createElement('input');
      input.type = type;
      const event = heldOn(input);
      ignoreHeldEnter(event);
      return event.preventDefault.mock.calls.length === 1;
    };
    const types = ['button', 'submit', 'reset', 'image', 'text', 'number', 'checkbox', 'range'];
    expect(types.filter(acts)).toEqual(['button', 'submit', 'reset', 'image']);
  });

  it("finds a button in an open shadow root from React's event, which has no composedPath", () => {
    const host = document.createElement('div');
    const button = document.createElement('button');
    const event = heldOn(host);
    ignoreHeldEnter({ ...event, nativeEvent: { composedPath: () => [button, host] } });
    expect(event.preventDefault).toHaveBeenCalledOnce();
    // Read after the dispatch, the path is empty: the target is what is left.
    const late = heldOn(button);
    ignoreHeldEnter({ ...late, nativeEvent: { composedPath: () => [] } });
    expect(late.preventDefault).toHaveBeenCalledOnce();
  });

  it('acts on the buttons in it, through open shadow roots, and on nothing else', () => {
    const box = document.body.appendChild(document.createElement('div'));
    box.innerHTML = '<button></button><textarea></textarea><span role="button"></span><b></b>';
    const inShadow = box.querySelector('b')!.attachShadow({ mode: 'open' });
    inShadow.innerHTML = '<button></button>';
    box.addEventListener('keydown', ignoreHeldEnter);
    const prevented = (el: Element) => {
      const event = new KeyboardEvent('keydown', {
        key: 'Enter',
        repeat: true,
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      el.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(prevented(box.querySelector('button')!)).toBe(true);
    expect(prevented(box.querySelector('span')!)).toBe(true);
    expect(prevented(inShadow.querySelector('button')!)).toBe(true);
    expect(prevented(box.querySelector('textarea')!)).toBe(false);
    // A browser names the host as the target there; happy-dom names the button.
    const preventDefault = vi.fn();
    const button = inShadow.querySelector('button')!;
    const target = box.querySelector('b')!;
    ignoreHeldEnter({
      key: 'Enter',
      repeat: true,
      target,
      composedPath: () => [button, inShadow, target, box],
      preventDefault,
    });
    expect(preventDefault).toHaveBeenCalledOnce();
  });
});
