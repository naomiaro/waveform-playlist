/**
 * `followSliderTouch()` (#1293): what a finger on a range input gives its
 * listeners. Core's tests run in node, with no DOM: an event of the input goes
 * to the window's capture listeners first, then to the input's, as in a page.
 * The order of events is the one Chromium sends (e2e/slider-touch.spec.ts runs
 * the real one, in both editors).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { followSliderTouch } from '../index';

/** A range input with `value` as an accessor of its class, as in the DOM. */
class FakeRange extends EventTarget {
  #value = '1';
  isConnected = true;
  /** The page's zoom by two fingers. */
  viewport = { scale: 1 };
  ownerDocument = {
    defaultView: Object.assign(new EventTarget(), { visualViewport: this.viewport }),
  };
  get value(): string {
    return this.#value;
  }
  set value(next: string) {
    this.#value = next;
  }
  /** Through the window's capture listeners first, then to the input's own. */
  override dispatchEvent(event: Event): boolean {
    Object.defineProperty(event, 'composedPath', { value: () => [this] });
    if (this.isConnected) this.ownerDocument.defaultView.dispatchEvent(event);
    return event.cancelBubble || super.dispatchEvent(event);
  }
}

let range: FakeRange;
let input: HTMLInputElement;
let heard: string[];

function fire(type: string, fields: object = {}): Event {
  const event = new Event(type, { bubbles: true, composed: true });
  for (const [key, value] of Object.entries(fields)) Object.defineProperty(event, key, { value });
  range.dispatchEvent(event);
  return event;
}

const at = (x: number, y: number, more: object = {}) => ({
  pointerId: 7,
  pointerType: 'touch',
  isPrimary: true,
  clientX: 100 + x,
  clientY: 100 + y,
  ...more,
});

const press = (more: object = {}) =>
  followSliderTouch(input, fire('pointerdown', at(0, 0, more)) as PointerEvent);

/** The browser moves the thumb and says so. */
const browserSets = (value: string) => {
  range.value = value;
  fire('input');
};

/** A finger lifts, with these still down on the range (or `elsewhere`). */
const lifts = (type: 'touchend' | 'touchcancel', still: { target: unknown }[] = []) =>
  fire(type, { touches: still });

beforeEach(() => {
  range = new FakeRange();
  input = range as unknown as HTMLInputElement;
  heard = [];
  range.addEventListener('input', () => heard.push(range.value));
});

