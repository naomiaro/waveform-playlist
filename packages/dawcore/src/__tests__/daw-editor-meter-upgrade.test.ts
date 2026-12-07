/**
 * Values a page sets on a `<daw-editor>` before the element is defined are set
 * again by Lit, in the order the properties are declared. `ppqn` is declared
 * before `timeSignature` and `meterEntries`, so a meter written for the page's
 * ppqn is checked at that ppqn, not at the default 960 (#1144). Its own file:
 * the element must not be defined before the test creates it.
 */
import { describe, it, expect, vi, afterAll } from 'vitest';

const proto = HTMLElement.prototype as unknown as { attachInternals?: () => unknown };
const originalAttachInternals = proto.attachInternals;
proto.attachInternals = () => ({ states: new Set<string>() });

afterAll(() => {
  proto.attachInternals = originalAttachInternals;
});

interface UpgradedEditor extends HTMLElement {
  updateComplete: Promise<boolean>;
  ppqn: unknown;
  timeSignature: unknown;
  meterEntries: unknown;
}

describe('values set before the element is defined', () => {
  it('checks a meter list at the ppqn set with it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const list = [
      { tick: 0, numerator: 4, denominator: 4 },
      { tick: 768, numerator: 3, denominator: 4 }, // bar 2 at 192, mid-bar at 960
    ];
    const editor = document.createElement('daw-editor') as UpgradedEditor;
    editor.meterEntries = list;
    editor.ppqn = 192;
    document.body.appendChild(editor);
    expect(customElements.get('daw-editor')).toBeUndefined();

    await import('../elements/daw-editor');
    await editor.updateComplete;

    expect(editor.ppqn).toBe(192);
    expect(editor.meterEntries).toEqual(list);
    const dawcoreWarnings = warn.mock.calls.filter((call) =>
      String(call[0]).startsWith('[dawcore]')
    );
    expect(dawcoreWarnings).toEqual([]);
    editor.remove();
    warn.mockRestore();
  });
});
