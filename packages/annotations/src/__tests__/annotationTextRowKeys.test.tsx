// @vitest-environment jsdom
//
// The list's row keys (the grid pattern, #723): F2 moves focus into a row's
// fields and buttons, Escape in a field cancels its edit and gives focus back
// to the row, Enter in a text field keeps the edit and gives focus back. A key
// pressed in a field is the field's. A shortcut that goes before the
// annotation keys (`takesKeyFirst`) keeps F2.
import './jsdom-polyfills'; // must be first
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { useSyncExternalStore, type ReactNode } from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createAnnotationStore } from '@waveform-playlist/core';
import type {
  AnnotationData,
  AnnotationStore,
  RenderAnnotationItemProps,
  TakesKeyFirst,
} from '@waveform-playlist/core';
import { useAnnotationKeyboardControls } from '@waveform-playlist/browser';
import { AnnotationText } from '../components/AnnotationText';

const list = (): AnnotationData[] => [
  { id: 'a', start: 0, end: 1, lines: ['first'] },
  { id: 'b', start: 1, end: 2, lines: ['second'] },
];

afterEach(() => cleanup());

function mount(
  store: AnnotationStore,
  onGridKey = vi.fn(),
  onGridFocus = vi.fn(),
  takesKeyFirst?: TakesKeyFirst
) {
  const view = render(
    <AnnotationText
      annotations={store.getAnnotations()}
      editable
      store={store}
      tabStopId="a"
      takesKeyFirst={takesKeyFirst}
      gridProps={{
        role: 'grid',
        'aria-label': 'Annotations',
        onKeyDown: onGridKey,
        onFocus: onGridFocus,
      }}
    />
  );
  const cells = () => Array.from(view.container.querySelectorAll<HTMLElement>('[role="gridcell"]'));
  return { ...view, cells, onGridKey, onGridFocus };
}

