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
import { AnnotationTabStopContext } from '../contexts/providerContexts';
import { useAnnotationState } from '../providerInternals/useAnnotationState';
import { evenTime } from './helpers/evenTime';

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
  getScrollContainers?: () => readonly (HTMLElement | null)[];
}

const Widget: React.FC<WidgetProps> = ({ name, store, ...rest }) => {
  const { onKeyDown, tabStopId } = useAnnotationKeyboardControls({
    store,
    duration: 10,
    linkEndpoints: false,
    editable: true,
    axis: evenTime(1000, 44100),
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
const StoreWidget: React.FC<{ store: AnnotationStore; activeAnnotationId?: string | null }> = ({
  store,
  activeAnnotationId = null,
}) => {
  const annotations = React.useSyncExternalStore(store.subscribe, store.getAnnotations);
  const { onKeyDown, onFocus, tabStopId } = useAnnotationKeyboardControls({
    store,
    activeAnnotationId,
    onActiveAnnotationChange: () => {},
    duration: 10,
    linkEndpoints: false,
    axis: evenTime(1000, 44100),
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

// Several store changes before React draws (one batch): the item focused
// when the batch began, with every rename of the batch, decides.
describe('useAnnotationKeyboardControls: focus after several changes in one batch', () => {
  const add = (store: AnnotationStore, id: string) =>
    store.set([...store.getAnnotations(), { id, start: 8, end: 9, lines: [id] }]);
  const remove = (store: AnnotationStore, id: string) =>
    store.set(store.getAnnotations().filter((a) => a.id !== id));

  it('rename, then an add: focus stays on the renamed annotation', () => {
    const { getByTestId, store } = mountStore();
    act(() => getByTestId('item-a').focus());
    act(() => {
      store.rename!('a', 'a2');
      add(store, 'e');
    });
    expect(document.activeElement).toBe(getByTestId('item-a2'));
  });

  it('a neighbour renamed, then the focused one removed: focus goes to the renamed neighbour', () => {
    const { getByTestId, store } = mountStore();
    act(() => getByTestId('item-a').focus());
    act(() => {
      store.rename!('b', 'b2');
      remove(store, 'a');
    });
    expect(document.activeElement).toBe(getByTestId('item-b2'));
    expect(getByTestId('item-b2').tabIndex).toBe(0);
  });

  it('two renames of the focused annotation: focus follows both', () => {
    const { getByTestId, store } = mountStore();
    act(() => getByTestId('item-b').focus());
    act(() => {
      store.rename!('b', 'b2');
      store.rename!('b2', 'b3');
    });
    expect(document.activeElement).toBe(getByTestId('item-b3'));
  });

  it('removed and put back: focus stays on it', () => {
    const { getByTestId, store } = mountStore();
    act(() => getByTestId('item-b').focus());
    const all = store.getAnnotations();
    act(() => {
      remove(store, 'b');
      store.set(all);
    });
    expect(document.activeElement).toBe(getByTestId('item-b'));
    expect(getByTestId('item-a').tabIndex).toBe(0);
  });
});

describe('useAnnotationKeyboardControls: the Tab stop memory after a rename', () => {
  it('a rename of the focused annotation leaves the memory on the annotation selected last', () => {
    const store = createAnnotationStore(ANNOTATIONS);
    const view = render(<StoreWidget store={store} activeAnnotationId="a" />);
    view.rerender(<StoreWidget store={store} activeAnnotationId={null} />);
    expect(view.getByTestId('item-a').tabIndex).toBe(0);
    act(() => view.getByTestId('item-c').focus());
    act(() => store.rename!('c', 'c2'));
    expect(document.activeElement).toBe(view.getByTestId('item-c2'));
    expect(view.getByTestId('item-a').tabIndex).toBe(0);
  });

  it('a rename of the annotation the memory is on keeps the memory on it', () => {
    const store = createAnnotationStore(ANNOTATIONS);
    const view = render(<StoreWidget store={store} activeAnnotationId="c" />);
    view.rerender(<StoreWidget store={store} activeAnnotationId={null} />);
    act(() => view.getByTestId('item-c').focus());
    act(() => store.rename!('c', 'c2'));
    expect(view.getByTestId('item-c2').tabIndex).toBe(0);
  });
});

describe('useAnnotationKeyboardControls: the memory outside a provider', () => {
  it('follows a rename made while focus is outside the widget', () => {
    const store = createAnnotationStore(ANNOTATIONS);
    const view = render(<StoreWidget store={store} activeAnnotationId="c" />);
    view.rerender(<StoreWidget store={store} activeAnnotationId={null} />);
    act(() => store.rename!('c', 'c2'));
    expect(view.getByTestId('item-c2').tabIndex).toBe(0);
  });
});

describe('useAnnotationKeyboardControls: one batch per commit', () => {
  it('a change after a drawn batch starts from where focus is now', () => {
    const { getByTestId, store, without } = mountStore();
    act(() => getByTestId('item-b').focus());
    without('b');
    expect(document.activeElement).toBe(getByTestId('item-c'));
    act(() => getByTestId('item-d').focus());
    act(() => store.rename!('a', 'a2'));
    expect(document.activeElement).toBe(getByTestId('item-d'));
  });
});

/** A store of the app's own: it reports what it is told to, renames included. */
function appStore(initial: AnnotationData[]) {
  let list = initial;
  const listeners = new Set<(change?: { renamed: ReadonlyMap<string, string> }) => void>();
  const store = {
    getAnnotations: () => list,
    subscribe: (listener: (change?: { renamed: ReadonlyMap<string, string> }) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set: (next: readonly AnnotationData[]) => {
      list = next as AnnotationData[];
      listeners.forEach((l) => l());
    },
    update: (fn: (current: readonly AnnotationData[]) => readonly AnnotationData[]) => {
      list = fn(list) as AnnotationData[];
      listeners.forEach((l) => l());
    },
  } as unknown as AnnotationStore;
  const emit = (next: AnnotationData[], renamed?: [string, string][]) => {
    list = next;
    listeners.forEach((l) => l(renamed ? { renamed: new Map(renamed) } : undefined));
  };
  return { store, emit };
}

describe('useAnnotationKeyboardControls: a batch React does not draw', () => {
  it('a removal undone in the same batch leaves nothing behind for the next change', () => {
    const { getByTestId, store, without } = mountStore();
    act(() => getByTestId('item-b').focus());
    const all = store.getAnnotations();
    act(() => {
      store.set(all.filter((a) => a.id !== 'b'));
      store.set(all);
    });
    act(() => getByTestId('item-d').focus());
    without('d');
    expect(document.activeElement).toBe(getByTestId('item-c'));
    expect(getByTestId('item-c').tabIndex).toBe(0);
  });

  it('a rename undone in the same batch moves nothing', () => {
    const { getByTestId, store } = mountStore();
    act(() => getByTestId('item-b').focus());
    const drawn = store.getAnnotations();
    act(() => {
      store.rename('b', 'b2');
      store.set(drawn);
    });
    expect(document.activeElement).toBe(getByTestId('item-b'));
    expect(getByTestId('item-a').tabIndex).toBe(0);
    expect(getByTestId('item-c').tabIndex).toBe(-1);
  });

  it('a removal undone in the same batch after an earlier draw leaves nothing behind', () => {
    const { getByTestId, store, without } = mountStore();
    without('a');
    act(() => getByTestId('item-b').focus());
    const drawn = store.getAnnotations();
    act(() => {
      store.set(drawn.filter((x) => x.id !== 'b'));
      store.set(drawn);
    });
    act(() => getByTestId('item-d').focus());
    without('d');
    expect(document.activeElement).toBe(getByTestId('item-c'));
    expect(getByTestId('item-c').tabIndex).toBe(0);
  });

  it('a store that reports a change that changes nothing leaves nothing behind', () => {
    const { store, emit } = appStore(ANNOTATIONS);
    const view = render(<StoreWidget store={store} />);
    act(() => view.getByTestId('item-b').focus());
    act(() => emit(ANNOTATIONS));
    act(() => view.getByTestId('item-c').focus());
    act(() => emit(ANNOTATIONS.filter((a) => a.id !== 'c')));
    expect(document.activeElement).toBe(view.getByTestId('item-d'));
  });
});

// Without a provider the hook owns the memory; a selection made and cleared
// leaves it on that annotation.
let ownSelect: (id: string | null) => void = () => {};
const SelectingWidget: React.FC<{ store: AnnotationStore }> = ({ store }) => {
  const [active, setActive] = React.useState<string | null>(null);
  ownSelect = setActive;
  return (
    <>
      <button>elsewhere</button>
      <StoreWidget store={store} activeAnnotationId={active} />
    </>
  );
};
const tabStop = (view: ReturnType<typeof render>) =>
  view
    .getAllByRole('option')
    .filter((el) => el.tabIndex === 0)
    .map((el) => el.dataset.annotationId);

describe('useAnnotationKeyboardControls: ids held through renames (#1172)', () => {
  const ids = (...list: string[]) =>
    list.map((id, i) => ({ id, start: i, end: i + 1, lines: [id] }));

  it("the hook's own memory stays on an id still listed when ids are swapped", () => {
    const { store, emit } = appStore(ANNOTATIONS);
    const view = render(<SelectingWidget store={store} />);
    act(() => ownSelect('a'));
    act(() => ownSelect(null));
    act(() => view.getByText('elsewhere').focus());
    act(() =>
      emit(ids('b', 'a', 'c', 'd'), [
        ['a', 'b'],
        ['b', 'a'],
      ])
    );
    expect(tabStop(view)).toEqual(['a']);
  });

  it('a batch that removes the focused item and then swaps the memory keeps the memory on its id', () => {
    const { store, emit } = appStore(ANNOTATIONS);
    const view = render(<SelectingWidget store={store} />);
    act(() => ownSelect('a'));
    act(() => ownSelect(null));
    act(() => view.getByTestId('item-b').focus());
    act(() => {
      emit(ids('a', 'c', 'd'));
      emit(ids('d', 'b', 'c', 'a'), [
        ['a', 'd'],
        ['d', 'a'],
      ]);
    });
    expect(tabStop(view)).toEqual(['a']);
  });

  it('an insert by index keys and then a removal of the focused item, in one batch: focus goes to its neighbour', () => {
    const { store, emit } = appStore(ANNOTATIONS);
    const view = render(<StoreWidget store={store} />);
    act(() => view.getByTestId('item-d').focus());
    act(() => {
      // A framework that inserts x at the front by index renames every item one along.
      emit(ids('x', 'a', 'b', 'c', 'd'), [
        ['a', 'x'],
        ['b', 'a'],
        ['c', 'b'],
        ['d', 'c'],
      ]);
      emit(ids('x', 'a', 'b', 'c'));
    });
    expect(document.activeElement).toBe(view.getByTestId('item-c'));
  });

  it('the same, then an edit notification in the same batch: focus stays on the neighbour', () => {
    const { store, emit } = appStore(ANNOTATIONS);
    const view = render(<StoreWidget store={store} />);
    act(() => view.getByTestId('item-d').focus());
    act(() => {
      emit(ids('x', 'a', 'b', 'c', 'd'), [
        ['a', 'x'],
        ['b', 'a'],
        ['c', 'b'],
        ['d', 'c'],
      ]);
      emit(ids('x', 'a', 'b', 'c'));
      emit(ids('x', 'a', 'b', 'c'));
    });
    expect(document.activeElement).toBe(view.getByTestId('item-c'));
  });

  it('items added in the batch are neighbours: an insert at the front, then the focused middle item removed', () => {
    const { store, emit } = appStore(ANNOTATIONS);
    const view = render(<StoreWidget store={store} />);
    act(() => view.getByTestId('item-b').focus());
    act(() => {
      emit(ids('x', 'a', 'b', 'c', 'd'), [
        ['a', 'x'],
        ['b', 'a'],
        ['c', 'b'],
        ['d', 'c'],
      ]);
      emit(ids('x', 'a', 'c', 'd'));
    });
    expect(document.activeElement).toBe(view.getByTestId('item-c'));
  });

  it('items added in the batch are neighbours: an add with no renames, then the focused item removed', () => {
    const { store, emit } = appStore(ANNOTATIONS);
    const view = render(<StoreWidget store={store} />);
    act(() => view.getByTestId('item-d').focus());
    act(() => {
      emit(ids('a', 'b', 'c', 'y', 'd'));
      emit(ids('a', 'b', 'c', 'y'));
    });
    expect(document.activeElement).toBe(view.getByTestId('item-y'));
  });

  it('an insert in the middle by index keys, then the focused item and its old neighbour removed: focus goes to the inserted one', () => {
    const { store, emit } = appStore(ANNOTATIONS);
    const view = render(<StoreWidget store={store} />);
    act(() => view.getByTestId('item-d').focus());
    act(() => {
      // y inserted after b: c and d move one along.
      emit(ids('a', 'b', 'y', 'c', 'd'), [
        ['c', 'y'],
        ['d', 'c'],
      ]);
      emit(ids('a', 'b', 'y'));
    });
    expect(document.activeElement).toBe(view.getByTestId('item-y'));
  });
});

// Under a provider the provider owns the memory and follows the store's
// renames; the hook must not apply a rename a second time.
const ProviderHost: React.FC<{ store: AnnotationStore }> = ({ store }) => {
  const state = useAnnotationState({ annotationStore: store, annotationList: {} } as never);
  hostSelect = state.setActiveAnnotationId;
  return (
    <AnnotationTabStopContext value={state.annotationTabStopValue}>
      <button>elsewhere</button>
      <StoreWidget
        store={store}
        activeAnnotationId={state.activeAnnotationValue.activeAnnotationId}
      />
    </AnnotationTabStopContext>
  );
};
let hostSelect: (id: string | null) => void = () => {};

describe('useAnnotationKeyboardControls: the provider memory and a swap', () => {
  for (const inside of [false, true]) {
    it('ids a and b swapped, memory on a, focus ' + (inside ? 'in the widget' : 'outside'), () => {
      const { store, emit } = appStore(ANNOTATIONS);
      const view = render(<ProviderHost store={store} />);
      act(() => hostSelect('a'));
      act(() => hostSelect(null));
      act(() => (inside ? view.getByTestId('item-c') : view.getByText('elsewhere')).focus());
      const swapped = ANNOTATIONS.map((x) =>
        x.id === 'a' ? { ...x, id: 'b' } : x.id === 'b' ? { ...x, id: 'a' } : x
      );
      act(() =>
        emit(swapped, [
          ['a', 'b'],
          ['b', 'a'],
        ])
      );
      // Both ids are still listed: the memory stays on the id a (core's
      // `annotationIdAfterChange`, both editors' rule), now the second.
      expect(view.getByTestId('item-a').tabIndex).toBe(0);
      expect(view.getByTestId('item-b').tabIndex).toBe(-1);
    });
  }

  it('ids a and b swapped with focus and the selection on a: both stay on the id a', () => {
    const { store, emit } = appStore(ANNOTATIONS);
    const view = render(<ProviderHost store={store} />);
    act(() => hostSelect('a'));
    act(() => view.getByTestId('item-a').focus());
    const swapped = ANNOTATIONS.map((x) =>
      x.id === 'a' ? { ...x, id: 'b' } : x.id === 'b' ? { ...x, id: 'a' } : x
    );
    act(() =>
      emit(swapped, [
        ['a', 'b'],
        ['b', 'a'],
      ])
    );
    expect(document.activeElement).toBe(view.getByTestId('item-a'));
    expect(view.getByTestId('item-a').tabIndex).toBe(0);
  });
});

// Chained renames in one change (c→d, d→e) from a store of the app's own:
// the provider renames its memory once, after the hook has written it.
describe('useAnnotationKeyboardControls: the provider memory and chained renames', () => {
  const ids = (list: AnnotationData[], map: Record<string, string>) =>
    list.map((x) => (map[x.id] ? { ...x, id: map[x.id] } : x));

  it('the focused one removed while its neighbour is renamed in a chain', () => {
    const { store, emit } = appStore(ANNOTATIONS);
    const view = render(<ProviderHost store={store} />);
    act(() => view.getByTestId('item-b').focus());
    const next = ids(
      ANNOTATIONS.filter((x) => x.id !== 'b'),
      { c: 'd', d: 'e' }
    );
    act(() =>
      emit(next, [
        ['c', 'd'],
        ['d', 'e'],
      ])
    );
    expect(document.activeElement).toBe(view.getByTestId('item-d'));
    expect(view.getByTestId('item-d').tabIndex).toBe(0);
  });

  it('a removal put back in the same batch with the memory renamed in a chain', () => {
    const { store, emit } = appStore(ANNOTATIONS);
    const view = render(<ProviderHost store={store} />);
    act(() => hostSelect('a'));
    act(() => hostSelect(null));
    act(() => view.getByTestId('item-b').focus());
    act(() => {
      emit(ANNOTATIONS.filter((x) => x.id !== 'b'));
      emit(ids(ANNOTATIONS, { a: 'c', c: 'x' }), [
        ['a', 'c'],
        ['c', 'x'],
      ]);
    });
    // The remembered annotation (the first) is now named c.
    expect(view.getByTestId('item-c').tabIndex).toBe(0);
    expect(document.activeElement).toBe(view.getByTestId('item-b'));
  });
});

describe('useAnnotationKeyboardControls: a batch that ends on what is drawn', () => {
  it('drops the focus an earlier change of the batch asked for', () => {
    const { store, emit } = appStore(ANNOTATIONS);
    const view = render(<ProviderHost store={store} />);
    act(() => view.getByTestId('item-b').focus());
    act(() => {
      emit(ANNOTATIONS.filter((x) => x.id !== 'b'));
      emit(ANNOTATIONS);
    });
    // Any later commit: the removal's request (focus c) must not land.
    act(() => hostSelect('d'));
    expect(document.activeElement).toBe(view.getByTestId('item-b'));
  });

  it('puts back a memory the batch began with (a rename undone)', () => {
    const store = createAnnotationStore(ANNOTATIONS);
    const view = render(<ProviderHost store={store} />);
    act(() => hostSelect('c'));
    act(() => hostSelect(null));
    act(() => view.getByTestId('item-b').focus());
    const drawn = store.getAnnotations();
    act(() => {
      store.rename('b', 'b2');
      store.set(drawn);
    });
    expect(document.activeElement).toBe(view.getByTestId('item-b'));
    expect(view.getByTestId('item-c').tabIndex).toBe(0);
  });

  it('puts the memory back once under a provider when the last change renames', () => {
    const { store, emit } = appStore(ANNOTATIONS);
    const view = render(<ProviderHost store={store} />);
    act(() => hostSelect('a'));
    act(() => hostSelect(null));
    act(() => view.getByTestId('item-c').focus());
    const swap: [string, string][] = [
      ['a', 'b'],
      ['b', 'a'],
    ];
    const swapped = ANNOTATIONS.map((x) =>
      x.id === 'a' ? { ...x, id: 'b' } : x.id === 'b' ? { ...x, id: 'a' } : x
    );
    act(() => {
      emit(swapped, swap);
      emit(ANNOTATIONS, swap);
    });
    expect(view.getByTestId('item-a').tabIndex).toBe(0);
  });
});

// A widget the app renders after the provider subscribes after it, so the
// provider's store listener runs first: the result must not depend on that.
const LateHost: React.FC<{ store: AnnotationStore; shown: boolean }> = ({ store, shown }) => {
  const state = useAnnotationState({ annotationStore: store, annotationList: {} } as never);
  hostSelect = state.setActiveAnnotationId;
  return (
    <AnnotationTabStopContext value={state.annotationTabStopValue}>
      <button>elsewhere</button>
      {shown && (
        <StoreWidget
          store={store}
          activeAnnotationId={state.activeAnnotationValue.activeAnnotationId}
        />
      )}
    </AnnotationTabStopContext>
  );
};

describe('useAnnotationKeyboardControls: a widget mounted after the provider', () => {
  it('the focused one removed while its neighbour is renamed', () => {
    const { store, emit } = appStore(ANNOTATIONS);
    const view = render(<LateHost store={store} shown={false} />);
    view.rerender(<LateHost store={store} shown />);
    act(() => view.getByTestId('item-b').focus());
    const next = ANNOTATIONS.filter((x) => x.id !== 'b').map((x) =>
      x.id === 'c' ? { ...x, id: 'c2' } : x
    );
    act(() => emit(next, [['c', 'c2']]));
    expect(document.activeElement).toBe(view.getByTestId('item-c2'));
    expect(view.getByTestId('item-c2').tabIndex).toBe(0);
  });

  it('a rename undone in the same batch puts the memory back', () => {
    const { store, emit } = appStore(ANNOTATIONS);
    const view = render(<LateHost store={store} shown={false} />);
    view.rerender(<LateHost store={store} shown />);
    act(() => hostSelect('a'));
    act(() => hostSelect(null));
    act(() => view.getByTestId('item-c').focus());
    const swap: [string, string][] = [
      ['a', 'b'],
      ['b', 'a'],
    ];
    const swapped = ANNOTATIONS.map((x) =>
      x.id === 'a' ? { ...x, id: 'b' } : x.id === 'b' ? { ...x, id: 'a' } : x
    );
    act(() => {
      emit(swapped, swap);
      emit(ANNOTATIONS, swap);
    });
    expect(view.getByTestId('item-a').tabIndex).toBe(0);
  });

  it('a later rename with focus outside is applied after the widget wrote the memory', () => {
    const { store, emit } = appStore(ANNOTATIONS);
    const view = render(<LateHost store={store} shown={false} />);
    view.rerender(<LateHost store={store} shown />);
    act(() => view.getByTestId('item-b').focus());
    const rename = (list: AnnotationData[], from: string, to: string) =>
      list.map((x) => (x.id === from ? { ...x, id: to } : x));
    const first = rename(
      ANNOTATIONS.filter((x) => x.id !== 'b'),
      'c',
      'c2'
    );
    act(() => emit(first, [['c', 'c2']]));
    act(() => view.getByText('elsewhere').focus());
    act(() => emit(rename(first, 'c2', 'c3'), [['c2', 'c3']]));
    expect(view.getByTestId('item-c3').tabIndex).toBe(0);
  });

  it('an older array handed back with a rename is renamed (an undo stack)', () => {
    const { store, emit } = appStore(ANNOTATIONS);
    const view = render(<LateHost store={store} shown={false} />);
    view.rerender(<LateHost store={store} shown />);
    act(() => view.getByTestId('item-b').focus());
    const withoutB = ANNOTATIONS.filter((x) => x.id !== 'b');
    act(() => emit(withoutB));
    act(() => view.getByText('elsewhere').focus());
    act(() =>
      emit(
        withoutB.map((x) => (x.id === 'c' ? { ...x, id: 'c2' } : x)),
        [['c', 'c2']]
      )
    );
    act(() => emit(withoutB, [['c2', 'c']]));
    expect(view.getByTestId('item-c').tabIndex).toBe(0);
  });

  it('a notification without renames also ends the record of a write', () => {
    const { store, emit } = appStore(ANNOTATIONS);
    const view = render(<LateHost store={store} shown={false} />);
    view.rerender(<LateHost store={store} shown />);
    act(() => view.getByTestId('item-b').focus());
    const withoutB = ANNOTATIONS.filter((x) => x.id !== 'b');
    act(() => emit(withoutB));
    act(() => view.getByText('elsewhere').focus());
    act(() => emit(withoutB.map((x) => (x.id === 'c' ? { ...x, id: 'c2' } : x))));
    act(() => hostSelect('c2'));
    act(() => hostSelect(null));
    act(() => emit(withoutB, [['c2', 'c']]));
    expect(view.getByTestId('item-c').tabIndex).toBe(0);
  });
});

describe('the browser scrolls to the item a key focuses', () => {
  const store = createAnnotationStore(ANNOTATIONS);

  function press(views: (view: HTMLElement) => readonly (HTMLElement | null)[]) {
    const view = React.createRef<HTMLDivElement>();
    const Host: React.FC = () => {
      const [active, set] = useState<string | null>('a');
      return (
        <div ref={view}>
          <Widget
            name="w"
            store={store}
            activeAnnotationId={active}
            onActiveAnnotationChange={set}
            getScrollContainers={() => views(view.current!)}
          />
        </div>
      );
    };
    const { getByTestId } = render(<Host />);
    view.current!.scrollTo = vi.fn();
    const focus = vi.spyOn(getByTestId('w-b'), 'focus');
    fireEvent.keyDown(getByTestId('w-a'), { key: 'ArrowDown' });
    return focus;
  }

  it('in a widget outside the views (the list)', () => {
    const elsewhere = Object.assign(document.createElement('div'), { scrollTo: vi.fn() });
    expect(press(() => [null, elsewhere])).toHaveBeenCalledExactlyOnceWith({
      preventScroll: false,
    });
  });

  it('but not in a widget inside a view (a lane), which the hook scrolls', () => {
    expect(press((view) => [view])).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });
});
