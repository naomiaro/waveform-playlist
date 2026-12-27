/**
 * `<daw-editor>`'s meter and ppqn under core's tempo and meter rules (#1144):
 * a `timeSignature`, a `meterEntries` list or a `ppqn` that breaks them is
 * refused with a warning and the old value is kept; the adapter's ppqn wins
 * over the page's meter, which is dropped where it no longer fits.
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { makeFakeAdapter, mountEditor, settle, stubPeakPipeline } from './helpers/editor-harness';
import type { MeterEntry } from '@waveform-playlist/core';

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
  ppqn: unknown;
  readonly _meterEntries: readonly MeterEntry[];
}

const silence = () => vi.spyOn(console, 'warn').mockImplementation(() => {});
const texts = (warn: ReturnType<typeof silence>): string[] =>
  warn.mock.calls.map((call) => String(call[0]));

async function mount(adapter: ReturnType<typeof makeFakeAdapter>['adapter'] | null = null) {
  const editor = await mountEditor({ adapter, before: stubPeakPipeline });
  mounted.push(editor);
  return editor as unknown as MeterEditor;
}

const SEVEN_EIGHT_AT_BAR_2: MeterEntry[] = [
  { tick: 0, numerator: 4, denominator: 4 },
  { tick: 3840, numerator: 7, denominator: 8 },
];

const SEVEN_EIGHT_AT_5760: MeterEntry = { tick: 5760, numerator: 7, denominator: 8 };

describe('timeSignature', () => {
  it('takes a valid meter', async () => {
    const editor = await mount();
    editor.timeSignature = [7, 8];
    expect(editor.timeSignature).toEqual([7, 8]);
    expect(editor._meterEntries).toEqual([{ tick: 0, numerator: 7, denominator: 8 }]);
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
    expect(editor._meterEntries).toEqual([{ tick: 0, numerator: 3, denominator: 4 }]);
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

  it('refuses a meter the current ppqn cannot use', async () => {
    const editor = await mount();
    editor.ppqn = 4;
    const warn = silence();
    editor.timeSignature = [4, 32]; // a beat of 0.5 ticks
    expect(editor.timeSignature).toEqual([4, 4]);
    expect(texts(warn)[0]).toMatch(/ppqn 4/);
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
    expect(editor._meterEntries).toEqual(SEVEN_EIGHT_AT_BAR_2);
  });

  it.each([
    ['not starting at tick 0', [{ tick: 3840, numerator: 4, denominator: 4 }]],
    [
      'not sorted',
      [
        { tick: 0, numerator: 4, denominator: 4 },
        { tick: 7680, numerator: 3, denominator: 4 },
        { tick: 3840, numerator: 7, denominator: 8 },
      ],
    ],
    [
      'off a bar line',
      [
        { tick: 0, numerator: 4, denominator: 4 },
        { tick: 1000, numerator: 3, denominator: 4 },
      ],
    ],
    [
      'with a bad meter',
      [
        { tick: 0, numerator: 4, denominator: 4 },
        { tick: 3840, numerator: 4, denominator: 0 },
      ],
    ],
    ['not a list', 'x'],
  ])('refuses a list %s, with a warning, and keeps the old one', async (_name, list) => {
    const editor = await mount();
    editor.meterEntries = SEVEN_EIGHT_AT_BAR_2;
    const warn = silence();
    editor.meterEntries = list;
    expect(editor.meterEntries).toEqual(SEVEN_EIGHT_AT_BAR_2);
    expect(editor._meterEntries).toEqual(SEVEN_EIGHT_AT_BAR_2);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(texts(warn)[0]).toMatch(/^\[dawcore\] daw-editor: meterEntries ignored: /);
  });

  it('clears for null, undefined and an empty list: the first time signature is then the only one', async () => {
    const editor = await mount();
    for (const removal of [null, undefined, []]) {
      editor.meterEntries = [{ tick: 0, numerator: 3, denominator: 4 }, SEVEN_EIGHT_AT_5760];
      editor.meterEntries = removal;
      expect(editor.meterEntries).toBeUndefined();
      expect(editor.timeSignature).toEqual([3, 4]);
    }
  });

  it('a list of one is a timeSignature', async () => {
    const editor = await mount();
    editor.meterEntries = [{ tick: 0, numerator: 3, denominator: 4 }];
    expect(editor.meterEntries).toBeUndefined();
    expect(editor.timeSignature).toEqual([3, 4]);
  });

  it('keeps a copy: changing the given list afterwards changes nothing', async () => {
    const editor = await mount();
    const given = SEVEN_EIGHT_AT_BAR_2.map((entry) => ({ ...entry }));
    editor.meterEntries = given;
    given[1].tick = 1000;
    given.push({ tick: 0, numerator: 0, denominator: 0 });
    expect(editor.meterEntries).toEqual(SEVEN_EIGHT_AT_BAR_2);
  });
});

describe('ppqn', () => {
  it('refuses a ppqn the time signature cannot use, keeping the old one', async () => {
    const editor = await mount();
    editor.timeSignature = [4, 32];
    const warn = silence();
    editor.ppqn = 4;
    expect(editor.ppqn).toBe(960);
    expect(texts(warn)[0]).toMatch(/^\[dawcore\] daw-editor: ppqn 4 ignored: /);
  });

  it('refuses a ppqn that puts a meter change off its bar line', async () => {
    const editor = await mount();
    editor.meterEntries = SEVEN_EIGHT_AT_BAR_2;
    const warn = silence();
    editor.ppqn = 1000; // a 4/4 bar is 4000 ticks: 3840 is inside bar 1
    expect(editor.ppqn).toBe(960);
    expect(texts(warn)[0]).toMatch(
      /^\[dawcore\] daw-editor: ppqn 1000 ignored: .*not on a bar line/
    );
    editor.ppqn = 480; // 3840 is the start of bar 3
    expect(editor.ppqn).toBe(480);
    expect(editor.meterEntries).toEqual(SEVEN_EIGHT_AT_BAR_2);
  });

  it('refuses the attribute the same way', async () => {
    const editor = await mount();
    editor.timeSignature = [4, 32];
    const warn = silence();
    editor.setAttribute('ppqn', '4');
    await editor.updateComplete;
    expect(editor.ppqn).toBe(960);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("the adapter's ppqn", () => {
  function adapterWithPpqn(ppqn: number) {
    const adapter = makeFakeAdapter().adapter;
    (adapter as { ppqn: number }).ppqn = ppqn;
    return adapter;
  }

  async function mountWithMeter(
    ppqn: number,
    meter: Partial<Pick<MeterEditor, 'timeSignature' | 'meterEntries'>>
  ) {
    const editor = await mountEditor({
      adapter: adapterWithPpqn(ppqn),
      before: (e) => {
        stubPeakPipeline(e);
        Object.assign(e, meter);
      },
    });
    mounted.push(editor);
    await settle(editor);
    return editor as unknown as MeterEditor;
  }

  const enginePpqn = (editor: MeterEditor) =>
    (editor as unknown as { _engine: { getState(): { ppqn: number } } })._engine.getState().ppqn;

  it('wins over a meterEntries list it cannot use: 4/4 is played, with a warning', async () => {
    const warn = silence();
    const editor = await mountWithMeter(1000, {
      meterEntries: SEVEN_EIGHT_AT_BAR_2,
    });
    expect(editor.ppqn).toBe(1000);
    expect(enginePpqn(editor)).toBe(1000);
    expect(editor.meterEntries).toBeUndefined();
    expect(editor.timeSignature).toEqual([4, 4]);
    expect(texts(warn)).toEqual([expect.stringMatching(/adapter's ppqn 1000 and are left out: /)]);
  });

  it('wins over a time signature it cannot use: the meter becomes 4/4 with a warning', async () => {
    const warn = silence();
    const editor = await mountWithMeter(4, { timeSignature: [4, 32] });
    expect(editor.ppqn).toBe(4);
    expect(enginePpqn(editor)).toBe(4);
    expect(editor.timeSignature).toEqual([4, 4]);
    expect(texts(warn)).toEqual([expect.stringMatching(/adapter's ppqn 4 and are left out: /)]);
  });

  it('keeps the ticks of a list it can use, with a warning that its bars are others', async () => {
    const warn = silence();
    const editor = await mountWithMeter(480, {
      meterEntries: SEVEN_EIGHT_AT_BAR_2,
    });
    expect(editor.ppqn).toBe(480);
    expect(editor.meterEntries).toEqual(SEVEN_EIGHT_AT_BAR_2);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('puts their changes on other bars');
  });

  it('is ignored when it is not a number by core’s rule (the string "480"): the editor keeps its ppqn and the meter', async () => {
    const warn = silence();
    const adapter = makeFakeAdapter().adapter;
    (adapter as { ppqn: unknown }).ppqn = '480';
    const editor = await mountEditor({
      adapter,
      before: (e) => {
        stubPeakPipeline(e);
        Object.assign(e, { meterEntries: SEVEN_EIGHT_AT_BAR_2 });
      },
    });
    mounted.push(editor);
    await settle(editor);
    const meterEditor = editor as unknown as MeterEditor;
    expect(meterEditor.ppqn).toBe(960);
    expect(enginePpqn(meterEditor)).toBe(960);
    expect(meterEditor.meterEntries).toEqual(SEVEN_EIGHT_AT_BAR_2);
    const dawcore = texts(warn).filter((text) => text.startsWith('[dawcore]'));
    expect(dawcore).toEqual([
      '[dawcore] the adapter\'s ppqn the string "480" is not a whole number from 1 to 2^53 - 1; <daw-editor> keeps 960',
    ]);
  });
});

describe('a ppqn set once the engine is built (#1146)', () => {
  async function mountBuilt(ppqn: number) {
    const adapter = makeFakeAdapter().adapter;
    adapter.ppqn = ppqn;
    const editor = await mountEditor({ adapter, before: stubPeakPipeline });
    mounted.push(editor);
    await settle(editor);
    return editor as unknown as MeterEditor;
  }

  const enginePpqn = (editor: MeterEditor) =>
    (editor as unknown as { _engine: { getState(): { ppqn: number } } })._engine.getState().ppqn;

  it('is refused with a warning: the editor keeps the engine’s ppqn', async () => {
    const editor = await mountBuilt(192);
    const warn = silence();
    editor.ppqn = 960;
    expect(editor.ppqn).toBe(192);
    expect(enginePpqn(editor)).toBe(192);
    expect(texts(warn)).toEqual([
      '[dawcore] daw-editor: ppqn 960 ignored: the engine was built with ppqn 192 and keeps it',
    ]);
  });

  it('refuses the attribute the same way, and the attribute keeps the page’s text', async () => {
    const editor = await mountBuilt(192);
    const warn = silence();
    editor.setAttribute('ppqn', '480');
    await editor.updateComplete;
    expect(editor.ppqn).toBe(192);
    expect(enginePpqn(editor)).toBe(192);
    expect(editor.getAttribute('ppqn')).toBe('480');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(texts(warn)[0]).toMatch(/^\[dawcore\] daw-editor: ppqn 480 ignored: /);
  });

  it('refuses a removed attribute, which asks for 960', async () => {
    const editor = await mountBuilt(192);
    editor.setAttribute('ppqn', '192');
    await editor.updateComplete;
    const warn = silence();
    editor.removeAttribute('ppqn');
    await editor.updateComplete;
    expect(editor.ppqn).toBe(192);
    expect(texts(warn)).toEqual([
      '[dawcore] daw-editor: ppqn 960 ignored: the engine was built with ppqn 192 and keeps it',
    ]);
  });

  it('takes a set of the ppqn it already has, without a warning', async () => {
    const editor = await mountBuilt(192);
    const warn = silence();
    editor.ppqn = 192;
    editor.ppqn = '192';
    expect(editor.ppqn).toBe(192);
    expect(warn).not.toHaveBeenCalled();
  });

  it('reports an invalid value as invalid, once', async () => {
    const editor = await mountBuilt(192);
    const warn = silence();
    editor.ppqn = 1.5;
    expect(editor.ppqn).toBe(192);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(texts(warn)[0]).not.toMatch(/engine was built/);
  });

  it('is taken again once the editor has left the page and its engine is gone', async () => {
    const editor = await mountBuilt(192);
    editor.remove();
    const warn = silence();
    editor.ppqn = 480;
    expect(editor.ppqn).toBe(480);
    expect(warn).not.toHaveBeenCalled();
  });

  it('follows a new adapter given while the editor is out of the page', async () => {
    const editor = await mountBuilt(192);
    editor.remove();
    const fresh = makeFakeAdapter().adapter;
    fresh.ppqn = 960;
    (editor as unknown as { adapter: unknown }).adapter = fresh;
    document.body.appendChild(editor);
    await settle(editor as unknown as Parameters<typeof settle>[0]);
    expect(editor.ppqn).toBe(960);
    expect(enginePpqn(editor)).toBe(960);
  });
});

describe("a ppqn the page set and the adapter's replaces", () => {
  const REPLACED = /replaced by the adapter's ppqn/;
  const replaced = (warn: ReturnType<typeof silence>) =>
    texts(warn).filter((text) => REPLACED.test(text));

  async function build(
    adapter: ReturnType<typeof makeFakeAdapter>['adapter'],
    page: (editor: MeterEditor) => void
  ) {
    const editor = await mountEditor({
      adapter,
      before: (e) => {
        stubPeakPipeline(e);
        page(e as unknown as MeterEditor);
      },
    });
    mounted.push(editor);
    await settle(editor);
    return editor as unknown as MeterEditor;
  }

  function adapterWithPpqn(ppqn: number) {
    const adapter = makeFakeAdapter().adapter;
    adapter.ppqn = ppqn;
    return adapter;
  }

  const enginePpqn = (editor: MeterEditor) =>
    (editor as unknown as { _engine: { getState(): { ppqn: number } } })._engine.getState().ppqn;

  it('is named once at the build, by the attribute, also when the page asked for 960', async () => {
    const warn = silence();
    const editor = await build(adapterWithPpqn(192), (e) => e.setAttribute('ppqn', '960'));
    expect(editor.ppqn).toBe(192);
    expect(enginePpqn(editor)).toBe(192);
    expect(replaced(warn)).toEqual([
      "[dawcore] daw-editor: ppqn 960 replaced by the adapter's ppqn 192, which the engine is built with",
    ]);
  });

  it('is named once at the build, by the property', async () => {
    const warn = silence();
    const editor = await build(adapterWithPpqn(192), (e) => {
      e.ppqn = 480;
    });
    expect(editor.ppqn).toBe(192);
    expect(replaced(warn)).toEqual([
      "[dawcore] daw-editor: ppqn 480 replaced by the adapter's ppqn 192, which the engine is built with",
    ]);
  });

  it('is not named when the page set no ppqn', async () => {
    const warn = silence();
    const editor = await build(adapterWithPpqn(192), () => {});
    expect(editor.ppqn).toBe(192);
    expect(warn).not.toHaveBeenCalled();
  });

  it('is not named when the page removed its attribute (it asks for the default)', async () => {
    const warn = silence();
    const editor = await build(adapterWithPpqn(192), (e) => {
      e.setAttribute('ppqn', '480');
      e.removeAttribute('ppqn');
    });
    expect(editor.ppqn).toBe(192);
    expect(warn).not.toHaveBeenCalled();
  });

  it('is not named when the adapter has the page’s ppqn', async () => {
    const warn = silence();
    const editor = await build(adapterWithPpqn(192), (e) => e.setAttribute('ppqn', '192'));
    expect(editor.ppqn).toBe(192);
    expect(warn).not.toHaveBeenCalled();
  });

  it('is not named when the adapter’s setPpqn takes the page’s ppqn', async () => {
    const warn = silence();
    const adapter = adapterWithPpqn(960);
    adapter.setPpqn = vi.fn((ppqn: number) => {
      adapter.ppqn = ppqn;
    });
    const editor = await build(adapter, (e) => {
      e.ppqn = 480;
    });
    expect(adapter.setPpqn).toHaveBeenCalledWith(480);
    expect(editor.ppqn).toBe(480);
    expect(enginePpqn(editor)).toBe(480);
    expect(warn).not.toHaveBeenCalled();
  });

  /** Out of the document (which disposes the engine), a new adapter, back in. */
  async function rebuild(editor: MeterEditor, adapter: ReturnType<typeof adapterWithPpqn>) {
    editor.remove();
    (editor as unknown as { adapter: unknown }).adapter = adapter;
    document.body.appendChild(editor);
    await settle(editor as unknown as Parameters<typeof settle>[0]);
  }

  const REPLACED_480_BY_192 =
    "[dawcore] daw-editor: ppqn 480 replaced by the adapter's ppqn 192, which the engine is built with";

  it('is named at one build only: a later build on another adapter does not name it again', async () => {
    const warn = silence();
    const editor = await build(adapterWithPpqn(192), (e) => {
      e.ppqn = 480;
    });
    expect(replaced(warn)).toHaveLength(1);
    await rebuild(editor, adapterWithPpqn(960));
    expect(editor.ppqn).toBe(960);
    expect(replaced(warn)).toHaveLength(1);
  });

  it('is named at a later build when the first adapter had the page’s ppqn', async () => {
    const warn = silence();
    const editor = await build(adapterWithPpqn(480), (e) => {
      e.ppqn = 480;
    });
    expect(editor.ppqn).toBe(480);
    expect(replaced(warn)).toEqual([]);
    await rebuild(editor, adapterWithPpqn(192));
    expect(editor.ppqn).toBe(192);
    expect(replaced(warn)).toEqual([REPLACED_480_BY_192]);
  });

  it('is named at a later build when the first adapter’s setPpqn took the page’s ppqn', async () => {
    const warn = silence();
    const first = adapterWithPpqn(960);
    first.setPpqn = vi.fn((ppqn: number) => {
      first.ppqn = ppqn;
    });
    const editor = await build(first, (e) => {
      e.ppqn = 480;
    });
    expect(enginePpqn(editor)).toBe(480);
    expect(replaced(warn)).toEqual([]);
    await rebuild(editor, adapterWithPpqn(192));
    expect(editor.ppqn).toBe(192);
    expect(replaced(warn)).toEqual([REPLACED_480_BY_192]);
  });

  it('is named at a later build when the first adapter’s ppqn was invalid (the editor kept the page’s)', async () => {
    const warn = silence();
    const editor = await build(adapterWithPpqn(0), (e) => {
      e.ppqn = 480;
    });
    expect(editor.ppqn).toBe(480);
    expect(enginePpqn(editor)).toBe(480);
    expect(replaced(warn)).toEqual([]);
    await rebuild(editor, adapterWithPpqn(192));
    expect(editor.ppqn).toBe(192);
    expect(replaced(warn)).toEqual([REPLACED_480_BY_192]);
  });

  it('is not named after a refused set: a set refused while an engine exists marks nothing', async () => {
    const warn = silence();
    const editor = await build(adapterWithPpqn(192), () => {});
    editor.ppqn = 960; // refused: the engine keeps 192
    expect(editor.ppqn).toBe(192);
    await rebuild(editor, adapterWithPpqn(480));
    expect(editor.ppqn).toBe(480);
    expect(replaced(warn)).toEqual([]);
  });

  it('keeps the page’s mark through an attribute removal the engine refuses', async () => {
    const warn = silence();
    const editor = await build(adapterWithPpqn(192), (e) => e.setAttribute('ppqn', '192'));
    expect(replaced(warn)).toEqual([]);
    editor.removeAttribute('ppqn'); // asks for 960: refused, the engine keeps 192
    await editor.updateComplete;
    expect(editor.ppqn).toBe(192);
    await rebuild(editor, adapterWithPpqn(480));
    expect(editor.ppqn).toBe(480);
    expect(replaced(warn)).toEqual([
      "[dawcore] daw-editor: ppqn 192 replaced by the adapter's ppqn 480, which the engine is built with",
    ]);
  });

  it('keeps the page’s mark through an attribute removal the meter refuses (no engine)', async () => {
    const warn = silence();
    const editor = await build(adapterWithPpqn(192), (e) => {
      e.setAttribute('ppqn', '4');
      // 4/16 at ppqn 4: a bar is 4 ticks, so tick 4 is on a bar line; at 960 it is not.
      e.meterEntries = [
        { tick: 0, numerator: 4, denominator: 16 },
        { tick: 4, numerator: 4, denominator: 16 },
      ];
      e.removeAttribute('ppqn'); // asks for 960: refused by the meter
      expect(e.ppqn).toBe(4);
    });
    expect(editor.ppqn).toBe(192);
    expect(replaced(warn)).toEqual([
      "[dawcore] daw-editor: ppqn 4 replaced by the adapter's ppqn 192, which the engine is built with",
    ]);
  });
});
