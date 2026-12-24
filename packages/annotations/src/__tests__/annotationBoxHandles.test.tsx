// @vitest-environment jsdom
//
// #1111: the edge handles' pointer targets are core's width (WCAG 2.5.8). They
// lie over the box, so a press and a release on one is a click on the box; a
// drag is none.
import './jsdom-polyfills'; // must be first
import React from 'react';
import { act, render, cleanup, fireEvent } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DragDropProvider } from '@dnd-kit/react';
import { DragDropManager } from '@dnd-kit/dom';
import { annotationHandleWidth } from '@waveform-playlist/core';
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
  return { manager, onClick, around, handle };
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

  it('a click that ends a drag of the handle is none; the next press starts anew', async () => {
    const { manager, onClick, handle } = mount();
    fireEvent.pointerDown(handle('end'));
    await act(async () => {
      manager.actions.start({
        source: 'annotation-boundary-end-0',
        coordinates: { x: 150, y: 5 },
      });
      await new Promise((r) => setTimeout(r, 20));
    });
    await act(async () => {
      manager.actions.stop();
      await new Promise((r) => setTimeout(r, 20));
    });
    fireEvent.click(handle('end'));
    expect(onClick).not.toHaveBeenCalled();
    fireEvent.pointerDown(handle('end'));
    fireEvent.click(handle('end'));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
