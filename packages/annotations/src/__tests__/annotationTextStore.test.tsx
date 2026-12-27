// @vitest-environment jsdom
//
// AnnotationText with a store (#867): every edit finds its row by id in the
// store's list as it is when the edit is made, and a field whose edit was not
// stored shows the stored value again.
import './jsdom-polyfills'; // must be first
import React from 'react';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createAnnotationStore } from '@waveform-playlist/core';
import type { AnnotationAction, AnnotationData, AnnotationStore } from '@waveform-playlist/core';
import { AnnotationText } from '../components/AnnotationText';

const list = (): AnnotationData[] => [
  { id: 'a', start: 0, end: 1, lines: ['first'] },
  { id: 'b', start: 1, end: 2, lines: ['second'] },
];
// Zero length at 0, given first: the store keeps it before a (in time order,
// stably), so the insert moves every row down by one (#960).
const inserted: AnnotationData = { id: 'x', start: 0, end: 0, lines: ['inserted'] };

afterEach(() => cleanup());

function renderList(
  store: AnnotationStore,
  props: Partial<React.ComponentProps<typeof AnnotationText>> = {}
) {
  return render(<AnnotationText annotations={list()} editable store={store} {...props} />);
}

describe('AnnotationText with a store', () => {
  it('a text edit lands on its annotation by id after an insert before it', () => {
    const store = createAnnotationStore(list());
    const { getByText } = renderList(store);
    const field = getByText('second');
    act(() => {
      store.update((c) => [inserted, ...c]);
      field.textContent = 'edited';
      fireEvent.blur(field);
    });
    const byId = Object.fromEntries(store.getAnnotations().map((a) => [a.id, a.lines]));
    expect(byId).toEqual({ x: ['inserted'], a: ['first'], b: ['edited'] });
  });

  it('a blur with unchanged text tells nobody', () => {
    const store = createAnnotationStore(list());
    const listener = vi.fn();
    store.subscribe(listener);
    const { getByText } = renderList(store);
    fireEvent.blur(getByText('second'));
    expect(listener).not.toHaveBeenCalled();
  });

  it('an id edit to a duplicate writes nothing and the field shows the stored id', () => {
    const store = createAnnotationStore(list());
    const before = store.getAnnotations();
    const { getByText } = renderList(store);
    const label = getByText('b');
    label.textContent = 'a';
    fireEvent.blur(label);
    expect(store.getAnnotations()).toBe(before);
    expect(label.textContent).toBe('b');
  });

  it('an empty id writes nothing and the field shows the stored id', () => {
    const store = createAnnotationStore(list());
    const before = store.getAnnotations();
    const { getByText } = renderList(store);
    const label = getByText('b');
    label.textContent = '   ';
    fireEvent.blur(label);
    expect(store.getAnnotations()).toBe(before);
    expect(label.textContent).toBe('b');
  });

  it('an id edit renames its annotation', () => {
    const store = createAnnotationStore(list());
    const { getByText } = renderList(store);
    const label = getByText('b');
    label.textContent = ' b2 ';
    fireEvent.blur(label);
    expect(store.getAnnotations().map((a) => a.id)).toEqual(['a', 'b2']);
  });

  it("an id edit is the store's rename, so subscribers hear it was one (#1083)", () => {
    const store = createAnnotationStore(list());
    const heard = vi.fn();
    store.subscribe(heard);
    const { getByText } = renderList(store);
    const label = getByText('b');
    label.textContent = 'b2';
    fireEvent.blur(label);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(heard.mock.calls[0][0].renamed).toEqual(new Map([['b', 'b2']]));
  });

  it("an id edit on a store of the app's own without rename still renames, by update", () => {
    const inner = createAnnotationStore(list());
    const own: AnnotationStore = {
      getAnnotations: () => inner.getAnnotations(),
      subscribe: (listener) => inner.subscribe(listener),
      set: (next) => inner.set(next),
      update: (fn) => inner.update(fn),
    };
    const { getByText } = renderList(own);
    const label = getByText('b');
    label.textContent = 'b2';
    fireEvent.blur(label);
    expect(inner.getAnnotations().map((a) => a.id)).toEqual(['a', 'b2']);
  });

  it('a text edit that beforeChange refuses leaves the field showing the stored text', () => {
    const store = createAnnotationStore(list(), { beforeChange: (_next, current) => current });
    const { getByText } = renderList(store);
    const field = getByText('second');
    field.textContent = 'refused';
    fireEvent.blur(field);
    expect(store.getAnnotations()[1].lines).toEqual(['second']);
    expect(field.textContent).toBe('second');
  });

  it('a control click lands on its annotation by id', () => {
    const store = createAnnotationStore(list());
    const remove: AnnotationAction = {
      text: 'del',
      title: 'Delete',
      action: (_annotation, i, annotations) => {
        annotations.splice(i, 1);
      },
    };
    const { getAllByTitle } = renderList(store, { controls: [remove] });
    const secondRowButton = getAllByTitle('Delete')[1];
    act(() => {
      store.update((c) => [inserted, ...c]);
      fireEvent.click(secondRowButton);
    });
    expect(store.getAnnotations().map((a) => a.id)).toEqual(['x', 'a']);
  });
});

