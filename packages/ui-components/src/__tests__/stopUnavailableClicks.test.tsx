import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { stopUnavailableClicks } from '../utils/stopUnavailableClicks';

afterEach(cleanup);

function mount(off: boolean, onClick: () => void) {
  const view = render(
    <div data-testid="wrap">
      <button aria-disabled={off || undefined} ref={stopUnavailableClicks} onClick={onClick}>
        Stop
      </button>
    </div>
  );
  const wrap = view.getByTestId('wrap');
  const button = view.getByRole('button');
  const wrapClicks = vi.fn();
  wrap.addEventListener('click', wrapClicks);
  return { view, button, wrapClicks };
}

describe('stopUnavailableClicks (#726)', () => {
  it('stops a click while the button is aria-disabled: no onClick, no native parent listener', () => {
    const onClick = vi.fn();
    const { button, wrapClicks } = mount(true, onClick);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(wrapClicks).not.toHaveBeenCalled();
  });

  it('lets a click through while the button is available', () => {
    const onClick = vi.fn();
    const { button, wrapClicks } = mount(false, onClick);
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(wrapClicks).toHaveBeenCalledTimes(1);
  });

  it('reads the attribute at click time: a button that becomes available takes clicks', () => {
    const onClick = vi.fn();
    const { view, button } = mount(true, onClick);
    view.rerender(
      <div data-testid="wrap">
        <button ref={stopUnavailableClicks} onClick={onClick}>
          Stop
        </button>
      </div>
    );
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('a pointer press that began while it was unavailable clicks nothing (core)', () => {
    const onClick = vi.fn();
    const { button } = mount(true, onClick);
    fireEvent.pointerDown(button);
    button.removeAttribute('aria-disabled');
    fireEvent.pointerUp(button);
    fireEvent.click(button, { detail: 1 });
    expect(onClick).not.toHaveBeenCalled();
    fireEvent.click(button, { detail: 1 });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('removes its listener on unmount', () => {
    const button = document.createElement('button');
    const remove = vi.spyOn(button, 'removeEventListener');
    const cleanupRef = stopUnavailableClicks(button);
    cleanupRef?.();
    expect(remove).toHaveBeenCalledWith('click', expect.any(Function), true);
    expect(stopUnavailableClicks(null)).toBeUndefined();
  });
});
