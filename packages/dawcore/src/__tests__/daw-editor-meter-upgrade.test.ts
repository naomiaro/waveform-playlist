/**
 * Values a page sets on a `<daw-editor>` before the element is defined are set
 * again by Lit, in the order the properties are declared: `timeSignature`
 * before `meterEntries`. Its own file: the element must not be defined before
 * the test creates it.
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
  timeSignature: unknown;
  meterEntries: unknown;
}

describe('values set before the element is defined', () => {
  it('a list of time signatures wins over the one time signature set with it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const list = [
      { beat: 0, numerator: 4, denominator: 4 },
      { beat: 4, numerator: 3, denominator: 4 },
    ];
    const editor = document.createElement('daw-editor') as UpgradedEditor;
    editor.meterEntries = list;
    editor.timeSignature = [7, 8];
    document.body.appendChild(editor);
    expect(customElements.get('daw-editor')).toBeUndefined();

    await import('../elements/daw-editor');
    await editor.updateComplete;

    expect(editor.timeSignature).toEqual([4, 4]);
    expect(editor.meterEntries).toEqual(list);
    const dawcoreWarnings = warn.mock.calls.filter((call) =>
      String(call[0]).startsWith('[dawcore]')
    );
    expect(dawcoreWarnings).toEqual([]);
    editor.remove();
    warn.mockRestore();
  });
});
