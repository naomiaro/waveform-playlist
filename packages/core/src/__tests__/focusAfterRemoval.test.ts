/**
 * The rule of #1115 without a DOM (core's tests run in node). `createRowFocus`
 * is tested through real elements in browser (`focusAfterTrackRemoval.test.tsx`),
 * dawcore (`daw-editor-focus-after-track-removal.test.ts`) and e2e.
 */
import { describe, expect, it, vi } from 'vitest';
import { focusAfterRemoval, ignoreHeldEnter } from '../index';
import { controlsToTry, type MarkedRow } from '../focusAfterRemoval';

describe('focusAfterRemoval', () => {
  const before = ['a', 'b', 'c', 'd'];
  it('names the next item, then the ones after it, then the ones before it, nearest first', () => {
    expect(focusAfterRemoval('b', before, ['a', 'c', 'd'])).toEqual(['c', 'd', 'a']);
    expect(focusAfterRemoval('d', before, ['a', 'b', 'c'])).toEqual(['c', 'b', 'a']);
  });
  it('passes over items removed in the same change, and leaves out new ones', () => {
    expect(focusAfterRemoval('b', before, ['x', 'a', 'd'])).toEqual(['d', 'a']);
  });
  it('is empty for an item still there, one never listed, and when none is left', () => {
    expect(focusAfterRemoval('b', before, ['b', 'a'])).toEqual([]);
    expect(focusAfterRemoval('x', before, ['a'])).toEqual([]);
    expect(focusAfterRemoval('b', before, ['x', 'y'])).toEqual([]);
  });
});

describe('controlsToTry', () => {
  const row = (name: string, ...labels: string[]): MarkedRow => ({
    name,
    controls: labels.map((label) => ({ tag: 'button', label })),
  });
  const kick = row('Kick', 'Track menu', 'Mute, Kick', 'Solo, Kick', 'Remove track Kick');

  it('starts with the control of the same name, wherever it is in the row', () => {
    const midi = row('Keys', 'Mute, Keys', 'Solo, Keys', 'Remove track Keys');
    expect(controlsToTry(kick, 3, midi)[0]).toBe(2);
    expect(controlsToTry(kick, 1, midi)[0]).toBe(0);
  });
  it('for a control the row does not have, the nearest one before it, then after it', () => {
    const midi = row('Keys', 'Mute, Keys', 'Solo, Keys', 'Remove track Keys');
    expect(controlsToTry(kick, 0, midi)).toEqual([0, 1, 2]);
    const noSolo = row('Bass', 'Track menu', 'Mute, Bass', 'Remove track Bass');
    expect(controlsToTry(kick, 2, noSolo)).toEqual([1, 0, 2]);
  });
  it('tells controls of one name apart by their number', () => {
    const from = row('Kick', 'FX', 'FX', 'FX');
    expect(controlsToTry(from, 1, row('Bass', 'FX', 'Mute', 'FX', 'FX'))[0]).toBe(2);
    expect(controlsToTry(from, 2, row('Bass', 'FX', 'FX'))[0]).toBe(1);
  });
  it('takes the same place in a row made alike, for a name that says a state', () => {
    const from = row('Kick', 'Mute, Kick', 'Disarm Kick', 'Remove track Kick');
    const to = row('Bass', 'Mute, Bass', 'Arm Bass', 'Remove track Bass');
    expect(controlsToTry(from, 1, to)[0]).toBe(1);
  });
  it('finds the track name in a name that has it twice, or a letter of it before', () => {
    expect(
      controlsToTry(row('a', 'Mute', 'Remove track a'), 1, row('Bass', 'Remove track Bass', 'Mute'))
    ).toEqual([0, 1]);
  });
  it('does not take another kind of element for the same control', () => {
    const slider: MarkedRow = { name: 'B', controls: [{ tag: 'input', label: 'FX' }] };
    const two: MarkedRow = {
      name: 'B',
      controls: [...slider.controls, ...row('B', 'FX').controls],
    };
    expect(controlsToTry(row('A', 'FX'), 0, two)[0]).toBe(1);
  });
  it('is the row in order for a place that is not known, and empty for a row with nothing', () => {
    expect(controlsToTry(kick, -1, kick)).toEqual([0, 1, 2, 3]);
    expect(controlsToTry(kick, 1, row('Text'))).toEqual([]);
  });
});

describe('ignoreHeldEnter', () => {
  it('prevents the repeats of Enter only', () => {
    const prevented = (key: string, repeat: boolean) => {
      const preventDefault = vi.fn();
      const target = { tagName: 'BUTTON' } as unknown as EventTarget;
      ignoreHeldEnter({ key, repeat, target, preventDefault });
      return preventDefault.mock.calls.length;
    };
    expect(prevented('Enter', true)).toBe(1);
    expect(prevented('Enter', false)).toBe(0);
    expect(prevented('ArrowRight', true)).toBe(0);
  });
});
