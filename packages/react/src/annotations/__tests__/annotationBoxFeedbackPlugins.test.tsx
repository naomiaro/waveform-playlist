// @vitest-environment jsdom
//
// @dnd-kit 0.5 moved the per-draggable `feedback` mode into per-entity plugin
// config. A stale top-level `feedback: 'none'` is silently ignored, so this test
// reads the config back from the real registered entities.
import '../../__tests__/jsdom-polyfills'; // must be first
import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { DragDropProvider } from '@dnd-kit/react';
import { DragDropManager, Feedback } from '@dnd-kit/dom';
import { AnnotationBox } from '../components/AnnotationBox';

afterEach(cleanup);

describe('AnnotationBox per-entity Feedback plugin config (@dnd-kit 0.5)', () => {
  it('registers both edge handles with feedback: "none"', () => {
    const manager = new DragDropManager();
    render(
      <DragDropProvider manager={manager}>
        <AnnotationBox
          annotationId="a1"
          annotationIndex={3}
          startPosition={10}
          endPosition={50}
          editable
        />
      </DragDropProvider>
    );
    const start = manager.registry.draggables.get('annotation-boundary-start-3');
    const end = manager.registry.draggables.get('annotation-boundary-end-3');
    expect(start).toBeDefined();
    expect(end).toBeDefined();
    expect(start!.pluginConfig(Feedback)?.feedback).toBe('none');
    expect(end!.pluginConfig(Feedback)?.feedback).toBe('none');
    // By id: a place in the list can be another annotation's by the time of the drag.
    expect(start!.data).toEqual({ annotationId: 'a1', edge: 'start' });
    expect(end!.data).toEqual({ annotationId: 'a1', edge: 'end' });
  });
});

describe('AnnotationBox: the playing box (#1080)', () => {
  const box = (props: { isActive?: boolean; isPlaying?: boolean }) => (
    <DragDropProvider>
      <AnnotationBox
        annotationId="a1"
        annotationIndex={0}
        startPosition={10}
        endPosition={50}
        label="one"
        {...props}
      />
    </DragDropProvider>
  );
  // The class styled-components gives the box, which is the element that
  // carries aria-current when it is playing: the same position in each render.
  const boxClass = (props: { isActive?: boolean; isPlaying?: boolean }) => {
    const marked = render(box({ isPlaying: true }));
    const all = Array.from(marked.container.querySelectorAll('[class]'));
    const index = all.indexOf(marked.container.querySelector('[aria-current]')!);
    marked.unmount();
    const { container, unmount } = render(box(props));
    const className = container.querySelectorAll('[class]')[index].className;
    unmount();
    return className;
  };

  it('has aria-current only while playing', () => {
    const { container, rerender } = render(box({ isPlaying: true }));
    expect(container.querySelectorAll('[aria-current="true"]')).toHaveLength(1);
    rerender(box({ isPlaying: false }));
    expect(container.querySelector('[aria-current]')).toBeNull();
  });

  it('is drawn apart from a resting box, and a box that is also selected shows the selected look', () => {
    const resting = boxClass({});
    const playing = boxClass({ isPlaying: true });
    const selected = boxClass({ isActive: true });
    const both = boxClass({ isActive: true, isPlaying: true });

    expect(playing).not.toBe(resting);
    expect(playing).not.toBe(selected);
    expect(both).toBe(selected);
  });
});

describe('AnnotationBox: a press on an edge handle (#723)', () => {
  it('focuses the box, as in <daw-editor>, and not the handle', () => {
    const { container } = render(
      <DragDropProvider>
        <AnnotationBox
          annotationId="a1"
          annotationIndex={0}
          startPosition={10}
          endPosition={50}
          label="one"
          editable
        />
      </DragDropProvider>
    );
    const handle = container.querySelector<HTMLElement>('[data-edge="end"]')!;
    const notPrevented = fireEvent.mouseDown(handle);
    expect(notPrevented).toBe(false);
    expect(document.activeElement).toBe(container.querySelector('[role="option"]'));
  });
});
