// @vitest-environment jsdom
//
// The focus of a dragged element after dnd-kit has moved it in the DOM
// (#1256). The test makes dnd-kit's move itself (`placeholder.replaceWith`);
// the real drag is e2e/focus-after-drag.spec.ts.
import React, { Activity, StrictMode, useRef } from 'react';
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

function Item({ name, dragging }: { name: string; dragging: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusKeptThroughDrag(ref, dragging);
  return (
    <div ref={ref}>
      <button>{name}</button>
    </div>
  );
}

function TwoButtons({ dragging }: { dragging: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusKeptThroughDrag(ref, dragging);
  return (
    <div ref={ref}>
      <button>First</button>
      <button>Second</button>
    </div>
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

  it('holds what has the focus at the start of each drag', () => {
    const view = render(<TwoButtons dragging={false} />);
    for (const name of ['First', 'Second']) {
      const pressed = view.getByRole('button', { name });
      pressed.focus();
      view.rerender(<TwoButtons dragging />);
      pressed.blur();
      view.rerender(<TwoButtons dragging={false} />);
      expect(document.activeElement).toBe(pressed);
    }
  });

  // The drag ends with the view: the focus stays where it is when it is shown again.
  it.each([
    ['', React.Fragment],
    [' in StrictMode', StrictMode],
  ])('takes no focus when React has hidden it during the drag%s', async (_mode, Mode) => {
    const page = (mode: 'visible' | 'hidden', dragging: boolean) => (
      <Mode>
        <Activity mode={mode}>
          <Dragged dragging={dragging} />
        </Activity>
      </Mode>
    );
    const view = render(page('visible', false));
    const header = view.getByRole('button', { name: 'Header' });
    header.focus();
    view.rerender(page('visible', true));
    header.blur();
    view.rerender(page('hidden', true));
    // jsdom focuses what is not displayed, which a browser does not.
    header.blur();
    await Promise.resolve();
    view.rerender(page('hidden', false));
    view.rerender(page('visible', false));
    expect(document.activeElement).toBe(document.body);
  });

  // React's StrictMode runs the effects of a keyed element it has moved again,
  // in the commit that moves it. dnd-kit still draws the element then: out of
  // its popover, so not at all, where `focus()` does nothing (#615).
  it('gives it back in StrictMode when React has moved the element', async () => {
    const list = (names: string[], dragging: boolean) => (
      <StrictMode>
        {names.map((name) => (
          <Item key={name} name={name} dragging={dragging && name === 'Bass'} />
        ))}
      </StrictMode>
    );
    const view = render(list(['Bass', 'Drums'], false));
    const grip = view.getByRole('button', { name: 'Bass' });
    const focus = grip.focus.bind(grip);
    grip.focus = (options) => {
      if (getComputedStyle(grip.parentElement!).display !== 'none') focus(options);
    };
    grip.focus();
    view.rerender(list(['Bass', 'Drums'], true));
    grip.parentElement!.style.display = 'none';
    view.rerender(list(['Drums', 'Bass'], true));
    // dnd-kit ends the drag some promises later.
    await Promise.resolve();
    expect(document.activeElement).toBe(document.body);
    grip.parentElement!.style.display = '';
    view.rerender(list(['Drums', 'Bass'], false));
    expect(document.activeElement).toBe(grip);
  });
});
