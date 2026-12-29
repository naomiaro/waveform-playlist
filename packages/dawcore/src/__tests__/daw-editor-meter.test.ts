/**
 * `<daw-editor>`'s time signatures under core's rules (#1144): a `timeSignature`
 * or a `meterEntries` list that breaks them is refused with a warning, and the
 * old value is kept.
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { makeFakeAdapter, mountEditor, stubPeakPipeline } from './helpers/editor-harness';
import type { MeterChange, MusicalTime } from '@waveform-playlist/core';

const proto = HTMLElement.prototype as unknown as { attachInternals?: () => unknown };
const originalAttachInternals = proto.attachInternals;

beforeAll(async () => {
  proto.attachInternals = () => ({ states: new Set<string>() });
  await import('../elements/daw-editor');
});

afterAll(() => {
  proto.attachInternals = originalAttachInternals;
});

const mounted: HTMLElement[] = [];
afterEach(() => {
  for (const el of mounted.splice(0)) el.remove();
  vi.restoreAllMocks();
});

/** The editor as plain JavaScript sees it: any value can be set. */
interface MeterEditor extends HTMLElement {
  updateComplete: Promise<boolean>;
  timeSignature: unknown;
  meterEntries: unknown;
  readonly _musicalTime: MusicalTime;
}

const silence = () => vi.spyOn(console, 'warn').mockImplementation(() => {});
const texts = (warn: ReturnType<typeof silence>): string[] =>
  warn.mock.calls.map((call) => String(call[0]));

async function mount(adapter: ReturnType<typeof makeFakeAdapter>['adapter'] | null = null) {
  const editor = await mountEditor({ adapter, before: stubPeakPipeline });
  mounted.push(editor);
  return editor as unknown as MeterEditor;
}

const SEVEN_EIGHT_AT_BAR_2: MeterChange[] = [
  { beat: 0, numerator: 4, denominator: 4 },
  { beat: 4, numerator: 7, denominator: 8 },
];

const SEVEN_EIGHT_AT_BEAT_6: MeterChange = { beat: 6, numerator: 7, denominator: 8 };

describe('timeSignature', () => {
  it('takes a valid meter', async () => {
    const editor = await mount();
    editor.timeSignature = [7, 8];
    expect(editor.timeSignature).toEqual([7, 8]);
    expect(editor._musicalTime.meters).toEqual([{ beat: 0, numerator: 7, denominator: 8 }]);
  });

  it.each([
    [[4, 0]],
    [[1.5, 4]],
    [[4, 6]],
    [[33, 4]],
    [[4]],
    [[4, 4, 4]],
    ['4/4'],
    [{ 0: 4, 1: 4 }],
  ])('refuses %j with a warning and keeps the old meter', async (value) => {
    const editor = await mount();
    editor.timeSignature = [3, 4];
    const warn = silence();
    editor.timeSignature = value;
    expect(editor.timeSignature).toEqual([3, 4]);
    expect(editor._musicalTime.meters).toEqual([{ beat: 0, numerator: 3, denominator: 4 }]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(texts(warn)[0]).toMatch(/^\[dawcore\] daw-editor: timeSignature .* ignored: /);
  });

  it('names the refused time signature by its parts, a string as a string (#1156)', async () => {
    const editor = await mount();
    const warn = silence();
    editor.timeSignature = [4, '6'] as never;
    editor.timeSignature = '4/4' as never;
    expect(texts(warn)[0]).toMatch(
      /^\[dawcore\] daw-editor: timeSignature \[4, the string "6"\] ignored: /
    );
    expect(texts(warn)[1]).toMatch(
      /^\[dawcore\] daw-editor: timeSignature the string "4\/4" ignored: /
    );
  });

  it('goes back to 4/4 for null and undefined (removal)', async () => {
    const editor = await mount();
    for (const removal of [null, undefined]) {
      editor.timeSignature = [3, 4];
      editor.timeSignature = removal;
      expect(editor.timeSignature).toEqual([4, 4]);
    }
  });

  it('keeps a copy: changing the given array afterwards changes nothing', async () => {
    const editor = await mount();
    const given: [number, number] = [5, 4];
    editor.timeSignature = given;
    given[1] = 0;
    expect(editor.timeSignature).toEqual([5, 4]);
  });
});

describe('meterEntries', () => {
  it('takes a valid list', async () => {
    const editor = await mount();
    editor.meterEntries = SEVEN_EIGHT_AT_BAR_2;
    expect(editor.meterEntries).toEqual(SEVEN_EIGHT_AT_BAR_2);
    expect(editor._musicalTime.meters).toEqual(SEVEN_EIGHT_AT_BAR_2);
  });

  it.each([
    ['not starting at beat 0', [{ beat: 4, numerator: 4, denominator: 4 }]],
    [
      'not sorted',
      [
        { beat: 0, numerator: 4, denominator: 4 },
        { beat: 8, numerator: 3, denominator: 4 },
        { beat: 4, numerator: 7, denominator: 8 },
      ],
    ],
    [
      'off a bar line',
      [
        { beat: 0, numerator: 4, denominator: 4 },
        { beat: 1.5, numerator: 3, denominator: 4 },
      ],
    ],
    [
      'with a bad meter',
      [
        { beat: 0, numerator: 4, denominator: 4 },
        { beat: 4, numerator: 4, denominator: 0 },
      ],
    ],
    ['not a list', 'x'],
  ])('refuses a list %s, with a warning, and keeps the old one', async (_name, list) => {
    const editor = await mount();
    editor.meterEntries = SEVEN_EIGHT_AT_BAR_2;
    const warn = silence();
    editor.meterEntries = list;
    expect(editor.meterEntries).toEqual(SEVEN_EIGHT_AT_BAR_2);
    expect(editor._musicalTime.meters).toEqual(SEVEN_EIGHT_AT_BAR_2);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(texts(warn)[0]).toMatch(/^\[dawcore\] daw-editor: meterEntries ignored: /);
  });

  it('clears for null, undefined and an empty list: the first time signature is then the only one', async () => {
    const editor = await mount();
    for (const removal of [null, undefined, []]) {
      editor.meterEntries = [{ beat: 0, numerator: 3, denominator: 4 }, SEVEN_EIGHT_AT_BEAT_6];
      editor.meterEntries = removal;
      expect(editor.meterEntries).toBeUndefined();
      expect(editor.timeSignature).toEqual([3, 4]);
    }
  });

  it('a list of one is a timeSignature', async () => {
    const editor = await mount();
    editor.meterEntries = [{ beat: 0, numerator: 3, denominator: 4 }];
    expect(editor.meterEntries).toBeUndefined();
    expect(editor.timeSignature).toEqual([3, 4]);
  });

  it('keeps a copy: changing the given list afterwards changes nothing', async () => {
    const editor = await mount();
    const given = SEVEN_EIGHT_AT_BAR_2.map((entry) => ({ ...entry }));
    editor.meterEntries = given;
    given[1].beat = 1;
    given.push({ beat: 0, numerator: 0, denominator: 0 });
    expect(editor.meterEntries).toEqual(SEVEN_EIGHT_AT_BAR_2);
  });
});

describe('ppqn', () => {
  it('is not an attribute of the editor: a time signature is counted in beats', async () => {
    const editor = await mount();
    const warn = silence();
    editor.setAttribute('ppqn', '4');
    editor.timeSignature = [4, 32];
    await editor.updateComplete;
    expect('ppqn' in editor).toBe(false);
    expect(editor.timeSignature).toEqual([4, 32]);
    expect(warn).not.toHaveBeenCalled();
  });
});