describe('AnnotationText: a held Enter on a control', () => {
  it('presses it once, unless the action has `repeats`', () => {
    const action = () => {};
    const { getAllByTitle } = renderList(createAnnotationStore(list()), {
      controls: [
        { text: 'split', title: 'Split', action },
        { text: '+', title: 'Longer', action, repeats: true },
        { text: '-', title: 'Shorter', action, repeats: false },
      ],
    });
    // `true`: not prevented, so the browser clicks.
    const presses = (title: string, repeat: boolean) =>
      fireEvent.keyDown(getAllByTitle(title)[0], { key: 'Enter', repeat });
    for (const title of ['Split', 'Longer', 'Shorter']) expect(presses(title, false)).toBe(true);
    expect(presses('Split', true)).toBe(false);
    expect(presses('Longer', true)).toBe(true);
    expect(presses('Shorter', true)).toBe(false);
  });
});

describe('AnnotationText: a control whose list breaks a rule of a list (#960)', () => {
  it('changes nothing and warns, without throwing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = createAnnotationStore(list());
    const before = store.getAnnotations();
    const longer: AnnotationAction = {
      text: '+',
      title: 'Longer',
      action: (annotation) => {
        annotation.end += 1;
      },
    };
    const { getAllByTitle } = renderList(store, { controls: [longer] });
    expect(() => fireEvent.click(getAllByTitle('Longer')[0])).not.toThrow();
    expect(store.getAnnotations()).toBe(before);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(
      /^\[waveform-playlist\] annotations "a" \(.*\) and "b" \(.*\) overlap; .* The change is refused\.$/
    );
    warn.mockRestore();
  });
});

describe('AnnotationText: a control on a tick-based list (#960)', () => {
  const ticks = (): AnnotationData[] => [
    { id: 'a', start: 0, end: 1, startTick: 0, endTick: 960, lines: ['first'] },
    { id: 'b', start: 2, end: 3, startTick: 1920, endTick: 2880, lines: ['second'] },
  ];

  it('one that changes a time is refused with a warning; one that changes the text is not', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = createAnnotationStore(ticks());
    const before = store.getAnnotations();
    const shorter: AnnotationAction = {
      text: '-',
      title: 'Shorter',
      action: (annotation) => {
        annotation.end -= 0.5;
      },
    };
    const shout: AnnotationAction = {
      text: '!',
      title: 'Shout',
      action: (annotation) => {
        annotation.lines = annotation.lines.map((line) => line.toUpperCase());
      },
    };
    const { getAllByTitle } = renderList(store, {
      annotations: ticks(),
      controls: [shorter, shout],
    });
    fireEvent.click(getAllByTitle('Shorter')[0]);
    expect(store.getAnnotations()).toBe(before);
    expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([
      '[waveform-playlist] annotation "a" is tick-based, and there is no tempo to move its ticks ' +
        'by: that needs a WebAudioProvider whose engine is ready. The change is refused.',
    ]);
    fireEvent.click(getAllByTitle('Shout')[0]);
    expect(store.getAnnotations()[0].lines).toEqual(['FIRST']);
    warn.mockRestore();
  });
});

