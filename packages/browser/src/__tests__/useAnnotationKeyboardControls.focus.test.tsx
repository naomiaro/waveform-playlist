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
