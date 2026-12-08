// @vitest-environment jsdom
// Where a widget key starts and where focus goes (#723), as in dawcore: a
// key acts from the item it was pressed on (a box focused by a press on its
// edge handle is not the Tab stop), and the focus a navigation key gives is
// given once, so a later selection change elsewhere does not pull focus back
// into this widget.
import React, { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createAnnotationStore } from '@waveform-playlist/core';
import type { AnnotationData, AnnotationStore } from '@waveform-playlist/core';
import { useAnnotationKeyboardControls } from '../hooks/useAnnotationKeyboardControls';

const ANNOTATIONS: AnnotationData[] = ['a', 'b', 'c', 'd'].map((id, i) => ({
  id,
  start: i,
  end: i + 1,
  lines: [id],
}));

afterEach(cleanup);

interface WidgetProps {
  name: string;
  store: AnnotationStore;
  activeAnnotationId: string | null;
  onActiveAnnotationChange: (id: string | null) => void;
  onPlay?: (annotation: AnnotationData) => void;
}

const Widget: React.FC<WidgetProps> = ({ name, store, ...rest }) => {
  const { onKeyDown, tabStopId } = useAnnotationKeyboardControls({
    store,
    duration: 10,
    linkEndpoints: false,
    editable: true,
    samplesPerPixel: 1000,
    sampleRate: 44100,
    ...rest,
  });
  return (
    <div role="listbox" aria-label={name} onKeyDown={onKeyDown}>
      {ANNOTATIONS.map((a) => (
        <div
          key={a.id}
          role="option"
          aria-selected={a.id === rest.activeAnnotationId}
          data-annotation-id={a.id}
          data-testid={name + '-' + a.id}
          tabIndex={a.id === tabStopId ? 0 : -1}
        >
          {a.id}
        </div>
      ))}
    </div>
  );
};

function mount(names: string[], initial: string | null, onPlay?: WidgetProps['onPlay']) {
  const store = createAnnotationStore(ANNOTATIONS);
  let setActive: (id: string | null) => void = () => {};
  const Host: React.FC = () => {
    const [active, set] = useState<string | null>(initial);
    setActive = set;
    return (
      <>
        {names.map((name) => (
          <Widget
            key={name}
            name={name}
            store={store}
            activeAnnotationId={active}
            onActiveAnnotationChange={set}
            onPlay={onPlay}
          />
        ))}
      </>
    );
  };
  const view = render(<Host />);
  return { ...view, setActive: (id: string | null) => act(() => setActive(id)) };
}

describe('useAnnotationKeyboardControls: the focused item', () => {
  it('a key acts from the item it was pressed on, not from the Tab stop', () => {
    const { getByTestId } = mount(['lane'], 'a');
    const c = getByTestId('lane-c');
    act(() => c.focus());
    // c is not selected: the first arrow selects it (the native listbox rule),
    // the next moves on from it. From the Tab stop (a) it would select b.
    fireEvent.keyDown(c, { key: 'ArrowRight' });
    expect(c.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(c, { key: 'ArrowRight' });
    expect(getByTestId('lane-d').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(getByTestId('lane-d'));
  });

  it('Enter plays the item it was pressed on', () => {
    const onPlay = vi.fn();
    const { getByTestId } = mount(['lane'], 'a', onPlay);
    const c = getByTestId('lane-c');
    act(() => c.focus());
    fireEvent.keyDown(c, { key: 'Enter' });
    expect(onPlay).toHaveBeenCalledWith(ANNOTATIONS[2]);
  });

  it('a key that selects the item at the Tab stop leaves no focus to give later', () => {
    const { getByTestId, setActive } = mount(['lane', 'list'], null);
    const laneA = getByTestId('lane-a');
    act(() => laneA.focus());
    // Nothing selected: the first arrow selects the focused item, the Tab stop.
    fireEvent.keyDown(laneA, { key: 'ArrowRight' });
    expect(laneA.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(laneA);
    // The user moves to the list and selects there (a click: focus, then select).
    act(() => getByTestId('list-c').focus());
    setActive('c');
    act(() => getByTestId('list-a').focus());
    setActive('a');
    expect(document.activeElement).toBe(getByTestId('list-a'));
  });
});

// Focus after the focused annotation is removed (#723, maintainer): the next
// annotation still there, else the previous, which becomes the Tab stop; a
// rename keeps focus; focus elsewhere on the page is not taken.
const StoreWidget: React.FC<{ store: AnnotationStore }> = ({ store }) => {
  const annotations = React.useSyncExternalStore(store.subscribe, store.getAnnotations);
  const { onKeyDown, onFocus, tabStopId } = useAnnotationKeyboardControls({
    store,
    activeAnnotationId: null,
    onActiveAnnotationChange: () => {},
    duration: 10,
    linkEndpoints: false,
    samplesPerPixel: 1000,
    sampleRate: 44100,
  });
  return (
    <div role="listbox" aria-label="lane" onKeyDown={onKeyDown} onFocus={onFocus}>
      {annotations.map((a) => (
        <div
          key={a.id}
          role="option"
          aria-selected={false}
          data-annotation-id={a.id}
          data-testid={'item-' + a.id}
          tabIndex={a.id === tabStopId ? 0 : -1}
        >
          {a.id}
        </div>
      ))}
    </div>
  );
};

function mountStore() {
  const store = createAnnotationStore(ANNOTATIONS);
  const view = render(
    <>
      <button>elsewhere</button>
      <StoreWidget store={store} />
    </>
  );
  const without = (...ids: string[]) =>
    act(() => store.set(store.getAnnotations().filter((a) => !ids.includes(a.id))));
  return { ...view, store, without };
}

describe('useAnnotationKeyboardControls: focus after a removal', () => {
  it('moves focus to the next annotation, which becomes the Tab stop', () => {
    const { getByTestId, without } = mountStore();
    act(() => getByTestId('item-b').focus());
    without('b');
    expect(document.activeElement).toBe(getByTestId('item-c'));
    expect(getByTestId('item-c').tabIndex).toBe(0);
    expect(getByTestId('item-a').tabIndex).toBe(-1);
  });

  it('moves focus to the previous annotation when the last one is removed', () => {
    const { getByTestId, without } = mountStore();
    act(() => getByTestId('item-d').focus());
    without('d');
    expect(document.activeElement).toBe(getByTestId('item-c'));
    expect(getByTestId('item-c').tabIndex).toBe(0);
  });

  it('does not take focus from elsewhere on the page', () => {
    const { getByTestId, getByText, without } = mountStore();
    act(() => getByTestId('item-b').focus());
    const button = getByText('elsewhere');
    act(() => button.focus());
    without('b');
    expect(document.activeElement).toBe(button);
  });

  it('keeps focus on a renamed annotation', () => {
    const { getByTestId, store } = mountStore();
    act(() => getByTestId('item-b').focus());
    act(() => store.rename!('b', 'b2'));
    expect(document.activeElement).toBe(getByTestId('item-b2'));
  });

  it('moves nothing when no annotation is left', () => {
    const { getByTestId, without } = mountStore();
    act(() => getByTestId('item-b').focus());
    without('a', 'b', 'c', 'd');
    expect(document.activeElement).toBe(document.body);
  });
});