describe('followSliderTouch', () => {
  it('a scroll that starts on the input leaves the value, and nothing is heard', () => {
    press();
    browserSets('0.3');
    fire('pointermove', at(4, -16));
    fire('pointercancel', at(4, -16));
    expect(range.value).toBe('1');
    // A browser that goes on moving the thumb under a scrolling finger.
    fire('pointermove', at(40, -16));
    browserSets('0.4');
    expect(range.value).toBe('1');
    lifts('touchend');
    expect(heard).toEqual([]);

    // The next use is not affected: here a mouse.
    browserSets('0.5');
    expect(heard).toEqual(['0.5']);
  });

  it('a vertical swipe the browser does not take over is put back at its end', () => {
    press();
    browserSets('0.3');
    fire('pointermove', at(3, -40));
    fire('pointerup', at(3, -40));
    expect(range.value).toBe('1');
    expect(heard).toEqual([]);
    browserSets('0.5');
    expect(heard).toEqual(['0.5']);
  });

  it('a tap, also one that wobbles, sets the value once, at the release', () => {
    press();
    browserSets('0.3');
    fire('pointermove', at(2, 9));
    expect(heard).toEqual([]);
    fire('pointerup', at(2, 9));
    expect(heard).toEqual(['0.3']);

    // The next touch is followed as well.
    press();
    browserSets('0.8');
    fire('pointercancel', at(0, -20));
    expect(range.value).toBe('0.3');
    expect(heard).toEqual(['0.3']);
  });

  it('a horizontal drag sets the value from its first 10 px on', () => {
    press();
    browserSets('0.3');
    fire('pointermove', at(9, 0));
    browserSets('0.32');
    expect(heard).toEqual([]);
    fire('pointermove', at(11, 10));
    expect(heard).toEqual(['0.32']);
    browserSets('0.4');
    // Down now, and still the input's.
    fire('pointermove', at(12, 60));
    fire('pointerup', at(12, 60));
    expect(heard).toEqual(['0.32', '0.4']);
    expect(range.value).toBe('0.4');
  });

  it('a diagonal of 45 degrees is a scroll', () => {
    press();
    browserSets('0.3');
    fire('pointermove', at(30, 30));
    fire('pointerup', at(30, 30));
    expect(range.value).toBe('1');
  });

  it('a mouse and a pen are left alone', () => {
    for (const pointerType of ['mouse', 'pen']) {
      heard = [];
      press({ pointerType });
      browserSets('0.3');
      expect(heard).toEqual(['0.3']);
      fire('pointerup', at(0, 0));
    }
  });

  it('a tap that sets nothing sends no event', () => {
    press();
    fire('pointerup', at(0, 0));
    expect(heard).toEqual([]);
  });

  it('a value the app sets under the finger stays when the finger scrolls', () => {
    press();
    browserSets('0.4');
    range.value = '0.6';
    fire('pointercancel', at(0, -20));
    expect(range.value).toBe('0.6');
    expect(heard).toEqual([]);
  });

  it('a tap counts though a render drew the old value under the finger', () => {
    press();
    browserSets('0.3');
    range.value = '1';
    fire('pointerup', at(0, 0));
    expect(heard).toEqual(['0.3']);
  });

  it("gives the value out past a setter of the element's own (React's)", () => {
    const written: string[] = [];
    Object.defineProperty(range, 'value', {
      configurable: true,
      get: () => Reflect.get(FakeRange.prototype, 'value', range),
      set: (next: string) => {
        written.push(next);
        Reflect.set(FakeRange.prototype, 'value', next, range);
      },
    });
    Object.getOwnPropertyDescriptor(FakeRange.prototype, 'value')!.set!.call(range, '0.3');
    press();
    fire('input');
    Object.getOwnPropertyDescriptor(FakeRange.prototype, 'value')!.set!.call(range, '1');
    fire('pointerup', at(0, 0));
    expect(written).toEqual([]);
    expect(heard).toEqual(['0.3']);
  });

  it('another finger and another input are not followed', () => {
    press();
    browserSets('0.3');
    fire('pointermove', at(0, 40, { pointerId: 8 }));
    fire('pointercancel', at(0, 40, { pointerId: 8 }));
    fire('pointerup', at(0, 0, { pointerId: 8 }));
    expect(heard).toEqual([]);
    const other = new Event('input');
    range.ownerDocument.defaultView.dispatchEvent(other);
    expect(other.cancelBubble).toBe(false);
    fire('pointerup', at(0, 0));
    expect(heard).toEqual(['0.3']);
  });

  it('a second press during the touch does not follow it twice', () => {
    press();
    press({ pointerId: 8, isPrimary: false });
    browserSets('0.3');
    fire('pointerup', at(0, 0, { pointerId: 8 }));
    lifts('touchend', [{ target: range }]);
    expect(heard).toEqual([]);
    fire('pointerup', at(0, 0));
    expect(heard).toEqual(['0.3']);
  });

  it('a scroll whose lift was not seen ends at the next press', () => {
    press();
    browserSets('0.3');
    fire('pointercancel', at(0, -20));
    press();
    browserSets('0.4');
    fire('pointerup', at(0, 0));
    expect(heard).toEqual(['0.4']);
  });

  it('a value the app sets under the finger stays though the browser moves the thumb after it', () => {
    press();
    browserSets('0.7');
    range.value = '0.5';
    fire('pointermove', at(6, -2));
    browserSets('0.75');
    fire('pointercancel', at(6, -20));
    expect(range.value).toBe('0.5');

    // And one it sets while the finger scrolls, where only touch events come.
    range.value = '0.6';
    fire('touchmove');
    browserSets('0.8');
    expect(range.value).toBe('0.6');

    // Also when it is the one the browser had set.
    range.value = '0.8';
    fire('touchmove');
    browserSets('0.9');
    expect(range.value).toBe('0.8');
    expect(heard).toEqual([]);
  });

  it('a value the app sets before the browser sets one stays', () => {
    press();
    range.value = '0.5';
    fire('touchmove');
    browserSets('0.7');
    fire('pointermove', at(0, -40));
    fire('pointerup', at(0, -40));
    expect(range.value).toBe('0.5');
  });

  it('the 10 px are of the screen: on a zoomed page a drag of fewer CSS px counts', () => {
    range.viewport.scale = 3;
    press();
    browserSets('0.3');
    fire('pointermove', at(3, 0));
    expect(heard).toEqual([]);
    fire('pointermove', at(4, 0));
    expect(heard).toEqual(['0.3']);
  });

  it('touchcancel ends a scroll', () => {
    press();
    browserSets('0.3');
    fire('pointercancel', at(0, -20));
    lifts('touchcancel');
    browserSets('0.5');
    expect(heard).toEqual(['0.5']);
  });

  it('touchcancel with no pointercancel before it takes the value back', () => {
    press();
    browserSets('0.3');
    lifts('touchcancel', [{ target: range }]);
    expect(range.value).toBe('0.3');
    lifts('touchcancel');
    expect(range.value).toBe('1');
    browserSets('0.5');
    expect(heard).toEqual(['0.5']);
  });

  it('touchend with no pointerup before it is the lift', () => {
    press();
    browserSets('0.3');
    lifts('touchend');
    expect(heard).toEqual(['0.3']);
    fire('pointerup', at(0, 0));
    browserSets('0.5');
    expect(heard).toEqual(['0.3', '0.5']);
  });

  it('a scroll goes on while another finger lifts, and ends with the last one on the input', () => {
    press();
    browserSets('0.3');
    fire('pointercancel', at(0, -20));
    lifts('touchend', [{ target: range }]);
    browserSets('0.4');
    expect(range.value).toBe('1');
    lifts('touchend', [{ target: 'elsewhere' }]);
    browserSets('0.5');
    expect(heard).toEqual(['0.5']);
  });

  it('a slider taken out of the page during a scroll is not deaf when it comes back', () => {
    press();
    browserSets('0.3');
    fire('pointercancel', at(0, -20));
    range.isConnected = false;
    lifts('touchend');
    range.isConnected = true;
    browserSets('0.5');
    expect(heard).toEqual(['0.5']);
  });

  it('a slider taken out of the page under a finger gets its value back at the lift', () => {
    press();
    browserSets('0.3');
    range.isConnected = false;
    lifts('touchend');
    expect(range.value).toBe('1');
    expect(heard).toEqual([]);
  });

  it('a press whose lift was not seen ends at the next first finger or mouse press', () => {
    for (const pointerType of ['touch', 'mouse']) {
      heard = [];
      range.value = '1';
      press();
      browserSets('0.3');
      press({ pointerId: 9, pointerType });
      expect(range.value).toBe('1');
      browserSets('0.4');
      fire('pointerup', at(0, 0, { pointerId: 9 }));
      expect(heard).toEqual(['0.4']);
    }
  });

  it('a second finger on a slider being dragged does not hold its value back', () => {
    press();
    browserSets('0.3');
    fire('pointermove', at(12, 0));
    press({ pointerId: 8, isPrimary: false });
    browserSets('0.4');
    expect(heard).toEqual(['0.3', '0.4']);
    // The first finger lifts: the next touch is followed again.
    fire('pointerup', at(12, 0));
    press();
    browserSets('0.8');
    fire('pointercancel', at(0, -20));
    expect(range.value).toBe('0.4');
  });

  it('a drag stays a drag through a pointercancel', () => {
    press();
    browserSets('0.3');
    fire('pointermove', at(12, 0));
    fire('pointercancel', at(12, 40));
    browserSets('0.4');
    lifts('touchcancel');
    expect(range.value).toBe('0.4');
    expect(heard).toEqual(['0.3', '0.4']);
  });

  it('a value the app sets during a drag stays at every end of it', () => {
    for (const end of ['pointerup', 'touchend', 'touchcancel']) {
      heard = [];
      press();
      browserSets('0.3');
      fire('pointermove', at(12, 0));
      range.value = '0.6';
      fire(end, { ...at(12, 0), touches: [] });
      expect(range.value, end).toBe('0.6');
      expect(heard, end).toEqual(['0.3']);
    }
  });

  it('a key while the finger rests on the input is heard at the lift', () => {
    press();
    browserSets('0.3');
    browserSets('0.31');
    expect(heard).toEqual([]);
    fire('pointerup', at(0, 0));
    expect(heard).toEqual(['0.31']);
  });
});