describe('AnnotationText row keys', () => {
  it('F2 on a row moves focus to its first field', () => {
    const { cells, getByText } = mount(createAnnotationStore(list()));
    const cell = cells()[0];
    act(() => cell.focus());
    const event = fireEvent.keyDown(cell, { key: 'F2' });
    expect(event).toBe(false); // prevented
    expect(document.activeElement).toBe(getByText('a'));
  });

  it('F2 is left to a shortcut that goes first (`takesKeyFirst`)', () => {
    const takesKeyFirst = vi.fn((e: KeyboardEvent) => e.key === 'F2');
    const { cells } = mount(createAnnotationStore(list()), vi.fn(), vi.fn(), takesKeyFirst);
    const cell = cells()[0];
    act(() => cell.focus());
    const event = fireEvent.keyDown(cell, { key: 'F2' });
    expect(takesKeyFirst).toHaveBeenCalledTimes(1);
    expect(event).toBe(true); // not prevented
    expect(document.activeElement).toBe(cell);
  });

  it('asks the `takesKeyFirst` of the last render', () => {
    const store = createAnnotationStore(list());
    const gridProps = { role: 'grid' as const, 'aria-label': 'Annotations', onKeyDown: vi.fn() };
    const annotations = store.getAnnotations();
    const text = (taken: boolean) => (
      <AnnotationText
        annotations={annotations}
        editable
        store={store}
        gridProps={gridProps}
        takesKeyFirst={() => taken}
      />
    );
    const { container, rerender } = render(text(false));
    rerender(text(true));
    const cell = container.querySelector<HTMLElement>('[role="gridcell"]')!;
    act(() => cell.focus());
    expect(fireEvent.keyDown(cell, { key: 'F2' })).toBe(true); // not prevented
    expect(document.activeElement).toBe(cell);
  });

  it('F2 passes over a field that is not shown', () => {
    const store = createAnnotationStore(list());
    const { container, getByText } = render(
      <AnnotationText annotations={store.getAnnotations()} editable store={store} />
    );
    const cell = container.querySelector<HTMLElement>('[role="gridcell"]')!;
    // jsdom has no layout: a browser's focus() does nothing on a hidden element.
    getByText('a').focus = () => {};
    act(() => cell.focus());
    act(() => {
      fireEvent.keyDown(cell, { key: 'F2' });
    });
    expect(document.activeElement).toBe(getByText('first'));
  });

  it('Escape in a text field puts its stored text back and gives focus to the row', () => {
    const store = createAnnotationStore(list());
    const listener = vi.fn();
    store.subscribe(listener);
    const { cells, getByText } = mount(store);
    const field = getByText('first');
    act(() => field.focus());
    field.textContent = 'EDITED';
    let notPrevented = true;
    act(() => {
      notPrevented = fireEvent.keyDown(field, { key: 'Escape' });
    });
    expect(notPrevented).toBe(false); // the field used the key, as in dawcore
    expect(document.activeElement).toBe(cells()[0]);
    expect(field.textContent).toBe('first');
    expect(store.getAnnotations()[0].lines).toEqual(['first']);
    expect(listener).not.toHaveBeenCalled();
  });

  it('Escape in the id field puts the stored id back', () => {
    const store = createAnnotationStore(list());
    const { getByText } = mount(store);
    const label = getByText('b');
    act(() => label.focus());
    label.textContent = 'renamed';
    act(() => {
      fireEvent.keyDown(label, { key: 'Escape' });
    });
    expect(label.textContent).toBe('b');
    expect(store.getAnnotations().map((a) => a.id)).toEqual(['a', 'b']);
  });

  it('Enter in a text field keeps the edit and gives focus to the row', () => {
    const store = createAnnotationStore(list());
    const { cells, getByText } = mount(store);
    const field = getByText('second');
    act(() => field.focus());
    field.textContent = 'kept';
    act(() => {
      fireEvent.keyDown(field, { key: 'Enter' });
    });
    expect(document.activeElement).toBe(cells()[1]);
    expect(store.getAnnotations()[1].lines).toEqual(['kept']);
  });

  it('a key pressed in a field does not reach the grid, one pressed on the row does', () => {
    const { cells, getByText, onGridKey } = mount(createAnnotationStore(list()));
    const field = getByText('first');
    act(() => field.focus());
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(onGridKey).not.toHaveBeenCalled();
    const cell = cells()[0];
    act(() => cell.focus());
    fireEvent.keyDown(cell, { key: 'ArrowDown' });
    expect(onGridKey).toHaveBeenCalledTimes(1);
  });

  it("gives every focus inside the list to the grid's onFocus, a field's too", () => {
    const { cells, getByText, onGridFocus } = mount(createAnnotationStore(list()));
    act(() => cells()[1].focus());
    expect(onGridFocus).toHaveBeenCalledTimes(1);
    act(() => getByText('first').focus());
    expect(onGridFocus).toHaveBeenCalledTimes(2);
  });

  // As <daw-annotation-list>: a cancelled field writes nothing, so a change
  // the store got while the field had focus stays.
  it('Escape keeps a change the store got while the field had focus', () => {
    const store = createAnnotationStore(list());
    const { getByText } = mount(store);
    const field = getByText('first');
    act(() => field.focus());
    act(() => store.update((current) => [{ ...current[0], lines: ['remote'] }, current[1]]));
    act(() => {
      fireEvent.keyDown(field, { key: 'Escape' });
    });
    expect(store.getAnnotations()[0].lines).toEqual(['remote']);
  });

  it('F2 entering a row does not reach the page', () => {
    const { cells } = mount(createAnnotationStore(list()));
    const onWindowKey = vi.fn();
    window.addEventListener('keydown', onWindowKey);
    try {
      const cell = cells()[0];
      act(() => cell.focus());
      fireEvent.keyDown(cell, { key: 'F2' });
      expect(onWindowKey).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', onWindowKey);
    }
  });

  it('after an Escape, the next edit of the same field is stored', () => {
    const store = createAnnotationStore(list());
    const { cells, getByText } = mount(store);
    const field = getByText('first');
    act(() => field.focus());
    field.textContent = 'dropped';
    act(() => {
      fireEvent.keyDown(field, { key: 'Escape' });
    });
    act(() => field.focus());
    field.textContent = 'kept';
    act(() => cells()[1].focus());
    expect(store.getAnnotations()[0].lines).toEqual(['kept']);
  });

  it('ignores Enter and Escape during an IME composition (#1292)', () => {
    const store = createAnnotationStore(list());
    const { getByText } = mount(store);
    const field = getByText('first');
    act(() => field.focus());
    field.textContent = '日本語';

    let enterNotPrevented = false;
    let escapeNotPrevented = false;
    let safariEnterNotPrevented = false;
    // None reaches the page either: an app's modal would close on the Escape.
    const reachedPage: string[] = [];
    const onPageKey = (e: KeyboardEvent) => reachedPage.push(e.key);
    window.addEventListener('keydown', onPageKey);
    act(() => {
      enterNotPrevented = fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
      escapeNotPrevented = fireEvent.keyDown(field, { key: 'Escape', isComposing: true });
      safariEnterNotPrevented = fireEvent.keyDown(field, { key: 'Enter', keyCode: 229 });
    });
    window.removeEventListener('keydown', onPageKey);

    expect(reachedPage).toEqual([]);
    expect(enterNotPrevented).toBe(true);
    expect(escapeNotPrevented).toBe(true);
    expect(safariEnterNotPrevented).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(field.textContent).toBe('日本語');
    expect(store.getAnnotations()[0].lines).toEqual(['first']);
  });
});

