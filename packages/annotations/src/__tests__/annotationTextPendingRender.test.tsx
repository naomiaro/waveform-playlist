// @vitest-environment jsdom
//
// An edit belongs to the annotation its row shows. A render that is not on the
// screen yet (a transition that a child holds open by suspending) can have the
// annotations in another order, without one of them, or from another store.
import './jsdom-polyfills'; // must be first
import React, { startTransition, use, useState } from 'react';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { createAnnotationStore } from '@waveform-playlist/core';
import type {
  AnnotationAction,
  AnnotationActionOptions,
  AnnotationData,
  AnnotationStore,
} from '@waveform-playlist/core';
import { AnnotationList } from '@waveform-playlist/browser';
import { MediaElementProvider } from '@waveform-playlist/browser/media-element';
import { AnnotationText } from '../components/AnnotationText';
import { AnnotationProvider } from '../AnnotationProvider';

const at = (id: string, start: number): AnnotationData => ({
  id,
  start,
  end: start + 1,
  lines: [`text ${id}`],
});
const list = () => [at('a', 0), at('b', 1), at('c', 2)];
const linesOf = (store: AnnotationStore) =>
  store.getAnnotations().map((a) => [a.id, a.lines.join()]);

const mark: AnnotationAction = {
  title: 'Mark',
  text: 'Mark',
  // An action changes the copy it gets.
  action: (annotation) => {
    annotation.lines = ['marked'];
  },
};

// One pair of peaks: the list draws none.
const PEAKS = {
  sample_rate: 48000,
  scale: 480,
  length: 1,
  bits: 8,
  duration: 0.01,
  channels: 1,
  channel: () => ({ min_array: () => Int8Array.of(-10), max_array: () => Int8Array.of(10) }),
} as unknown as React.ComponentProps<typeof MediaElementProvider>['track']['waveformData'];

const never = new Promise<void>(() => {});
const Unfinished = () => {
  use(never);
  return null;
};

/** `draw(false)` on the screen, and `draw(true)` in a render that does not finish. */
function mountPending(draw: (isComing: boolean) => React.ReactNode) {
  let change!: () => void;
  let hasRendered = false;
  // After the list, so the list has rendered when this suspends.
  const Holder = ({ isComing }: { isComing: boolean }) => {
    hasRendered ||= isComing;
    return isComing ? <Unfinished /> : null;
  };
  const View = () => {
    const [isComing, setIsComing] = useState(false);
    change = () => setIsComing(true);
    return (
      <>
        {draw(isComing)}
        <Holder isComing={isComing} />
      </>
    );
  };
  const view = render(<View />);
  act(() => startTransition(change));
  expect(hasRendered).toBe(true);
  return view;
}

type View = ReturnType<typeof render>;
const typeInto = (field: HTMLElement, text: string) => {
  field.textContent = text;
  fireEvent.blur(field);
};
const pressMark = (view: View) => fireEvent.click(view.getAllByTitle('Mark')[1]);
const editText = (view: View) => typeInto(view.getByText('text b'), 'typed');
const editId = (view: View) => typeInto(view.getByText('b'), 'z');

/** Each edit is made on the second row, which shows b. */
const EDITS = [
  ['an action button', pressMark, ['b', 'marked']],
  ['a text edit', editText, ['b', 'typed']],
  ['an id edit', editId, ['z', 'text b']],
] as const;
const others = [
  ['a', 'text a'],
  ['c', 'text c'],
];

afterEach(() => cleanup());

describe.each([
  ['another order', [at('b', 1), at('c', 2), at('a', 0)]],
  ['one annotation less', [at('a', 0), at('c', 2)]],
  ['only the first', [at('a', 0)]],
])('AnnotationText while a render with %s is unfinished', (_, coming) => {
  it.each(EDITS)('%s changes the annotation of its row', (_name, edit, changed) => {
    const store = createAnnotationStore(list());
    const shown = list();
    const view = mountPending((isComing) => (
      <AnnotationText
        annotations={isComing ? coming : shown}
        editable
        controls={[mark]}
        store={store}
      />
    ));
    edit(view);
    expect(linesOf(store)).toEqual([others[0], changed, others[1]]);
  });
});

it('an action gets the options on the screen, not those of an unfinished render', () => {
  const got: AnnotationActionOptions[] = [];
  const read: AnnotationAction = {
    ...mark,
    action: (_annotation, _index, _annotations, options) => {
      got.push(options);
    },
  };
  const store = createAnnotationStore(list());
  const shown = list();
  const view = mountPending((isComing) => (
    <AnnotationText
      annotations={shown}
      editable
      controls={[read]}
      annotationListConfig={{ linkEndpoints: isComing }}
      store={store}
    />
  ));
  pressMark(view);
  expect(got).toEqual([{ linkEndpoints: false }]);
});

describe("the provider's list while a render with another store is unfinished", () => {
  it.each(EDITS)('%s changes the annotation of its row', (_name, edit, changed) => {
    const store = createAnnotationStore(list());
    const coming = createAnnotationStore([at('b', 0), at('c', 1), at('a', 2)]);
    const before = coming.getAnnotations();
    const actions = [mark];
    const view = mountPending((isComing) => (
      <MediaElementProvider
        track={{ source: 'x.mp3', name: 'x', waveformData: PEAKS }}
        annotationStore={isComing ? coming : store}
        annotationList={{ editable: true }}
      >
        <AnnotationProvider>
          <AnnotationList actions={actions} />
        </AnnotationProvider>
      </MediaElementProvider>
    ));
    edit(view);
    expect(linesOf(store)).toEqual([others[0], changed, others[1]]);
    expect(coming.getAnnotations()).toBe(before);
  });
});
