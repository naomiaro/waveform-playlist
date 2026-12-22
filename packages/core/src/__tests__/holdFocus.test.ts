/**
 * `holdFocus()` (#1116, #1256). Core's tests run in node, with no DOM: plain
 * objects stand in for the elements. Its use through a real DOM is tested in
 * dawcore (`focus-across-reorder.test.ts`), ui-components
 * (`useFocusKeptThroughDrag.test.tsx`) and in e2e.
 */
import { describe, expect, it, vi } from 'vitest';
import { holdFocus } from '../index';

interface FakeElement {
  name: string;
  parentElement: FakeElement | null;
  shadowRoot: { host: FakeElement; activeElement: FakeElement | null } | null;
  isConnected: boolean;
  getRootNode(): object;
  focus: ReturnType<typeof vi.fn>;
}

function element(name: string, parentElement: FakeElement | null, root: object = {}): FakeElement {
  return {
    name,
    parentElement,
    shadowRoot: null,
    isConnected: true,
    getRootNode: () => root,
    focus: vi.fn(),
  };
}

const named = (name: string) => (el: Element) => (el as unknown as FakeElement).name === name;

function page() {
  const body = element('body', null);
  const doc = { body, documentElement: element('html', null), activeElement: body };
  return { body, doc, asDocument: doc as unknown as Document };
}

describe('holdFocus', () => {
  it('gives the focus back to an element inside the moved one, with no scrolling', () => {
    const { body, doc, asDocument } = page();
    const clip = element('clip', body);
    const header = element('header', clip);
    doc.activeElement = header;
    const giveBack = holdFocus(asDocument, named('clip'))!;
    doc.activeElement = body;
    giveBack();
    expect(header.focus.mock.calls).toEqual([[{ preventScroll: true }]]);
  });

  it('holds nothing when the focus is outside the moved element', () => {
    const { body, doc, asDocument } = page();
    doc.activeElement = element('play', body);
    expect(holdFocus(asDocument, named('clip'))).toBeNull();
  });

  it('leaves a focus that is somewhere else by then, and an element that is gone', () => {
    const { body, doc, asDocument } = page();
    const clip = element('clip', body);
    doc.activeElement = clip;
    const giveBack = holdFocus(asDocument, named('clip'))!;
    doc.activeElement = element('play', body);
    giveBack();
    doc.activeElement = body;
    clip.isConnected = false;
    giveBack();
    expect(clip.focus).not.toHaveBeenCalled();
  });

  it('reads through shadow roots, down to the focus and up to the moved element', () => {
    const { body, doc, asDocument } = page();
    const slot = element('slot', body);
    const host = element('host', slot);
    const root = { host, activeElement: null as FakeElement | null };
    host.shadowRoot = root;
    const button = element('button', null, root);
    root.activeElement = button;
    doc.activeElement = host;
    const giveBack = holdFocus(asDocument, named('slot'))!;
    doc.activeElement = body;
    giveBack();
    expect(button.focus).toHaveBeenCalledOnce();
  });
});