/** The list as a provider draws it: it renders again when the store changes. */
function StoredList({ store }: { store: AnnotationStore }) {
  const annotations = useSyncExternalStore(store.subscribe, store.getAnnotations);
  return <AnnotationText annotations={annotations} editable store={store} />;
}

describe('AnnotationText: an id edit keeps the row', () => {
  const ids = (store: AnnotationStore) => store.getAnnotations().map((a) => a.id);
  const cellsOf = (container: HTMLElement) =>
    Array.from(container.querySelectorAll<HTMLElement>('[role="gridcell"]'));

  /** A store of the app's own may have no `rename`: the edit is an `update` then. */
  const withoutRename = (store: AnnotationStore): AnnotationStore => ({
    getAnnotations: store.getAnnotations,
    subscribe: store.subscribe,
    set: store.set,
    update: store.update,
  });

  it.each([
    ['a store with `rename`', (s: AnnotationStore) => s],
    ['a store without `rename`', withoutRename],
  ])('Enter gives focus to the renamed row (%s)', (_name, wrap) => {
    const store = wrap(createAnnotationStore(list()));
    const { container, getByText } = render(<StoredList store={store} />);
    const cell = cellsOf(container)[0];
    const label = getByText('a');
    act(() => label.focus());
    label.textContent = 'renamed';
    act(() => {
      fireEvent.keyDown(label, { key: 'Enter' });
    });
    expect(ids(store)).toEqual(['renamed', 'b']);
    expect(cellsOf(container)[0]).toBe(cell);
    expect(cell.dataset.annotationId).toBe('renamed');
    expect(label.textContent).toBe('renamed');
    expect(document.activeElement).toBe(cell);
  });

  it('focus that moves from the id to the text of the row stays there', () => {
    const store = createAnnotationStore(list());
    const { getByText } = render(<StoredList store={store} />);
    const label = getByText('a');
    const text = getByText('first');
    act(() => label.focus());
    label.textContent = 'renamed';
    act(() => text.focus());
    expect(ids(store)).toEqual(['renamed', 'b']);
    expect(document.activeElement).toBe(text);
    // Still entered: the next Tab goes on through the row (Firefox renders
    // nothing between the blur that renames and the focus, as here).
    expect(text.tabIndex).toBe(0);
    expect(label.tabIndex).toBe(0);
  });

  it('an id typed with spaces around it: every row stays the same row', () => {
    const store = createAnnotationStore(list());
    const { container, getByText } = render(<StoredList store={store} />);
    const rows = cellsOf(container);
    const label = getByText('a');
    act(() => label.focus());
    label.textContent = ' renamed ';
    act(() => label.blur());
    expect(ids(store)).toEqual(['renamed', 'b']);
    const after = cellsOf(container);
    expect(after[0]).toBe(rows[0]);
    expect(after[1]).toBe(rows[1]);
  });

  it('a refused id keeps the row and gives it focus after Enter', () => {
    const store = createAnnotationStore(list());
    const { container, getByText } = render(<StoredList store={store} />);
    const cell = cellsOf(container)[0];
    const label = getByText('a');
    act(() => label.focus());
    label.textContent = 'b'; // the other annotation's
    act(() => {
      fireEvent.keyDown(label, { key: 'Enter' });
    });
    // A render after the refusal: a key moved by mistake shows here.
    act(() => {
      store.update((current) => current.map((a) => ({ ...a, lines: ['changed'] })));
    });
    expect(ids(store)).toEqual(['a', 'b']);
    expect(cellsOf(container)[0]).toBe(cell);
    expect(document.activeElement).toBe(cell);
  });

  it('an id `beforeChange` stores in another form keeps the row and its focus', () => {
    const store = createAnnotationStore(list(), {
      beforeChange: (next) => next.map((a) => ({ ...a, id: a.id.toLowerCase() })),
    });
    // With the list's own keyboard hook, which moves focus when an annotation goes.
    const KeyboardList = () => {
      const annotations = useSyncExternalStore(store.subscribe, store.getAnnotations);
      const { onKeyDown, onFocus, tabStopId } = useAnnotationKeyboardControls({
        store,
        activeAnnotationId: null,
        duration: 10,
        linkEndpoints: false,
      });
      return (
        <AnnotationText
          annotations={annotations}
          editable
          store={store}
          tabStopId={tabStopId}
          gridProps={{ role: 'grid', 'aria-label': 'Annotations', onKeyDown, onFocus }}
        />
      );
    };
    const { container, getByText } = render(<KeyboardList />);
    const cell = cellsOf(container)[0];
    const label = getByText('a');
    act(() => label.focus());
    label.textContent = 'RENAMED';
    act(() => {
      fireEvent.keyDown(label, { key: 'Enter' });
    });
    expect(ids(store)).toEqual(['renamed', 'b']);
    expect(cellsOf(container)[0]).toBe(cell);
    expect(label.textContent).toBe('renamed');
    expect(document.activeElement).toBe(cell);
  });

  const lower = (a: AnnotationData) => ({ ...a, id: a.id.toLowerCase() });
  const extra: AnnotationData = { id: 'extra', start: 5, end: 6, lines: ['extra'] };
  const withExtra = (all: readonly AnnotationData[]) =>
    all.some((a) => a.id === 'extra') ? all : [...all, extra];
  const upperB = () => list().map((a) => (a.id === 'b' ? { ...a, id: 'B' } : a));

  it.each<
    [
      string,
      () => AnnotationData[],
      (n: readonly AnnotationData[]) => readonly AnnotationData[],
      string,
      string,
    ]
  >([
    ['adds an annotation', list, withExtra, 'x', 'x'],
    [
      'changes the times as well',
      list,
      (n) => n.map((a) => (a.id === 'x' ? { ...a, end: 0.5 } : a)),
      'x',
      'x',
    ],
    ['stores another form and adds one', list, (n) => withExtra(n.map(lower)), 'X', 'x'],
    ['stores another form of every id', upperB, (n) => n.map(lower), 'X', 'x'],
    [
      'refuses the id and adds one',
      list,
      (n) => withExtra(n.map((a) => (a.id === 'x' ? { ...a, id: 'a' } : a))),
      'x',
      'a',
    ],
  ])(
    'the row keeps focus when `beforeChange` %s',
    (_name, initial, beforeChange, typed, stored) => {
      const store = createAnnotationStore(initial(), { beforeChange });
      const { container, getByText } = render(<StoredList store={store} />);
      const cell = cellsOf(container)[0];
      const label = getByText('a');
      act(() => label.focus());
      label.textContent = typed;
      act(() => {
        fireEvent.keyDown(label, { key: 'Enter' });
      });
      expect(ids(store)[0]).toBe(stored);
      expect(cellsOf(container)[0]).toBe(cell);
      expect(label.textContent).toBe(stored);
      expect(document.activeElement).toBe(cell);
    }
  );

  it('a tick-based list: the edited annotation is found by its ticks', () => {
    // The seconds of a tick-based list can be the same for every annotation.
    const ticks = (id: string, startTick: number): AnnotationData => ({
      id,
      start: 0,
      end: 0,
      startTick,
      endTick: startTick + 10,
      lines: [id],
    });
    const store = createAnnotationStore([ticks('A', 0), ticks('B', 10), ticks('c', 20)], {
      beforeChange: (next) => next.map(lower),
    });
    const { container } = render(<StoredList store={store} />);
    const cell = cellsOf(container)[2];
    const label = cell.querySelector<HTMLElement>('[contenteditable="true"]')!;
    act(() => label.focus());
    label.textContent = 'XX';
    act(() => {
      fireEvent.keyDown(label, { key: 'Enter' });
    });
    expect(ids(store)).toEqual(['a', 'b', 'xx']);
    expect(cellsOf(container)[2]).toBe(cell);
    expect(document.activeElement).toBe(cell);
  });

  it('an id edit of an annotation removed before the list drew it changes nothing', () => {
    const store = createAnnotationStore(list());
    const { container, getByText } = render(<StoredList store={store} />);
    const label = getByText('a');
    act(() => label.focus());
    label.textContent = 'renamed';
    act(() => {
      store.update((current) => current.filter((a) => a.id !== 'a'));
      label.blur(); // the page still shows the row
      expect(label.textContent).toBe('a');
    });
    expect(ids(store)).toEqual(['b']);
    expect(cellsOf(container)).toHaveLength(1);
  });

  it('an annotation put in place of the edited one gets a row of its own', () => {
    const store = createAnnotationStore(list(), {
      beforeChange: (next) => [...next.filter((a) => a.id !== 'x'), extra],
    });
    const { container, getByText } = render(<StoredList store={store} />);
    const cell = cellsOf(container)[0];
    const label = getByText('a');
    act(() => label.focus());
    label.textContent = 'x';
    act(() => label.blur());
    expect(ids(store)).toEqual(['b', 'extra']);
    expect(cellsOf(container)).not.toContain(cell);
  });

  it('a row stays the same row when the one before it is removed', () => {
    const store = createAnnotationStore(list());
    const { container } = render(<StoredList store={store} />);
    const second = cellsOf(container)[1];
    act(() => store.update((current) => current.filter((a) => a.id !== 'a')));
    expect(cellsOf(container)).toHaveLength(1);
    expect(cellsOf(container)[0]).toBe(second);
  });

  it('an annotation added later under the old id gets a row of its own', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const store = createAnnotationStore(list());
    const { container, getByText } = render(<StoredList store={store} />);
    const row = cellsOf(container)[0];
    const label = getByText('a');
    act(() => label.focus());
    label.textContent = 'renamed';
    act(() => label.blur());
    act(() => {
      store.update((current) => [...current, { id: 'a', start: 2, end: 3, lines: ['third'] }]);
    });
    const cells = cellsOf(container);
    expect(cells.map((c) => c.dataset.annotationId)).toEqual(['renamed', 'b', 'a']);
    expect(cells[0]).toBe(row);
    expect(error).not.toHaveBeenCalled(); // React reports two rows with one key
    error.mockRestore();
  });
});

