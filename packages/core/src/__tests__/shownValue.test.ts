import { describe, expect, it } from 'vitest';
import { shownValue } from '../shownValue';

describe('shownValue', () => {
  it('shows a number as itself, NaN and the infinities included', () => {
    expect(shownValue(0)).toBe('0');
    expect(shownValue(-1.5)).toBe('-1.5');
    expect(shownValue(NaN)).toBe('NaN');
    expect(shownValue(Infinity)).toBe('Infinity');
  });

  it('shows a string as a string, so one that holds a number is not read as that number', () => {
    expect(shownValue('0')).toBe('the string "0"');
    expect(shownValue('')).toBe('the string ""');
    expect(shownValue('say "hi"')).toBe('the string "say \\"hi\\""');
  });

  it('shows null and undefined as themselves', () => {
    expect(shownValue(null)).toBe('null');
    expect(shownValue(undefined)).toBe('undefined');
  });

  it('shows anything else by its type, never its contents', () => {
    expect(shownValue({})).toBe('a value of type object');
    expect(shownValue(new Number(4))).toBe('a value of type object');
    expect(shownValue(true)).toBe('a value of type boolean');
    expect(shownValue(1n)).toBe('a value of type bigint');
    expect(shownValue(Symbol('x'))).toBe('a value of type symbol');
    expect(shownValue(() => 1)).toBe('a value of type function');
  });

  it('shows an array by its parts, each named by the same rule', () => {
    expect(shownValue([4, 6])).toBe('[4, 6]');
    expect(shownValue([4, '6'])).toBe('[4, the string "6"]');
    expect(shownValue([])).toBe('[]');
    // eslint-disable-next-line no-sparse-arrays
    expect(shownValue([, 1])).toBe('[undefined, 1]');
    expect(shownValue([null, {}])).toBe('[null, a value of type object]');
  });

  it('shows a nested array by its type, so a cycle cannot recurse', () => {
    const cyclic: unknown[] = [1];
    cyclic.push(cyclic);
    expect(shownValue([[1]])).toBe('[a value of type object]');
    expect(shownValue(cyclic)).toBe('[1, a value of type object]');
  });

  it('does not throw for an array it cannot read: names it by its type', () => {
    const ownSlice = Object.assign([1, 2], { slice: 5 });
    class BadSpecies extends Array {
      static get [Symbol.species](): never {
        throw new Error('species');
      }
    }
    const throwingGetter = [1];
    Object.defineProperty(throwingGetter, 0, {
      get() {
        throw new Error('getter');
      },
    });
    const trap = new Proxy([1], {
      get() {
        throw new Error('trap');
      },
    });
    const revocable = Proxy.revocable([1], {});
    revocable.revoke();
    expect(shownValue(ownSlice)).toBe('[1, 2]');
    expect(shownValue(BadSpecies.from([1, 2]))).toBe('[1, 2]');
    expect(shownValue(throwingGetter)).toBe('a value of type object');
    expect(shownValue(trap)).toBe('a value of type object');
    expect(shownValue(revocable.proxy)).toBe('a value of type object');
    for (const length of ['abc', -3, Infinity, 1.5]) {
      const lying = new Proxy([1], {
        get: (t, k) => (k === 'length' ? length : Reflect.get(t, k)),
      });
      expect(shownValue(lying)).toBe('a value of type object');
    }
  });

  it('shows the first 10 parts of a longer array', () => {
    const many = Array.from({ length: 12 }, (_, i) => i);
    expect(shownValue(many)).toBe('[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, … 2 more]');
  });

  it('does not throw for a value String() cannot convert', () => {
    expect(shownValue(Object.create(null))).toBe('a value of type object');
  });
});