describe('AnnotationText: a control that changes the kind or only the ticks (#960)', () => {
  const tickMessage = (id: string) =>
    '[waveform-playlist] annotation "' +
    id +
    '" is tick-based, and there is no tempo to move its ticks by: that needs a WebAudioProvider ' +
    'whose engine is ready. The change is refused.';
  const run = (
    initial: AnnotationData[],
    action: AnnotationAction['action'],
    hasTempo?: () => boolean
  ) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = createAnnotationStore(initial);
    const before = store.getAnnotations();
    const control: AnnotationAction = { text: 'x', title: 'Do', action };
    const { getAllByTitle } = renderList(store, {
      annotations: initial,
      controls: [control],
      hasTempo,
    });
    fireEvent.click(getAllByTitle('Do')[0]);
    const result = {
      list: store.getAnnotations(),
      same: store.getAnnotations() === before,
      warnings: warn.mock.calls.map((c) => String(c[0])),
    };
    warn.mockRestore();
    // The next run in the test finds its own buttons.
    cleanup();
    return result;
  };
  const ticks = (): AnnotationData[] => [
    { id: 'a', start: 0, end: 1, startTick: 0, endTick: 960, lines: ['first'] },
    { id: 'b', start: 2, end: 3, startTick: 1920, endTick: 2880, lines: ['second'] },
  ];

  const toTicks: AnnotationAction['action'] = (_annotation, _index, all) => {
    all.forEach((a) => {
      a.startTick = a.start * 960;
      a.endTick = a.end * 960;
    });
  };
  const toSeconds: AnnotationAction['action'] = (_annotation, _index, all) => {
    all.forEach((a) => {
      delete a.startTick;
      delete a.endTick;
    });
  };
  const shorter: AnnotationAction['action'] = (annotation) => {
    annotation.endTick = 480;
  };
  const adds: AnnotationAction['action'] = (_annotation, _index, all) => {
    all.push({ id: 'c', start: 4, end: 5, startTick: 3840, endTick: 4800, lines: [] });
  };
  const removes: AnnotationAction['action'] = (_annotation, index, all) => {
    all.splice(index, 1);
  };

  it.each<[string, (() => boolean) | undefined]>([
    ['without `hasTempo`', undefined],
    ['when it says there is none', () => false],
  ])('%s, one that changes ticks or the kind is refused', (_, hasTempo) => {
    const refused = { same: true, warnings: [tickMessage('a')] };
    expect(run(list(), toTicks, hasTempo)).toMatchObject(refused);
    expect(run(ticks(), toSeconds, hasTempo)).toMatchObject(refused);
    expect(run(ticks(), shorter, hasTempo)).toMatchObject(refused);
  });

  it('without a tempo, one that adds or removes a tick-based annotation works', () => {
    expect(run(ticks(), adds)).toMatchObject({ list: { length: 3 }, warnings: [] });
    expect(run(ticks(), removes)).toMatchObject({ list: { length: 1 }, warnings: [] });
  });

  describe('with a tempo (#1099)', () => {
    const hasTempo = () => true;

    it('one that changes the ticks, or the kind, works', () => {
      const moved = run(ticks(), shorter, hasTempo);
      expect(moved).toMatchObject({ list: [{ endTick: 480 }, {}], warnings: [] });
      expect(run(list(), toTicks, hasTempo)).toMatchObject({
        list: [{ endTick: 960 }, { endTick: 1920 }],
        warnings: [],
      });
      const plain = run(ticks(), toSeconds, hasTempo);
      expect(plain.warnings).toEqual([]);
      expect(plain.list[0]).not.toHaveProperty('startTick');
    });

    it('one that changes only the seconds is refused, with a warning that names the ticks', () => {
      expect(
        run(ticks(), (annotation) => (annotation.end += 0.5) as unknown as void, hasTempo)
      ).toMatchObject({
        same: true,
        warnings: [
          '[waveform-playlist] annotation "a" is tick-based: its start and end follow its ' +
            'startTick and endTick; change those. The change is refused.',
        ],
      });
    });

    it('is asked at each press, of the last render', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const store = createAnnotationStore(ticks());
      const controls: AnnotationAction[] = [{ text: 'x', title: 'Do', action: shorter }];
      const props = { annotations: ticks(), editable: true, store, controls };
      const { getAllByTitle, rerender } = render(<AnnotationText {...props} />);
      fireEvent.click(getAllByTitle('Do')[0]);
      expect(store.getAnnotations()[0].endTick).toBe(960);
      let isThere = false;
      rerender(<AnnotationText {...props} hasTempo={() => isThere} />);
      isThere = true;
      fireEvent.click(getAllByTitle('Do')[0]);
      expect(store.getAnnotations()[0].endTick).toBe(480);
      warn.mockRestore();
    });
  });
});

describe('AnnotationText with nowhere to write', () => {
  it('draws no editable field and no control, whatever editable says', () => {
    const control: AnnotationAction = { text: 'go', title: 'Go', action: vi.fn() };
    const { container, queryAllByTitle } = render(
      <AnnotationText annotations={list()} editable controls={[control]} />
    );
    expect(container.querySelectorAll('[contenteditable="true"]').length).toBe(0);
    expect(queryAllByTitle('Go').length).toBe(0);
  });
});