describe('AnnotationText: the Tab order of rows an app draws', () => {
  const Row = ({ annotation, fieldTabIndex }: RenderAnnotationItemProps) => (
    <>
      <button disabled tabIndex={fieldTabIndex}>{`previous ${annotation.id}`}</button>
      <button tabIndex={fieldTabIndex}>{`next ${annotation.id}`}</button>
    </>
  );
  const renderItem = (props: RenderAnnotationItemProps) => <Row {...props} />;

  it('F2 passes over a disabled button; only that row is in the Tab order, until focus leaves', () => {
    const store = createAnnotationStore(list());
    const { container, getByText } = render(
      <AnnotationText
        annotations={store.getAnnotations()}
        store={store}
        renderAnnotationItem={renderItem}
      />
    );
    const cell = container.querySelector<HTMLElement>('[role="gridcell"]')!;
    act(() => cell.focus());
    act(() => {
      fireEvent.keyDown(cell, { key: 'F2' });
    });
    const next = getByText('next a');
    expect(document.activeElement).toBe(next);
    expect(next.tabIndex).toBe(0);
    expect(getByText('next b').tabIndex).toBe(-1);
    act(() => next.blur());
    expect(next.tabIndex).toBe(-1);
  });

  const pressF2 = (item: (props: RenderAnnotationItemProps) => ReactNode) => {
    const store = createAnnotationStore(list());
    const { container } = render(
      <AnnotationText
        annotations={store.getAnnotations()}
        store={store}
        renderAnnotationItem={item}
      />
    );
    const cell = container.querySelector<HTMLElement>('[role="gridcell"]')!;
    act(() => cell.focus());
    let leftToThePage = false;
    act(() => {
      leftToThePage = fireEvent.keyDown(cell, { key: 'F2' });
    });
    return { cell, leftToThePage };
  };

  it.each<[string, (tabIndex: 0 | -1) => ReactNode]>([
    ['input', (tabIndex) => <input data-target="" tabIndex={tabIndex} />],
    ['checkbox', (tabIndex) => <input data-target="" type="checkbox" tabIndex={tabIndex} />],
    ['select', (tabIndex) => <select data-target="" tabIndex={tabIndex} />],
    ['textarea', (tabIndex) => <textarea data-target="" tabIndex={tabIndex} />],
    [
      'link',
      (tabIndex) => (
        <a data-target="" href="#more" tabIndex={tabIndex}>
          more
        </a>
      ),
    ],
  ])("F2 goes to a row's %s, before a later button", (_name, field) => {
    const { cell, leftToThePage } = pressF2(({ fieldTabIndex }) => (
      <>
        <input type="hidden" />
        <input disabled tabIndex={fieldTabIndex} />
        {/* Not a link: it has no href. */}
        <a tabIndex={fieldTabIndex}>plain</a>
        {field(fieldTabIndex)}
        <button tabIndex={fieldTabIndex}>later</button>
      </>
    ));
    const target = cell.querySelector<HTMLElement>('[data-target]')!;
    expect(document.activeElement).toBe(target);
    expect(target.tabIndex).toBe(0);
    expect(leftToThePage).toBe(false);
  });

  it.each<[string, ReactNode]>([
    ['no field', 'text'],
    ['only disabled ones', <input key="i" disabled />],
    ['only one that takes no focus', <input key="i" type="hidden" />],
  ])('F2 in a row with %s is left to the page', (_name, content) => {
    const { cell, leftToThePage } = pressF2(() => content);
    expect(leftToThePage).toBe(true);
    expect(document.activeElement).toBe(cell);
  });
});
