// @vitest-environment jsdom
//
// #1111: the edge handles' pointer targets are core's width (WCAG 2.5.8). They
// lie over the box, so a press and a release on one is a click on the box; a
// drag is none.
import '../../__tests__/jsdom-polyfills'; // must be first
import React from 'react';
import { act, render, cleanup, fireEvent } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DragDropProvider } from '@dnd-kit/react';
import { DragDropManager } from '@dnd-kit/dom';
import { ANNOTATION_HANDLE_STRIP_WIDTH, annotationHandleWidth } from '@waveform-playlist/core';
import { AnnotationBox } from '../components/AnnotationBox';

// jsdom has no layout: dnd-kit asks for the element under a dragging pointer.
beforeEach(() => {
  document.elementFromPoint = () => null;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function mount() {
  const manager = new DragDropManager();
  const onClick = vi.fn();
  const around = vi.fn();
  const { container } = render(
    <DragDropProvider manager={manager}>
      <div onClick={around}>
        <AnnotationBox
          annotationId="a1"
          annotationIndex={0}
          startPosition={10}
          endPosition={150}
          onClick={onClick}
          editable
        />
      </div>
    </DragDropProvider>
  );
  const handle = (edge: 'start' | 'end') =>
    container.querySelector(`[data-edge="${edge}"]`) as HTMLElement;
  const box = container.querySelector('[role="option"]') as HTMLElement;
  // A click whose press and release are on two of them goes to what holds them.
  const holder = box.parentElement as HTMLElement;
  return { manager, onClick, around, handle, box, holder };
}

const settle = () => new Promise((r) => setTimeout(r, 20));

/** Press the end handle and drag it, up to the release or the Escape. */
async function dragEnd({ manager, handle }: ReturnType<typeof mount>) {
  fireEvent.pointerDown(handle('end'));
  await act(async () => {
    manager.actions.start({
      source: 'annotation-boundary-end-0',
      coordinates: { x: 150, y: 5 },
    });
    await settle();
  });
}

/** The CSS rule of `element`'s own class whose selector ends in `suffix`. */
function ruleOf(element: HTMLElement, suffix: string): string {
  const css = [...document.querySelectorAll('style')].map((s) => s.textContent).join('');
  for (const name of element.classList) {
    const at = css.indexOf(`.${name}${suffix}{`);
    if (at >= 0) return css.slice(at + name.length + suffix.length + 2).split('}')[0];
  }
  return '';
}

describe('AnnotationBox edge handles (#1111)', () => {
  it("are core's width", () => {
    const { handle } = mount();
    const css = [...document.querySelectorAll('style')].map((s) => s.textContent).join('');
    const compact = (text: string) => text.replace(/\s+/g, '');
    for (const edge of ['start', 'end'] as const) {
      const className = [...handle(edge).classList].find((name) => css.includes(`.${name}{`))!;
      const rule = css.slice(css.indexOf(`.${className}{`)).split('}')[0];
      expect(compact(rule)).toContain(`width:${compact(annotationHandleWidth())};`);
    }
  });

  it.each(['start', 'end'] as const)('a click on the %s handle is one on the box, once', (edge) => {
    const { onClick, around, handle } = mount();
    fireEvent.pointerDown(handle(edge));
    fireEvent.click(handle(edge));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(around).not.toHaveBeenCalled();
  });

  it('a Ctrl+click on a Mac, which opens the context menu, is none', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    const { onClick, handle } = mount();
    fireEvent.click(handle('end'), { ctrlKey: true });
    expect(onClick).not.toHaveBeenCalled();
  });

  it.each([
    ['handle to body', 'handle'],
    ['body to handle', 'box'],
  ] as const)('a press and a release from %s is a click on the box, once', (_name, from) => {
    const { onClick, handle, box, holder } = mount();
    fireEvent.pointerDown(from === 'box' ? box : handle('end'));
    fireEvent.click(holder);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('a click on the body is one, and is heard around the box', () => {
    const { onClick, around, box } = mount();
    fireEvent.pointerDown(box);
    fireEvent.click(box);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(around).toHaveBeenCalledTimes(1);
  });

  // The release may be on the handle, on the body (a drag inwards) or, with
  // the box following the pointer, anywhere between.
  it.each([
    ['released', false],
    ['cancelled (Escape)', true],
  ])('a click that ends a drag, %s, is none; the next press starts anew', async (_name, cancel) => {
    const mounted = mount();
    const { manager, onClick, handle, box, holder } = mounted;
    for (const target of [handle('end'), box, holder]) {
      onClick.mockClear();
      await dragEnd(mounted);
      await act(async () => {
        manager.actions.stop({ canceled: cancel });
        await settle();
      });
      fireEvent.click(target);
      expect(onClick).not.toHaveBeenCalled();
      fireEvent.pointerDown(target);
      fireEvent.click(target);
      expect(onClick).toHaveBeenCalledTimes(1);
    }
  });

  it('a second finger on the body during a drag does not make its release a click', async () => {
    const mounted = mount();
    await dragEnd(mounted);
    fireEvent.pointerDown(mounted.box);
    await act(async () => {
      mounted.manager.actions.stop();
      await settle();
    });
    fireEvent.click(mounted.holder);
    expect(mounted.onClick).not.toHaveBeenCalled();
  });

  // What assistive technology and `click()` send, with no press before it.
  it('a click without a pointer after a drag is one', async () => {
    const mounted = mount();
    await dragEnd(mounted);
    await act(async () => {
      mounted.manager.actions.stop();
      await settle();
    });
    const click = new MouseEvent('click', { bubbles: true });
    Object.defineProperty(click, 'pointerType', { value: '' });
    fireEvent(mounted.box, click);
    expect(mounted.onClick).toHaveBeenCalledTimes(1);
  });

  // The target is up to 24 px wide; what a pointer over it lights up is the
  // strip at the box's edge, not the whole target.
  it('draws only its strip, at rest and under the pointer', () => {
    const { handle } = mount();
    for (const edge of ['start', 'end'] as const) {
      expect(ruleOf(handle(edge), '::before').replace(/\s+/g, '')).toContain(
        `width:min(${ANNOTATION_HANDLE_STRIP_WIDTH}px,100%);`
      );
      expect(ruleOf(handle(edge), ':hover::before')).toContain('background');
      expect(ruleOf(handle(edge), ':hover')).toBe('');
    }
  });
});
