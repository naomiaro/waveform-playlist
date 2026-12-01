import { describe, it, expect, afterEach } from 'vitest';
import { mayStillBeParsing } from '../annotations/parsing';

function setReadyState(value: string) {
  Object.defineProperty(document, 'readyState', { value, configurable: true });
}

describe('mayStillBeParsing', () => {
  afterEach(() => {
    delete (document as unknown as Record<string, unknown>).readyState;
    document.body.innerHTML = '';
  });

  function build() {
    const wrapper = document.createElement('div');
    const parent = document.createElement('section');
    const child = document.createElement('span');
    parent.append(child);
    wrapper.append(parent);
    document.body.append(wrapper);
    return { wrapper, parent, child };
  }

  it('true for the last child of an open parent', () => {
    setReadyState('loading');
    const { parent, child } = build();
    expect(mayStillBeParsing(parent, child)).toBe(true);
  });

  it('false when a whitespace node follows the child', () => {
    setReadyState('loading');
    const { parent, child } = build();
    parent.append(document.createTextNode('\n'));
    expect(mayStillBeParsing(parent, child)).toBe(false);
  });

  it('false when the parent has a next sibling', () => {
    setReadyState('loading');
    const { parent, child, wrapper } = build();
    wrapper.append(document.createElement('p'));
    expect(mayStillBeParsing(parent, child)).toBe(false);
  });

  it('false when an ancestor has a next sibling', () => {
    setReadyState('loading');
    const { parent, child, wrapper } = build();
    document.body.append(document.createElement('footer'));
    expect(wrapper.nextSibling).not.toBeNull();
    expect(mayStillBeParsing(parent, child)).toBe(false);
  });

  it('false once the document is not loading', () => {
    setReadyState('complete');
    const { parent, child } = build();
    expect(mayStillBeParsing(parent, child)).toBe(false);
  });

  it('false when only a text node follows the parent or an ancestor', () => {
    setReadyState('loading');
    const { parent, child, wrapper } = build();
    wrapper.after(document.createTextNode('\n'));
    expect(wrapper.nextElementSibling).toBeNull();
    expect(mayStillBeParsing(parent, child)).toBe(false);
    wrapper.after(document.createTextNode(' '));
    parent.after(document.createTextNode('\n'));
    expect(parent.nextElementSibling).toBeNull();
    expect(mayStillBeParsing(parent, child)).toBe(false);
  });
});
