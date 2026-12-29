// @vitest-environment jsdom
//
// #824: the waveform scrolls to an annotation when a navigation key (Arrow
// keys, Home, End) selects it, and at no other time. Until #824 an effect
// scrolled on every change of the active annotation (the playhead crossing a
// boundary with continuous play on, a click on a box), on every store change
// and on every zoom.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { createAnnotationStore } from '@waveform-playlist/core';
import { useAnnotationKeyboardControls } from '../hooks/useAnnotationKeyboardControls';
import { evenTime } from './helpers/evenTime';

// sampleRate 1000 and 10 samples per pixel: 100 px per second. The container
// is 800 px wide at scrollLeft 0, so `a` and `b` are in view and `c`
// (5000-5100 px) is not; centring `c` puts scrollLeft at 5050 - 400.
const SAMPLE_RATE = 1000;
const SAMPLES_PER_PIXEL = 10;
const C_CENTRED = 4650;

const list = () => [
  { id: 'a', start: 0, end: 1, lines: ['one'] },
  { id: 'b', start: 5, end: 6, lines: ['two'] },
  { id: 'c', start: 50, end: 51, lines: ['three'] },
];

interface Props {
  activeAnnotationId: string | null;
  samplesPerPixel: number;
}

function setup({
  activeAnnotationId = null as string | null,
  scrollLeft = 0,
}: { activeAnnotationId?: string | null; scrollLeft?: number } = {}) {
  const scrollTo = vi.fn();
  const container = { clientWidth: 800, scrollLeft, scrollTo } as unknown as HTMLElement;
  const getScrollContainers = () => [container];
  const store = createAnnotationStore(list());
  const onActiveAnnotationChange = vi.fn();
  const hook = renderHook(
    (props: Props) =>
      useAnnotationKeyboardControls({
        store,
        activeAnnotationId: props.activeAnnotationId,
        onActiveAnnotationChange,
        duration: 100,
        linkEndpoints: false,
        editable: true,
        getScrollContainers,
        axis: evenTime(props.samplesPerPixel, SAMPLE_RATE),
      }),
    { initialProps: { activeAnnotationId, samplesPerPixel: SAMPLES_PER_PIXEL } }
  );
  widget.onkeydown = (event) => hook.result.current.onKeyDown(event);
  return { hook, scrollTo, store, onActiveAnnotationChange };
}

// The widget the keys are pressed in (#723): it forwards to the hook's
// `onKeyDown`, which the latest `setup` installs.
const widget = document.createElement('div');
document.body.append(widget);

function press(key: string, init: KeyboardEventInit = {}) {
  act(() => {
    widget.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }));
  });
}

