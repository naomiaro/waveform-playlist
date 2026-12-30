// @vitest-environment jsdom
//
// The focus of a dragged element after dnd-kit has moved it in the DOM
// (#1256). The test makes dnd-kit's move itself (`placeholder.replaceWith`);
// the real drag is e2e/focus-after-drag.spec.ts.
import React, { useRef } from 'react';
import { render, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useFocusKeptThroughDrag } from '../hooks/useFocusKeptThroughDrag';

afterEach(cleanup);

function Dragged({ dragging }: { dragging: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusKeptThroughDrag(ref, dragging);
  return (
    <>
      <button>Play</button>
      <div ref={ref} data-testid="clip">
        <button>Header</button>
      </div>
    </>
  );
}

/** Drags with the focus on `pressed`, runs `meanwhile`, and drops. */
function drag(pressed: string, meanwhile?: (button: (name: string) => HTMLElement) => void) {
  const view = render(<Dragged dragging={false} />);
  const button = (name: string) => view.getByRole('button', { name });
  button(pressed).focus();
  view.rerender(<Dragged dragging />);
  const clip = view.getByTestId('clip');
  const placeholder = document.createElement('div');
  clip.after(placeholder);
  placeholder.replaceWith(clip);
  meanwhile?.(button);
  const dropped = document.activeElement;
  view.rerender(<Dragged dragging={false} />);
  return { button, dropped };
}

describe('useFocusKeptThroughDrag', () => {
  it('gives the focus back to what had it in the dragged element', () => {
    const { button, dropped } = drag('Header');
    expect(dropped).toBe(document.body);
    expect(document.activeElement).toBe(button('Header'));
  });

  it('leaves a focus the page has moved during the drag', () => {
    const { button } = drag('Header', (named) => named('Play').focus());
    expect(document.activeElement).toBe(button('Play'));
  });

  it('leaves a focus outside the dragged element where it is', () => {
    const { button } = drag('Play');
    expect(document.activeElement).toBe(button('Play'));
  });
});
