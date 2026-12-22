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
  ownerDocument = { defaultView: new EventTarget() };
  get value(): string {
    return this.#value;
  }
  set value(next: string) {
    this.#value = next;
  }
  /** Through the window's capture listeners first, then to the input's own. */
  override dispatchEvent(event: Event): boolean {
    Object.defineProperty(event, 'composedPath', { value: () => [this] });
    this.ownerDocument.defaultView.dispatchEvent(event);
    return event.cancelBubble || super.dispatchEvent(new Event(event.type));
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
    fire('touchend');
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
    press({ pointerId: 8 });
    browserSets('0.3');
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
});
