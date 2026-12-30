// #1111: an edge handle of an annotation box is core's width (WCAG 2.5.8) and
// as high as the box, its border included. The lane's rule for the box may not
// clip it.
import { describe, it, expect, beforeAll } from 'vitest';
import { annotationHandleWidth } from '@waveform-playlist/core';

let cssText = '';
beforeAll(async () => {
  await import('../elements/daw-editor');
  const ctor = customElements.get('daw-editor') as unknown as {
    elementStyles: { cssText: string }[];
  };
  cssText = ctor.elementStyles.map((s) => s.cssText).join('\n');
});

const rule = (selector: string) => {
  const at = cssText.indexOf(`${selector} {`);
  expect(at).toBeGreaterThanOrEqual(0);
  return cssText.slice(at, cssText.indexOf('}', at));
};

describe("the edge handles' size (#1111)", () => {
  it("is core's width, over the box's 1px border", () => {
    const handle = rule('.annotation-boundary');
    expect(handle).toContain(`width: ${annotationHandleWidth('(100% + 2px)')};`);
    expect(handle).toContain('top: -1px;');
    expect(handle).toContain('bottom: -1px;');
    expect(rule(".annotation-boundary[data-edge='start']")).toContain('left: -1px;');
    expect(rule(".annotation-boundary[data-edge='end']")).toContain('right: -1px;');
    expect(rule('.annotation-box')).toContain('box-sizing: border-box;');
    expect(rule('.annotation-box')).not.toContain('overflow');
  });
});