describe('useAnnotationKeyboardControls scrolls on navigation only (#824)', () => {
  it('a navigation key scrolls to the annotation it selects', () => {
    const { scrollTo, onActiveAnnotationChange } = setup({ activeAnnotationId: 'b' });
    press('ArrowRight');
    expect(onActiveAnnotationChange).toHaveBeenCalledWith('c');
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ left: C_CENTRED, behavior: 'smooth' });
  });

  it.each([
    ['ArrowDown', 'b', 0, 'c', C_CENTRED],
    ['ArrowUp', 'a', 0, 'c', C_CENTRED],
    ['ArrowLeft', 'a', 0, 'c', C_CENTRED],
    ['End', 'a', 0, 'c', C_CENTRED],
    ['Home', 'c', C_CENTRED, 'a', 0],
  ] as const)(
    'the %s key scrolls to the annotation it selects',
    (key, from, scrollLeft, to, left) => {
      const { scrollTo, onActiveAnnotationChange } = setup({
        activeAnnotationId: from,
        scrollLeft,
      });
      press(key);
      expect(onActiveAnnotationChange).toHaveBeenCalledWith(to);
      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(scrollTo).toHaveBeenCalledWith({ left, behavior: 'smooth' });
    }
  );

  // `a` centred is clamped to scrollLeft 0; the view starts at `c` for that case.
  it.each([
    ['selectNext', 'b', 0, 'c', C_CENTRED],
    ['selectPrevious', 'a', 0, 'c', C_CENTRED],
    ['selectLast', 'a', 0, 'c', C_CENTRED],
    ['selectFirst', 'c', C_CENTRED, 'a', 0],
  ] as const)(
    '%s scrolls to the annotation it selects when it is out of view',
    (action, from, scrollLeft, to, left) => {
      const { hook, scrollTo, onActiveAnnotationChange } = setup({
        activeAnnotationId: from,
        scrollLeft,
      });
      act(() => hook.result.current[action]());
      expect(onActiveAnnotationChange).toHaveBeenCalledWith(to);
      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(scrollTo).toHaveBeenCalledWith({ left, behavior: 'smooth' });
    }
  );

  it('a navigation key that selects an annotation in view does not scroll', () => {
    const { scrollTo, onActiveAnnotationChange } = setup({ activeAnnotationId: 'a' });
    press('ArrowRight');
    expect(onActiveAnnotationChange).toHaveBeenCalledWith('b');
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('a change of the active annotation from outside the hook does not scroll', () => {
    // The playhead crossing a boundary with continuous play on, or a click on a box.
    const { hook, scrollTo } = setup({ activeAnnotationId: 'a' });
    hook.rerender({ activeAnnotationId: 'c', samplesPerPixel: SAMPLES_PER_PIXEL });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('an active annotation out of view at mount is not scrolled to', () => {
    const { scrollTo } = setup({ activeAnnotationId: 'c' });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('a store change does not scroll', () => {
    const { store, scrollTo } = setup({ activeAnnotationId: 'c' });
    act(() => store.update((cur) => cur.map((x) => (x.id === 'a' ? { ...x, end: 2 } : x))));
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('a zoom does not scroll', () => {
    const { hook, scrollTo } = setup({ activeAnnotationId: 'c' });
    hook.rerender({ activeAnnotationId: 'c', samplesPerPixel: SAMPLES_PER_PIXEL * 2 });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('a boundary key does not scroll', () => {
    const { store, scrollTo } = setup({ activeAnnotationId: 'c' });
    press(']');
    press('}', { shiftKey: true });
    const c = store.getAnnotations().find((x) => x.id === 'c')!;
    expect(c.start).toBeCloseTo(50.01, 5);
    expect(c.end).toBeCloseTo(51.01, 5);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('Escape deselects without scrolling', () => {
    const { scrollTo, onActiveAnnotationChange } = setup({ activeAnnotationId: 'c' });
    press('Escape');
    expect(onActiveAnnotationChange).toHaveBeenCalledWith(null);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('a key on the window neither selects nor scrolls (#723)', () => {
    const { hook, scrollTo, onActiveAnnotationChange } = setup({ activeAnnotationId: 'b' });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    hook.rerender({ activeAnnotationId: 'c', samplesPerPixel: SAMPLES_PER_PIXEL });
    expect(onActiveAnnotationChange).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it.each([
    ['selectNext', 'b', 0, 'c', C_CENTRED],
    ['selectPrevious', 'a', 0, 'c', C_CENTRED],
    ['selectLast', 'a', 0, 'c', C_CENTRED],
    ['selectFirst', 'c', C_CENTRED, 'a', 0],
  ] as const)('%s called by the app selects and scrolls', (action, from, scrollLeft, to, left) => {
    const { hook, scrollTo, onActiveAnnotationChange } = setup({
      activeAnnotationId: from,
      scrollLeft,
    });
    act(() => hook.result.current[action]());
    expect(onActiveAnnotationChange).toHaveBeenCalledWith(to);
    expect(scrollTo).toHaveBeenCalledWith({ left, behavior: 'smooth' });
  });
});

// #803: several views under one provider. A navigation key scrolls the
// annotation into view in each view where it is not fully visible, judged
// against that view's own width.
describe('useAnnotationKeyboardControls with several views (#803)', () => {
  const view = (clientWidth: number, scrollLeft = 0) => ({
    clientWidth,
    scrollLeft,
    scrollTo: vi.fn(),
  });

  function mount(getScrollContainers?: () => readonly (HTMLElement | null)[]) {
    const onActiveAnnotationChange = vi.fn();
    const store = createAnnotationStore(list());
    const hook = renderHook(
      ({ get }: { get?: () => readonly (HTMLElement | null)[] }) =>
        useAnnotationKeyboardControls({
          store,
          activeAnnotationId: 'a',
          onActiveAnnotationChange,
          duration: 100,
          linkEndpoints: false,
          getScrollContainers: get,
          axis: evenTime(SAMPLES_PER_PIXEL, SAMPLE_RATE),
        }),
      { initialProps: { get: getScrollContainers } }
    );
    widget.onkeydown = (event) => hook.result.current.onKeyDown(event);
    return { hook, onActiveAnnotationChange };
  }

  it('scrolls only the view the annotation is not fully in', () => {
    // `b` is 500-600 px: in the 1000 px view, out of the 300 px one.
    const narrow = view(300);
    const wide = view(1000);
    mount(() => [narrow, wide] as unknown as HTMLElement[]);
    press('ArrowDown');
    expect(narrow.scrollTo).toHaveBeenCalledTimes(1);
    expect(narrow.scrollTo).toHaveBeenCalledWith({ left: 550 - 150, behavior: 'smooth' });
    expect(wide.scrollTo).not.toHaveBeenCalled();
  });

  it('skips a null entry', () => {
    const narrow = view(300);
    mount(() => [null, narrow as unknown as HTMLElement]);
    press('ArrowDown');
    expect(narrow.scrollTo).toHaveBeenCalledWith({ left: 400, behavior: 'smooth' });
  });

  it('reads the latest function, and an inline one does not rebuild the shortcuts', () => {
    const first = view(300);
    const second = view(300);
    const { hook } = mount(() => [first as unknown as HTMLElement]);
    const shortcuts = hook.result.current.shortcuts;
    hook.rerender({ get: () => [second as unknown as HTMLElement] });
    expect(hook.result.current.shortcuts).toBe(shortcuts);
    press('ArrowDown');
    expect(first.scrollTo).not.toHaveBeenCalled();
    expect(second.scrollTo).toHaveBeenCalledTimes(1);
  });

  it('without the option, a navigation key selects and nothing scrolls', () => {
    const { onActiveAnnotationChange } = mount();
    press('ArrowDown');
    expect(onActiveAnnotationChange).toHaveBeenCalledWith('b');
  });
});
