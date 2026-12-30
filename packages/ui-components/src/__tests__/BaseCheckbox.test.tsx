// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { AutomaticScrollCheckbox } from '../components/AutomaticScrollCheckbox';
import { BaseCheckbox } from '../styled/BaseCheckbox';

const prevent = (event: Event) => event.preventDefault();
afterEach(() => {
  cleanup();
  document.body.removeEventListener('click', prevent);
});

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
const input = () => document.querySelector('input')!;

// @dnd-kit prevents every click under <body> while something is dragged.
describe('a checkbox whose click is prevented above it', () => {
  it('shows the state of the app, and the next click changes it again', async () => {
    const heard = vi.fn();
    document.addEventListener('click', heard);
    const changes: boolean[] = [];
    const App = () => {
      const [checked, setChecked] = useState(true);
      const change = (next: boolean) => {
        changes.push(next);
        setChecked(next);
      };
      return <AutomaticScrollCheckbox checked={checked} onChange={change} />;
    };
    render(<App />);
    document.body.addEventListener('click', prevent);
    act(() => input().click());
    await settle();
    expect(changes).toEqual([false]);
    expect(input().checked).toBe(false);
    document.body.removeEventListener('click', prevent);
    act(() => input().click());
    await settle();
    expect(changes).toEqual([false, true]);
    expect(input().checked).toBe(true);
    // The app's own listeners hear the clicks.
    expect(heard).toHaveBeenCalledTimes(2);
    document.removeEventListener('click', heard);
  });

  it('keeps the tick of an app that refuses the change', async () => {
    render(<AutomaticScrollCheckbox checked={true} onChange={() => {}} />);
    act(() => input().click());
    await settle();
    expect(input().checked).toBe(true);
  });

  it('leaves an uncontrolled one to the browser, and calls the onClick it was given', async () => {
    const onClick = vi.fn();
    render(<BaseCheckbox type="checkbox" defaultChecked={false} onClick={onClick} />);
    act(() => input().click());
    await settle();
    expect(input().checked).toBe(true);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('gives its ref the input', () => {
    const ref = React.createRef<HTMLInputElement>();
    render(<BaseCheckbox type="checkbox" ref={ref} />);
    expect(ref.current).toBe(input());
  });
});
