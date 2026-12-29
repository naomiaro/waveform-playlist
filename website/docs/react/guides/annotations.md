---
sidebar_position: 6
description: 'Create time-synced audio annotations with drag editing, keyboard navigation, and JSON export'
---

# Annotations

Annotations are time ranges with text: a transcript, chapters, markers. An annotation store owns them: your app makes it and gives it to the provider, which shows what the store holds; a row of boxes under the waveform and a text list draw them. The same store and the same components work under `WebAudioProvider` and `MediaElementProvider`.

## Installation

The components that draw annotations are in a package of their own:

```bash npm2yarn
npm install @waveform-playlist/annotations
```

## Quick Start

Make an annotation store with `useCreateAnnotationStore`, pass it to the provider's `annotationStore` prop, and render `AnnotationProvider` above the view. `<Waveform />` then draws the row of annotation boxes and, below the view, the annotation text list.

```tsx
import { useCreateAnnotationStore } from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  Waveform,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { AnnotationProvider } from '@waveform-playlist/annotations';
import { audioTrack } from '@waveform-playlist/core';

function AnnotatedPlaylist() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/podcast.mp3', name: 'Podcast' }),
  ]);

  const annotationStore = useCreateAnnotationStore(() => [
    { id: '1', start: 0, end: 5, lines: ['Introduction'] },
    { id: '2', start: 5, end: 15, lines: ['Topic Overview'] },
    { id: '3', start: 15, end: 30, lines: ['Main Discussion'] },
  ]);

  return (
    <WebAudioProvider
      arrangement={arrangement}
      createAdapter={createAdapter}
      annotationStore={annotationStore}
      annotationList={{ editable: true }}
    >
      <AnnotationProvider>
        <Waveform />
      </AnnotationProvider>
    </WebAudioProvider>
  );
}
```

`AnnotationProvider` hands the components of `@waveform-playlist/annotations` to the browser package. It can be above or below the playlist provider. Without it:

- the row of boxes draws nothing, without a warning;
- the text list draws nothing and, in a development build, writes one warning to the console;
- the three checkboxes and the download button (below) still work: they read the playlist provider, not `AnnotationProvider`.

The store still holds the annotations and `useAnnotations()` still returns them.

`start` and `end` must be finite numbers (seconds), no two annotations may have the same `id`, and the list follows the rules in [What a List Must Be](#what-a-list-must-be) (times from 0 to less than 2^22 seconds, no overlaps, none ending before it starts, one kind). The store checks every list it is given, in every build, and throws a `TypeError` for one that breaks a rule (see [What the store refuses](#what-the-store-refuses)). Convert Aeneas fragments with [`parseAeneas`](#aeneas-format) first.

The store keeps the list in time order: `getAnnotations()` returns it sorted by start (by `startBeat` in a beat-based list), whatever order it was given in.

## Annotation Structure

```typescript
interface AnnotationData {
  id: string; // Unique identifier
  start: number; // Start time in seconds
  end: number; // End time in seconds
  lines: string[]; // Text content as array of lines
  language?: string; // Optional language code (e.g., 'en', 'es')
  startBeat?: number; // Optional musical position, in quarter notes from 0
  endBeat?: number;
}
```

### What a List Must Be

| Rule                                                                                                                                                                                                                                                                                                                                                | Checked by the store                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Every `start` and `end` is a finite number (seconds); a `startBeat` or `endBeat` that is given is a finite number.                                                                                                                                                                                                                                  | Yes: a `TypeError` (see [What the Store Refuses](#what-the-store-refuses)) |
| Every `start` and `end` is from 0 to less than 2^22 seconds (4,194,304 s, about 48 days; core's `CLIP_TIME_LIMIT_SECONDS`, the limit of a clip's times), judged on the clip-time grid as a clip's times are (a time a hair below the limit that rounds to it is refused); a `startBeat` or `endBeat` that is given is 0 or more and less than 2^32. | Yes: a `TypeError`                                                         |
| No two annotations have the same `id`.                                                                                                                                                                                                                                                                                                              | Yes: a `TypeError`                                                         |
| The annotations are all beat-based (both `startBeat` and `endBeat` set) or all seconds-based. One beat alone is seconds-based.                                                                                                                                                                                                                      | Yes: a `TypeError`                                                         |
| No annotation ends before it starts (a start equal to its end is allowed).                                                                                                                                                                                                                                                                          | Yes: a `TypeError`                                                         |
| No two annotations overlap. They may touch: one's `end` equal to the next one's `start`.                                                                                                                                                                                                                                                            | Yes: a `TypeError`                                                         |

A beat-based list is judged by its beats, on a grid of 322,560 places to the beat (the React editor draws and plays an annotation by its `start` and `end`, which follow the beats: see [Beat-Based Annotations and the Tempo](#beat-based-annotations-and-the-tempo)); a seconds-based list is judged on the clip-time grid, so annotations laid end to end in decimal seconds (an end of `0.1 + 0.2`, the next start `0.3`) touch. Order is not a rule: the store sorts each list it is given by start (by `startBeat` in a beat-based list), and annotations that start together by their end, so a zero-length annotation comes before the one that starts where it is (the boundary math takes an annotation's neighbours from its place in the list); annotations equal in both keep the given order. An annotation may be shorter than the 0.1 s minimum of an edge drag (loaded that way).

A beat-based list is edited in beats, a seconds-based one in seconds: an edge drag and a boundary key keep the kind of the list. An action button may change it, for the whole list at once. Editing beats needs a tempo: see [Editing a Beat-Based List](#editing-a-beat-based-list).

### Beat-Based Annotations and the Tempo

An annotation with both `startBeat` and `endBeat` stays on its beats. A beat is a quarter note, counted from 0, in every time signature. Under `WebAudioProvider` its `start` and `end` are worked out from the beats at the tempos of the arrangement (`arrangement.musicalTime`), with or without an engine, and written to your store: when the provider mounts, when the tempo changes and when the store changes. `<daw-editor>` does the same, and so does `MediaElementProvider` at the tempos of its prop [`musicalTime`](/docs/react/api/providers/media-element-provider#musicaltime).

```tsx
const annotationStore = useCreateAnnotationStore(() => [
  // Beats 4 to 5: 2 to 2.5 s at 120 bpm
  { id: 'verse', start: 2, end: 2.5, startBeat: 4, endBeat: 5, lines: ['Verse'] },
]);

// Later. Not while it plays: that throws
arrangement.setMusicalTime({ ...arrangement.musicalTime, tempos: [{ beat: 0, bpm: 140 }] });
annotationStore.getAnnotations()[0].start; // about 1.71
```

- It is one change of the store for all of them, and none when nothing differs. Your subscribers are told, and `beforeChange` is asked, as for every change. A rule that returns `current` for it leaves the old seconds, and is asked again at the next change of the store or the tempo. A lock against the user's edits should let it through: the ids, the beats and the text are the same, as in the [upgrade guide's sample](/docs/react/upgrading#beat-based-annotations-stay-on-their-beats-when-the-tempo-changes).
- A rule that adjusts the seconds (rounds them, say) is asked once more after each change, by each provider the store is given to; your subscribers are told only if the seconds differ. One that also changes the beats on every call is stopped after 10 writes, with one warning.
- Give every provider that shares a store the same store object, not a copy or a wrapper of it. The providers know by the object that they share one: with two wrappers at different tempos, each corrects the other's seconds until the stop after 10 writes.
- An annotation whose beats give a time the store refuses keeps its seconds, with one warning.
- A change of the tempo ends an edge drag that is in progress, and the edges go back to where they were before it.
- A seconds-based annotation stays on its seconds. `MediaElementProvider` without a `musicalTime` has no tempo, and leaves both kinds as they are.
- When your app changes only the seconds of a beat-based annotation, they are put back, with one warning per annotation. Set `startBeat` and `endBeat`. The warning also comes when an app puts back an older list after a tempo change (its seconds are those of the old tempo), and when a `beforeChange` rounds the beats of a change and leaves its seconds: the list is right in both cases.

### Editing a Beat-Based List

Under `WebAudioProvider`, and under `MediaElementProvider` with a `musicalTime`, dragging an edge and the boundary keys move `startBeat` and `endBeat`, as in `<daw-editor>`, also before the engine is ready. An edge lands where you put it, and the seconds follow.

- **The tempo is the arrangement's** (`arrangement.musicalTime`), or that of the prop `musicalTime`, with every tempo in it.
- **A boundary key** moves an edge by 10 ms at the tempo there.
- **An annotation is a 128th note long at the least** (in a seconds-based list, 0.1 s).
- **A musical [`snap`](/docs/react/guides/beats-and-bars#snap-to-grid)** (`'beat'`, `'1/16'`) snaps to the beats of the song, as the ruler draws them and as a clip snaps, also where the tempo changes. A time value (`'second'`), and a snap function of your own, work on the seconds: the edge lands at that time.

`MediaElementProvider` without a `musicalTime`, or with one that cannot be a song's, has no tempo, so the change is refused there. Nothing changes, and the console says:

```text
[waveform-playlist] annotation "verse" is beat-based, and there is no tempo to move its beats by: that needs a WebAudioProvider, or a MediaElementProvider with a musicalTime. The change is refused.
```

Text and id edits, and adding or removing an annotation, work without a tempo. For buttons that change beats, see [Action Buttons](#action-buttons).

The library's own edits stop at a neighbour, or carry it with linked endpoints: an edge drag and the boundary keys. An edit of the library whose list would still break a rule (Escape putting an edge back where your app added an annotation during the drag, an action button whose action makes two annotations overlap) changes nothing and writes a console warning that names the rule, in every build, once per drag:

```text
[waveform-playlist] annotations "x" (3–3.4) and "c" (3–4) overlap; annotations may touch but not overlap. The change is refused.
```

Your own edits can do the same with `updateAnnotationsIfValid(store, fn)` from `@waveform-playlist/core`: one `update`, unless the list `fn` returns breaks a rule. Then nothing changes and it returns the rule broken (an `AnnotationProblem`; `annotationProblemMessage(problem)` is the sentence above without the prefix and without " The change is refused."); otherwise `null`. A list of the wrong shape (a `start` that is not a number, two annotations with one id) still throws, checked before the rules.

**Check your annotations where they come from.** Data from a file, a server or a tool that generates it reaches the store through the initial list, `set` or `update`, which throw a `TypeError` on a list that breaks a rule. Check it where you load it, before it gets there, so the store never sees an overlap and your app can say which annotation is wrong. `annotationEntryProblem(held, annotation)` from `@waveform-playlist/core` is the store's own rule for one annotation against a valid list, so checking each annotation against the ones before it finds the first problem of a whole list, in any order (it names the first problem in the list's order, which can be another pair than the store's message names):

```ts
import { annotationEntryProblem, annotationProblemMessage } from '@waveform-playlist/core';
import type { AnnotationData } from '@waveform-playlist/core';

function firstAnnotationProblem(list: readonly AnnotationData[]): string | null {
  const held: AnnotationData[] = [];
  for (const annotation of list) {
    const problem = annotationEntryProblem(held, annotation);
    if (problem) return annotationProblemMessage(problem);
    held.push(annotation);
  }
  return null;
}
```

It checks the rules of a list (times in range, one kind, no annotation ending before it starts, no overlap), not the shape: times that are not numbers and two annotations with one id are the store's `TypeError` still.

## The Annotation Store

The store is the one place the annotations are kept. The provider, the boxes, the list, the keyboard shortcuts and your own components all read it, and every change, yours or the library's, is a call to one of its methods. Nothing keeps a copy that it writes back, so two changes made in the same tick both land, whoever makes them.

```typescript
interface AnnotationStore {
  /** The current annotations. The same array until a change. Never write to it. */
  getAnnotations(): readonly AnnotationData[];
  /** Be told after every change; `change.renamed` lists the ids `rename` changed. */
  subscribe(listener: (change?: AnnotationStoreChange) => void): () => void;
  /** Replace the annotations. */
  set(annotations: readonly AnnotationData[]): void;
  /** Change the annotations: `fn` gets the current array and returns the next. */
  update(fn: (current: readonly AnnotationData[]) => readonly AnnotationData[]): void;
  /** Give an annotation a new id, and say it was a rename (the selection follows it). */
  rename?(from: string, to: string): void;
}

interface AnnotationStoreChange {
  /** Old id to new id, for each annotation `rename` gave a new id; empty for `set` and `update`. */
  readonly renamed: ReadonlyMap<string, string>;
}
```

Rename an annotation with `rename(from, to)`, not with `set` or `update`: a new id in a list is a removal and an add to everything that follows an annotation by its id, and the selection is cleared. The stores made by `useCreateAnnotationStore` and `createAnnotationStore` have `rename`; a store of your own may leave it out.

The type is exported by `@waveform-playlist/core`.

### Making One

In a React component, `useCreateAnnotationStore(init?, options?)` from `@waveform-playlist/browser` makes one store per component instance and returns the same store on every render. `init` is read once, on the first render; a list it returns that the store refuses throws out of the render, to the nearest error boundary above the component. The store holds what `init` returns, or nothing when there is no `init`.

Outside React, or for a store that lives in a module of your own, `createAnnotationStore(initial?, options?)` from `@waveform-playlist/core` does the same; it throws a `TypeError` for an initial list it refuses.

### Reading It

`useStoredAnnotations(store)` returns the store's list and re-renders the component when it changes. It takes the store as its argument, so it works above the provider as well as below it. Below the provider, `useAnnotations().annotations` is the same list.

```tsx
import { useStoredAnnotations } from '@waveform-playlist/browser';
import type { AnnotationStore } from '@waveform-playlist/core';

function AnnotationCount({ store }: { store: AnnotationStore }) {
  const annotations = useStoredAnnotations(store);
  return <span>{annotations.length} annotations</span>;
}
```

The list is the same array until the annotations change. Never write to it: it is typed `readonly AnnotationData[]`, and in a development build the array, each annotation and each annotation's `lines` are frozen. A development build here is one where `process.env.NODE_ENV` is anything but `'production'` (what a bundler's dev server gives; an unset `NODE_ENV` counts too); a page that loads the module with no bundler and no `process` freezes nothing. On a frozen list `annotations.sort(…)` or `.push(…)` throws a `TypeError` in any code, and an assignment (`annotation.end = 4`) throws in strict code, which includes every module (in sloppy-mode script it is silently ignored). In a production build nothing is frozen, and such a write changes the list every reader shares. Copy first: `[...annotations].sort((a, b) => a.start - b.start)`.

### Changing It

`set(list)` replaces the annotations; `update(fn)` calls `fn` with the current list and stores what it returns; `rename(from, to)` gives one annotation a new id (see above). All three apply before they return: the next `getAnnotations()`, and the `current` of the next `update`, already hold the change. An `update` whose `fn` returns `current` itself changes nothing and tells nobody.

```tsx
import { createAnnotationId } from '@waveform-playlist/core';

// Load a file
annotationStore.set(fragments.map(parseAeneas));

// Add one at the end
annotationStore.update((current) => [
  ...current,
  { id: createAnnotationId(), start: 12, end: 14, lines: ['New annotation'] },
]);

// Remove one
annotationStore.update((current) => current.filter((a) => a.id !== id));
```

Below the provider, `usePlaybackControls().annotationStore` is the store passed to the provider (`undefined` without one), for a component deep in the tree:

```tsx
import { usePlaybackControls, usePlaybackRefs } from '@waveform-playlist/browser';
import { createAnnotationId } from '@waveform-playlist/core';

function AddAtCursorButton() {
  const { annotationStore } = usePlaybackControls();
  // What is drawn and heard; `currentTimeRef` runs ahead on Tone.js: 0.1 s plus the output latency
  const { visualTimeRef } = usePlaybackRefs();
  return (
    <button
      type="button"
      disabled={!annotationStore}
      onClick={() => {
        const start = visualTimeRef.current;
        annotationStore?.update((current) => [
          ...current,
          { id: createAnnotationId(), start, end: start + 2, lines: [''] },
        ]);
      }}
    >
      Add annotation
    </button>
  );
}
```

### Saving the Annotations

The store tells its subscribers after every change. To save the annotations, subscribe to it, or read it with `useStoredAnnotations` and save from an effect:

```tsx
const annotations = useStoredAnnotations(annotationStore);
useEffect(() => {
  localStorage.setItem('annotations', JSON.stringify(annotations));
}, [annotations]);

// or, outside a component
const unsubscribe = annotationStore.subscribe(() => {
  save(annotationStore.getAnnotations());
});
```

A subscriber that throws is reported with a console warning; the other subscribers are still told.

### Your Rules for Every Change: `beforeChange`

`beforeChange(next, current)` is called for every `set`, `update` and `rename`, the library's included (an edge release, a boundary key, a text or action-button edit in the list, its id edit, which is a `rename`, and the seconds of [beat-based annotations](#beat-based-annotations-and-the-tempo) after a tempo change). A rule that refuses a rename refuses it whole; one that returns a list without the new id in place of the old is not reported as a rename: the selection is cleared if the list no longer holds the old id, and stays if it does. It gets the proposed list and the current one, and returns the list to store:

- `next` stores the change;
- `current` refuses it: nothing changes and no subscriber is told;
- another list adjusts it: that list is stored (and checked as any other list).

When you return another list and it has the same content as the current one, nothing changes: the store keeps the array it has and tells nobody. So an undo you build from the notifications gets no empty step from a rule that rounds, or that puts a locked annotation back. When you return `next` itself, the change is stored and told, as without a rule. The content is the same when the same annotations are in the same order and every field has the same value, your own fields included; the `lines` are compared by their text. An object or an array in a field of your own is compared by identity: to change one, replace it with a new one. The store does not see a change made inside it.

It is not called for the initial list, nor when the proposed list is the current array itself (an `update` that returns `current`). Nor is it called for a list that fails the store's checks: those run first and throw (see [What the Store Refuses](#what-the-store-refuses)), so a rule cannot repair an invalid list.

```tsx
// Refuse an edit that leaves an annotation without text
const annotationStore = useCreateAnnotationStore(() => initialAnnotations, {
  beforeChange: (next, current) =>
    next.some((a) => a.lines.join('').trim() === '') ? current : next,
});
```

```tsx
// Keep every annotation inside the first 60 seconds
const LIMIT = 60;

const annotationStore = useCreateAnnotationStore(() => initialAnnotations, {
  beforeChange: (next) =>
    next.some((a) => a.end > LIMIT)
      ? next.map((a) =>
          a.end > LIMIT ? { ...a, start: Math.min(a.start, LIMIT - 0.1), end: LIMIT } : a
        )
      : next,
});
```

What the user sees when a change is refused or adjusted: an edge released where the rule refuses it goes back to where the store has it, a refused boundary key does nothing, and a text or id field whose edit was not stored shows the stored value again. With the built-in boxes (which use the provider's preview) the boxes show a dragged edge where the pointer is, and the rule applies once, on release. A row of boxes of your own that calls `useAnnotationDragHandlers` without `preview` writes every move with `update`, so the rule applies to each move.

`useCreateAnnotationStore` follows `beforeChange`: the store calls the function passed on the most recent committed render, so a rule that reads your component's state sees its current value. `createAnnotationStore` keeps the function it was given.

Return `current` to refuse; do not throw. A throw from `beforeChange` reaches the caller of `set` or `update`, and the store keeps its value.

### What the Store Refuses

Every list the store is given (the initial list, `set`, what `update`'s function returns, what `beforeChange` returns) is put in time order and checked against the rules in [What a List Must Be](#what-a-list-must-be). A list that breaks one throws a `TypeError` from the call, and the store keeps its value. `beforeChange` gets the proposed list already in time order and checked:

```text
[waveform-playlist] Invalid annotations: annotation "f001" needs numeric start and end (got string and string). Parse text formats first, e.g. parseAeneas() from @waveform-playlist/annotations.
[waveform-playlist] Invalid annotations: annotation "f001" has a startBeat or endBeat that is not a number.
[waveform-playlist] Invalid annotations: two annotations have the id "3".
[waveform-playlist] Invalid annotations: annotation "a" has a start of -1; an annotation's times must be from 0 to less than 4194304 seconds (2^22, about 48 days).
[waveform-playlist] Invalid annotations: annotation "b" is seconds-based and "a" is beat-based; the annotations of a list are all beat-based (startBeat and endBeat) or all seconds-based.
[waveform-playlist] Invalid annotations: annotation "b" ends before it starts (2–1.5).
[waveform-playlist] Invalid annotations: annotations "a" (0–1.5) and "b" (1–2) overlap; annotations may touch but not overlap.
```

The id field of the annotation list writes nothing for a duplicate id and shows the stored id again (see [AnnotationList](#annotationlist)).

### Changes During an Edge Drag

While an edge is dragged, the boxes and the list show the store's current list with the drag's moves on top. A change made elsewhere during the drag (a live feed that adds annotations, a text edit, a `set`) is drawn at once, and each move of the pointer is worked out over that current list: a neighbour your app moved during the drag stops the edge, or is carried by it, from where it is now (Escape and the release leave it where your app put it), and with `linkEndpoints` on an edge dragged into a neighbour still carries it along (see [Linked Endpoints](#linked-endpoints)).

The drag keeps the bounds (`start` and `end`; in a beat-based list `startBeat` and `endBeat`, and the seconds follow) of every annotation it has touched, the dragged one and each neighbour it moved, also one moved back to where it was. On release it writes those bounds, found by id in the store's list as it is then; nothing else is written, so an annotation added during the drag stays, and so does any other edit made elsewhere.

A write of the drag whose list would break a rule changes nothing and warns (see [What a List Must Be](#what-a-list-must-be)): Escape without `preview`, when your app added an annotation where an edge was, and a release with `preview`, when your app added an annotation under the drag's bounds after the last move. A move is worked out over the current list, so it keeps the rules; a neighbour the drag carried and your app then moved is left where your app put it. A drag warns once, however many of its writes are refused.

**The drag ends when your app changes the times of the dragged annotation** (`start`, `end`, `startBeat` or `endBeat`), and what your app wrote stays: no release or Escape writes over it. The other edges the drag had moved go back to where they were (without `preview`, in one more write of the store just after your app's). During a drag without `preview` the moves are in the store, so your app's times may cover the neighbour's old place; the neighbour then stays where the drag had it. With `preview` the store still has the neighbour at that place, and a write over it throws the store's `TypeError`. What `beforeChange` makes of a move is not such a change, and neither is one to another annotation or to a text. Another annotation that your app renames with the store's `rename` stays in the drag under its new id; one it removes is let go, and no release or Escape brings it back. A rename made with `set` or `update` is a removal and an add.

The drag also ends, its preview cleared, when the dragged annotation is removed from the store (a "clear all" included). A neighbour it had moved goes back to where it was, also without `preview`: there it is one more write of the store, just after your app's removal and before the next paint. An edge of the neighbour that your app has moved since stays where your app put it.

The drag also ends, its preview cleared, when the provider is given another store, or when the component that drags unmounts. Without `preview` the moves already written go back. A change of the tempo (the arrangement's, or the `musicalTime` of `MediaElementProvider`) and, under `WebAudioProvider`, an engine that leaves (a new `createAdapter`, the provider unmounting) cancel the drag instead, and the edges go back. So does, under both providers, a `rename` of the dragged annotation.

**A zoom cancels the drag too**, and so do the `editable` option switched off and a release while the page hides the box (`display: none` on it or around it): as for a held clip, every edge the drag moved goes back, nothing is stored at the release, and the edge moves again from the next press. Under `WebAudioProvider` this holds as well when the edge is let go before the new zoom is drawn. A boundary key is one complete change at each press or repeat, so a zoom between two repeats takes nothing back; with `editable` off the next repeat does nothing.

## Provider Configuration

### `annotationStore` Prop

Both providers take the same prop, an `AnnotationStore`. The provider publishes what the store holds (`useAnnotations()`) and keeps no copy; `WebAudioProvider`, and `MediaElementProvider` with a `musicalTime`, write the seconds of [beat-based annotations](#beat-based-annotations-and-the-tempo) to it when the tempo changes. Without it there are no annotations: `useAnnotations().annotations` is `[]`, the boxes and the list draw nothing, and the drag, the boundary keys and the list's edits have nothing to write to.

### `annotationList` Prop

Both providers take the same prop (type `AnnotationListProp`), which holds the three annotation options and the keys of the annotation actions. The annotations are not here: they are the store's.

```typescript
interface AnnotationListProp {
  editable?: boolean; // Annotations can be edited (text, ids, edges). Default: false
  linkEndpoints?: boolean; // A dragged edge takes the edge it touches along. Default: false
  isContinuousPlay?: boolean; // Playback runs on past the end of an annotation. Default: false
  shortcuts?: AnnotationShortcutMap | null; // Other keys for the annotation actions (see Keyboard)
}
```

`shortcuts` is not an option with a setter: it is read from the prop on every render (compared by its content, so an object written inline changes nothing), and published as `useAnnotationOptions().shortcuts` (`null` when left out). See [Keyboard](#keyboard).

The three options are provider state that follows the prop. Each starts from its field (a field left out is `false`). When the value of a field changes, the option takes the new value. Between two changes of the prop, a setter or one of the checkboxes changes the option; the prop is not told, and its next change wins for the field that changed. So you can do either of these:

- keep the options in your own state and pass them in `annotationList`;
- pass starting values (or nothing) and let the user change the options with the [checkboxes](#option-checkboxes).

### Reading and Setting the Options

```tsx
import { useAnnotationOptions, usePlaybackControls } from '@waveform-playlist/browser';

const { editable, linkEndpoints, continuousPlay, shortcuts } = useAnnotationOptions();
const { setAnnotationsEditable, setLinkEndpoints, setContinuousPlay } = usePlaybackControls();
```

Both hooks work under both providers. `useAnnotations()` returns `{ annotations }`, the store's list (read-only), and `useActiveAnnotation()` returns `{ activeAnnotationId, playingAnnotationId }` (see [The Selected Annotation and the Playing One](#the-selected-annotation-and-the-playing-one)).

What each option does:

| Option           | On                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `editable`       | The boxes show a handle on each edge, and an edge can be dragged; the boundary keys (`[` `]` `{` `}`) move the selected annotation's edges. In the list, the text and the id of a row can be edited in place, and the `actions` buttons are shown.                                                                                                                                                                                                                                                    |
| `linkEndpoints`  | See [Linked Endpoints](#linked-endpoints) for the edge drag. The boundary keys read it too, and follow the same rules as a drag (the multitrack timeline has no end, so they stop an end only at the last time below 2^22 seconds, the limit of an annotation's times; under `MediaElementProvider` an end stops at the end of the audio): with it on, a nudged edge moves the touching edge of the neighbour with it, and stops at a neighbour it does not touch. It is also handed to list actions. |
| `continuousPlay` | A clicked annotation plays from its start and playback runs on. Off: playback ends where the annotation ends. The option is about a play of an annotation only (a click on its box or row, Enter, `playAnnotation`): a play started any other way is never cut at an annotation's end.                                                                                                                                                                                                                |

### The Selected Annotation and the Playing One

These are two values, read with `useActiveAnnotation()` under either provider:

```tsx
import { useActiveAnnotation } from '@waveform-playlist/browser';

const { activeAnnotationId, playingAnnotationId } = useActiveAnnotation();
```

- **`activeAnnotationId` is the selection.** The user writes it (a click on a box or a list row, the keys of the boxes and the list) and so does your code (`setActiveAnnotationId(id)` from `usePlaybackControls()`). Playback never changes it. Stop, playback ending by itself (the end of a range; under `MediaElementProvider` the end of the audio), `seekTo` and `setSelection` leave it as it is. Under `MediaElementProvider`, new audio (another `source` or `waveformData`) sets it to `null`. It always names an annotation the store holds: it becomes `null` when that annotation leaves the store, follows it through the store's `rename`, and an id given to `setActiveAnnotationId` that the store does not hold (judged when the provider renders, so the same batch as the `set` that adds it is fine) is ignored, as if the call had not been made.
- **`playingAnnotationId` is the annotation the playhead is in while playing** (`start <= time < end`). It is `null` in a gap between annotations, on pause it is the annotation the cursor is in, and it is `null` once playback stops (Stop, playback ending by itself, under `MediaElementProvider` a player replaced during playback, and under `WebAudioProvider` a start that throws or an engine that cannot be rebuilt during playback). There is no setter. While paused it follows the cursor: a seek, a selection or an edit of the annotations moves it. A cursor moved while playback is stopped marks nothing.

The boxes and the list draw both. The selected box and row have the active look. The playing box and the cell of the playing row have `aria-current="true"` and, when they are not also the selected ones, a lighter look of their own; a box or row that is both shows the selected look. The colours are theme keys, see [Styling Annotations](#styling-annotations).

With continuous play off, a play ends at an annotation's end only when it is a play of that annotation: a click on its box or row, Enter on its box or row, or `playAnnotation(annotation)`. The Play button, Space, `play()`, `play(start)` and `play(start, duration)` are not cut at an annotation's end, whether or not an annotation is selected. A play of an annotation that is paused and resumed from the cursor (the Play button, Space, `play()`) is still that play: with continuous play off it ends at the annotation's end, and the cursor returns to where the play of the annotation began. A play from another position (`play(start)`) or with a length of its own (`play(start, duration)`) is a plain play, and so is a resume made with continuous play on. The end is the one the annotation has at the time: moved during the play (an edge drag at its release, a boundary key, a linked neighbour, an undo), playback stops at the new end, and at once when the new end is at the playhead or behind it. An annotation removed during its play keeps its last end for that play. Under `WebAudioProvider`, a play while a take runs (the start of a recording's overdub) is plain too, and a click or Enter on an annotation, or `playAnnotation()`, does nothing then: the playhead stays with the take. With a range highlighted (and looping off) the Play button and Space play the range instead, which is a plain play.

A Stop, a `seekTo` or a `setSelection` ends the play of the annotation, also while it is paused: what plays after it is a plain play. Continuous play switched on while the play is running takes the annotation's end away for the rest of that play, also when the annotation was moved or removed meanwhile, and switching it off again does not bring the end back. An annotation that starts inside the highlighted selection and ends where the selection ends is played as the selection: continuous play switched on leaves its end, and the cursor returns to the selection's start. Switched on while a play waits (for the audio context or a new engine), it takes the end away too.

## The Two Components

The ready-made views (`<Waveform />`, `<WaveformEditor />`, `<MediaElementWaveform />`) take `className` only. They draw the boxes and the list with their defaults: a box is labelled with the annotation's id, the row is 32 px high, the list is at most 200 px high and has no action buttons. To give either one an option, compose the view from its parts:

```tsx
import {
  WaveformTimescale,
  WaveformTracks,
  WaveformAnnotationBoxes,
  WaveformSelection,
  WaveformPlayhead,
  AnnotationList,
} from '@waveform-playlist/browser';
import {
  WaveformRoot,
  WaveformLoopRegion,
  WaveformTrackControls,
} from '@waveform-playlist/browser/web-audio';
import type { AnnotationData } from '@waveform-playlist/core';

// Defined outside the component: a new function renders every box.
const boxLabel = (annotation: AnnotationData, index: number) => String(index + 1);

<WaveformRoot>
  <WaveformTimescale />
  <WaveformLoopRegion />
  <WaveformTrackControls />
  <WaveformTracks />
  <WaveformAnnotationBoxes getLabel={boxLabel} height={30} />
  <WaveformSelection />
  <WaveformPlayhead />
</WaveformRoot>
<AnnotationList height={300} actions={annotationActions} />
```

Under `MediaElementProvider` the root is `<MediaElementWaveformRoot>` and its parts are `<WaveformTimescale />`, `<WaveformTracks />`, `<WaveformAnnotationBoxes />`, `<WaveformSelection />` and `<WaveformPlayhead />`. See [Composing the View](/docs/react/guides/composing-the-view).

### WaveformAnnotationBoxes

The row of annotation boxes. It is a part of the view: a child of `WaveformRoot` or `MediaElementWaveformRoot`.

| Prop         | Type                                                    | Default             | Description                                                                                                                                    |
| ------------ | ------------------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `getLabel`   | `(annotation: AnnotationData, index: number) => string` | the annotation's id | The label of a box. Pass a function that keeps its identity (defined outside the component, or memoized): a new one renders every box.         |
| `height`     | `number`                                                | `32`                | Height of the row in whole pixels (core's `DEFAULT_ANNOTATION_LANE_HEIGHT`).                                                                   |
| `aria-label` | `string`                                                | `'Annotations'`     | The name of the row, a listbox (core's `DEFAULT_ANNOTATION_WIDGET_LABEL`). Pass your own text for another language, or to tell two rows apart. |

A click on a box selects its annotation and plays it from its start. The box of the selected annotation has the active look; the box the playhead is in while playing, or the cursor while paused, has `aria-current="true"` and, when it is not the selected one, a lighter look.

The row is a `listbox` (`aria-orientation="horizontal"`) and each box an `option` with `aria-selected`, named by its label and its time range (`Intro 0:01.000–0:03.500`, the range alone for a blank label; core's `annotationBoxName`). The row is one Tab stop; the [keys](#keyboard) act while a box has focus. A focused box shows an outline (`Highlight` in forced-colours mode). The edge handles are for the pointer only: they are not focusable and are hidden from assistive technology. Each is 24 px wide in a box of 72 px or more, and in a shorter box less: as wide as leaves 24 px between the two, down to 8 px in a box of 40 px, and half the box under 16 px. A click on one that drags nothing is a click on the box.

The part wires the drag of the edges itself: it has its own `DragDropProvider` around the row. While the `editable` option is on, an edge can be dragged. The boxes and the list follow the drag as it moves, and the store is written once, on release (see [Changes During an Edge Drag](#changes-during-an-edge-drag)). Escape cancels the drag and puts back every annotation it moved. Under the multitrack view an edge has no end but the limit of an annotation's times (it stops at the last time below 2^22 s): it can be dragged past the end of the audio, on an empty timeline too, and the view widens to the furthest annotation, so annotations can mark what is not recorded yet. Under `<MediaElementWaveform />` an edge ends with the audio, as that timeline does. You do not call `useAnnotationDragHandlers` for it, and a `DragDropProvider` of your own around the view does not receive the drag of an annotation edge.

By default the drag starts once the pointer has moved more than 3 px along the timeline. The edge snaps with the `snap` of a `ClipInteractionOptions` or `ClipInteractionProvider` above the view ([Beats & Bars](/docs/react/guides/beats-and-bars#snap-to-grid)). With `<ClipInteractionOptions touchOptimized>` (or `<ClipInteractionProvider touchOptimized>`) above the view, a touch must be held 250 ms first (the edge then moves past 3 px too), so a swipe can scroll the page:

```tsx
import { ClipInteractionOptions } from '@waveform-playlist/browser';

<ClipInteractionOptions touchOptimized>
  <Waveform />
</ClipInteractionOptions>;
```

The keyboard does not move an edge handle: while `editable` is on, the [boundary keys](#keyboard) of a focused box or row move the edges of the selected annotation.

### AnnotationList

The annotation text list. Render it anywhere under the provider: below the view, in a sidebar, more than once. It is not a part of the root.

| Prop                    | Type                                                  | Default         | Description                                                                                                                                                                 |
| ----------------------- | ----------------------------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `height`                | `number`                                              | -               | Height of the list in pixels. Without it the list is at most 200 px high.                                                                                                   |
| `actions`               | `AnnotationAction[]`                                  | -               | Buttons shown on each row while the `editable` option is on. Pass an array that keeps its identity: a new one renders every row.                                            |
| `scrollActivePosition`  | `'center' \| 'start' \| 'end' \| 'nearest' \| 'none'` | `'center'`      | Where a row is put when the list scrolls to it: the selected row when the selection changes, the playing row when playback moves to it. `'none'`: the list follows neither. |
| `scrollActiveContainer` | `'nearest' \| 'all'`                                  | `'nearest'`     | Which containers scroll: only the list, or the page too.                                                                                                                    |
| `children`              | `(item: RenderAnnotationItemProps) => ReactNode`      | -               | Draws a row, in place of the default one.                                                                                                                                   |
| `aria-label`            | `string`                                              | `'Annotations'` | The name of the list, a grid (core's `DEFAULT_ANNOTATION_WIDGET_LABEL`).                                                                                                    |

The list draws nothing while there are no annotations.

The list is a `grid`: each annotation is a `row` holding one `gridcell`, and the cell is what takes focus, with `aria-selected` and `data-annotation-id`. The list is one Tab stop; the [keys](#keyboard) act while a row has focus, and a focused row shows an outline inside its edges (`Highlight` in forced-colours mode). The fields, buttons and links of a row are out of the Tab order until F2 moves focus into the row; Escape (or Enter in a text field of the default row) brings it back to the row.

A click on a row selects the annotation and plays it from its start, as a click on its box does. The cell of the playing annotation's row has `aria-current="true"`. In the default row, a click in a field that is being edited places the caret, and a click on an action button runs the action; neither plays the annotation.

While `editable` is on, the text and the id of a default row can be edited in place. The edit is written to the store when the field loses focus; Enter leaves the field and gives focus back to the row, and Escape cancels the edit (the field shows what the store holds, nothing is written) and gives focus back to the row. While an input method (Japanese, Chinese, Korean and others) is composing text, Enter and Escape are the input method's and the edit goes on; in a text field of your own, ask `isComposingKey(event.nativeEvent)` from `@waveform-playlist/core` before acting on either key. A field that loses focus with its text unchanged writes nothing, and no subscriber is told. The row's annotation is found by its id in the store's list as it is then, so an annotation added or removed elsewhere in the meantime does not send the edit to another row. An empty id, and an id another annotation already has, are not accepted: nothing is written and the field shows the stored id again. A field whose edit the store did not keep (refused by [`beforeChange`](#your-rules-for-every-change-beforechange)) shows the stored value again.

#### Action Buttons

An action is called with the annotation, its index, the annotations, and the provider's `{ linkEndpoints, continuousPlay }`. The array and the annotations it holds (with their `lines`) are copies of the store's list as it is when the button is pressed, so the action changes them in place; the list then writes the result to the store. `index` is the annotation's position in that list. Annotations the action did not change keep their objects. A result that breaks a rule of a list (an end moved past the next annotation's start, or before its own start) is not written, and a console warning names the rule (see [What a List Must Be](#what-a-list-must-be)); keep an action inside its neighbours, as the example below does.

```tsx
import type { AnnotationAction } from '@waveform-playlist/core';

// Outside the component, so the array keeps its identity.
const annotationActions: AnnotationAction[] = [
  {
    text: '+',
    title: 'Move the end 10 ms later',
    repeats: true, // a step: a held Enter goes on
    action: (annotation, index, annotations, opts) => {
      // Up to the next annotation's start; with linked endpoints, carrying
      // that start no further than the next annotation's end.
      const next = annotations[index + 1];
      const room = !next
        ? Infinity
        : opts.linkEndpoints
          ? next.end - next.start
          : next.start - annotation.end;
      const delta = Math.min(0.01, room);
      annotation.end += delta;
      if (opts.linkEndpoints && next) next.start += delta;
    },
  },
  {
    text: '🗑',
    title: 'Delete annotation',
    action: (annotation, index, annotations) => {
      annotations.splice(index, 1);
    },
  },
];

<AnnotationList actions={annotationActions} />;
```

In a [beat-based list](#editing-a-beat-based-list), change the beats. The seconds follow them, so an action that changes only `start` or `end` is refused, with a warning. The `+` for such a list:

```tsx
const STEP = 0.25; // a 16th note, in quarter notes

const longer: AnnotationAction = {
  text: '+',
  title: 'Move the end a 16th note later',
  repeats: true,
  action: (annotation, index, annotations, opts) => {
    const next = annotations[index + 1];
    const room = !next
      ? Infinity
      : opts.linkEndpoints
        ? next.endBeat! - next.startBeat!
        : next.startBeat! - annotation.endBeat!;
    const delta = Math.min(STEP, room);
    annotation.endBeat! += delta;
    if (opts.linkEndpoints && next) next.startBeat! += delta;
  },
};
```

An Enter held on a button runs its action once, however long the key is held. Set `repeats: true` on an action that is a step, as `+` above: a held Enter then runs it again and again. Leave it out where a repeat would do harm (split, delete).

An action has a `title` and either a `text` or a `class` (the class names of an icon, written with dots: `'fas.fa-trash'`). The types `AnnotationAction` and `RenderAnnotationItemProps` are exported by `@waveform-playlist/core`, which the browser package depends on.

#### Custom Rows

Pass a function as the child to draw the rows yourself. It is called with `{ annotation, index, isActive, isPlaying, onClick, formatTime, fieldTabIndex }`. `isActive`: the annotation is the selected one. `isPlaying`: the playhead is in it while playing, or the cursor while paused. `onClick` plays the annotation. `formatTime` is the list's own formatter, core's `formatAnnotationTime`: `m:ss.mmm`, and `h:mm:ss.mmm` from an hour, with hours that keep counting (`1:02:05.250`). `fieldTabIndex` is the `tabIndex` to give each button, field or link of the row: `-1` while the row is one stop of the list, `0` once F2 has moved focus into it. The list wraps what the function returns in a `row` element holding a `gridcell`; the cell takes focus and has `aria-selected`, `data-annotation-id`, and `aria-current="true"` for the playing annotation. Define the function outside the component (or memoize it): one written inline is a new function on every render of your component and renders every row.

```tsx
import type { RenderAnnotationItemProps } from '@waveform-playlist/core';

const rowBackground = (isActive: boolean, isPlaying: boolean) =>
  isActive ? '#ffe0b2' : isPlaying ? '#fff3e0' : 'transparent';

const renderRow = ({
  annotation,
  isActive,
  isPlaying,
  onClick,
  formatTime,
}: RenderAnnotationItemProps) => (
  <div onClick={onClick} style={{ background: rowBackground(isActive, isPlaying) }}>
    <strong>
      {formatTime(annotation.start)} - {formatTime(annotation.end)}
    </strong>
    <p>{annotation.lines.join(' ')}</p>
  </div>
);

<AnnotationList height={200}>{renderRow}</AnnotationList>;
```

A custom row has no editable fields and no action buttons of the library's: those belong to the default row. F2 moves focus to the first element in a custom row that can take it: a `button`, `input`, `select`, `textarea`, link (`a` with an `href`) or `[contenteditable="true"]` element. A disabled or hidden one is passed over, and in a row without any F2 does nothing. Escape moves focus back to the row. Give each of these elements `tabIndex={fieldTabIndex}`.

### Option Checkboxes

Three checkboxes show and set the provider's options, and a button downloads the annotations. Import them from `@waveform-playlist/annotations`. They work under both providers and need only the playlist provider above them, not `AnnotationProvider`; without a playlist provider they throw.

```tsx
import {
  ContinuousPlayCheckbox,
  LinkEndpointsCheckbox,
  EditableCheckbox,
  DownloadAnnotationsButton,
} from '@waveform-playlist/annotations';

<ContinuousPlayCheckbox />
<LinkEndpointsCheckbox />
<EditableCheckbox />
<DownloadAnnotationsButton filename="annotations.json" />
```

The checkboxes take `disabled` and two more props: `children`, the label (default "Continuous Play", "Link Endpoints" and "Editable Annotations"), and `className`, on the element that wraps the input and its label. Their props type is `AnnotationCheckboxProps`.

The download button writes the provider's annotations as Aeneas JSON. Its props: `filename` (default `annotations.json`), `children`, the label (default "Download JSON"), `title`, `disabled` and `className`. With `disabled`, and while there are no annotations, it is unavailable (`aria-disabled="true"`): it keeps focus and ignores a press. `title` is the tooltip: left out, it is "No annotations to download" while there are none and "Download the annotations as JSON" otherwise; given, it is used in both cases. Every string the four controls draw can so be supplied by your app: `children` on all four, `title` on the button.

```tsx
<EditableCheckbox>Allow editing</EditableCheckbox>
<DownloadAnnotationsButton filename="chapters.json" disabled={saving}>
  Save chapters
</DownloadAnnotationsButton>
```

### Linked Endpoints

With `linkEndpoints` on:

- An edge that is within 10 ms of its neighbour's edge (in a beat-based list: on the same beat, to 1/322,560 of one) moves that edge with it, so the two annotations stay joined. It stops where the neighbour reaches 0.1 s (a 128th note); the neighbour is never covered, and the annotations after it do not move.
- An edge that is further from its neighbour stops when it reaches the neighbour. From there the two edges touch, and a drag that goes on carries the neighbour's edge along.

With `linkEndpoints` off:

- An edge stops at its neighbour's edge; the neighbour does not move. Between two annotations that touch, the shared edge can only move away from the neighbour: turn `linkEndpoints` on to move both.
- A gap under 10 ms, or however small in a beat-based list, is not closed for you; an edge can be dragged up to its neighbour.

In both cases an annotation cannot be made shorter than 0.1 s (a 128th note in a beat-based list) by dragging one of its own edges.

## Keyboard

The row of boxes (`<WaveformAnnotationBoxes />`) and the list (`<AnnotationList />`) each take focus and handle their own keys, under either provider; nothing needs to be turned on. The keys act only while focus is in one of them: a box, or a row of the list. Each is one Tab stop: the selected annotation, else the one selected last, else the first. The arrow keys, Home and End move the selection and focus together, and the views scroll the annotation into view.

| Key                   | Action                                                                                                                                                     |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `↑` / `←`             | Select the previous annotation                                                                                                                             |
| `↓` / `→`             | Select the next annotation                                                                                                                                 |
| `Home` / `End`        | Select the first / last annotation                                                                                                                         |
| `Enter`               | Play the focused annotation, as a click on it does (`playAnnotation`, which selects it): with continuous play off, playback ends where the annotation ends |
| `Escape`              | Deselect the annotation (focus stays where it is)                                                                                                          |
| `[` / `]`             | Move the start of the selected annotation 10 ms earlier / later, while `editable` is on                                                                    |
| `Shift+[` / `Shift+]` | Move the end of the selected annotation 10 ms earlier / later, while `editable` is on                                                                      |

In the list, two more keys follow the grid pattern and cannot be remapped: `F2` on a row moves focus to the first field, button or link in it that can take focus (they are out of the Tab order until then), and `Escape` inside the row (or `Enter` in a text field of the default row) moves focus back to the row.

With nothing selected, the first arrow key selects the focused annotation, as the first arrow key in a native list box selects the focused option; from a selected annotation the selection moves one, and wraps around at both ends. Escape needs a selected annotation; with nothing selected it reaches the page's shortcuts (Stop, with `<KeyboardShortcuts playback />`). A held key does not repeat an action. A boundary key that cannot move the edge (a start at 0, an end at the end of the audio under `MediaElementProvider`, an annotation already at its shortest) changes nothing and tells no subscriber.

`<KeyboardShortcuts>` takes no annotation props. While it is mounted (under either provider), two of its keys go before the keys of a focused box or row of the same provider: the shortcuts in its `additionalShortcuts` (one of yours on an annotation key runs in its place), and, with `playback` on, Stop while playing or recording: the first Escape of a playing editor stops it and keeps the selection, the next one deselects. A key that a focused text field or a button in a row owns is left to it.

To give an action another key, pass `shortcuts` in the provider's `annotationList` prop, one binding per action. The boxes and the list both read it:

```tsx
const createAdapter = useToneAdapter();
<WebAudioProvider
  arrangement={arrangement}
  createAdapter={createAdapter}
  annotationStore={annotationStore}
  annotationList={{ editable: true, shortcuts: { moveStartEarlier: { key: ',' } } }}
>
```

The actions are `selectPrevious`, `selectNext`, `selectFirst`, `selectLast`, `clearSelection`, `moveStartEarlier`, `moveStartLater`, `moveEndEarlier`, `moveEndLater` and `playActive` (core's `AnnotationShortcutMap`, the same map as `<daw-annotation-track>`'s). A remapped action has that binding in place of its default keys; the others keep theirs. A layout that types `[` with Option or AltGr may need it: a key press that reports Alt as held does not match a binding without it (not run on a real layout).

### useAnnotationKeyboardControls

The hook the box row and the list use, for a widget of your own. It installs no listener: give the returned `onKeyDown` to the widget's element, and `tabIndex={0}` to the item whose annotation id is the returned `tabStopId` (`-1` to the others), with the id in the item's `data-annotation-id` attribute. A key moves the selection, and focus moves to the item it selects.

```typescript
import { useAnnotationKeyboardControls } from '@waveform-playlist/browser';

const {
  onKeyDown, // (event) => void: the widget's key handler; keeps its identity
  onFocus, // (event) => void: for the same element; focus moves on when the focused annotation is removed
  tabStopId, // string | null: the annotation whose item takes tabIndex 0
  moveStartBoundary, // (delta: number) => void
  moveEndBoundary, // (delta: number) => void
  selectPrevious, // () => void
  selectNext, // () => void
  selectFirst, // () => void
  selectLast, // () => void
  clearSelection, // () => void
  scrollToAnnotation, // (annotationId: string) => void
  playActiveAnnotation, // () => void: onPlay with the selected annotation
  shortcuts, // KeyboardShortcut[]: the annotation actions for the selection, for a shortcut list of your own
} = useAnnotationKeyboardControls({
  store, // AnnotationStore | undefined (usePlaybackControls().annotationStore)
  activeAnnotationId, // string | null
  onActiveAnnotationChange, // (id: string | null) => void (optional; without it the selection keys are off)
  duration, // number: the latest an end may be, in seconds; Infinity for none but the 2^22 s limit
  linkEndpoints, // boolean
  editable, // boolean (optional, default false): the boundary keys need it
  reservedBindings, // readonly KeyBinding[] (optional): combinations of your own shortcuts; an annotation key leaves a matching key press alone
  shortcuts, // AnnotationShortcutMap | null (optional): another key per action
  getScrollContainers, // () => readonly (HTMLElement | null)[] (optional; usePlaybackControls().getScrollContainers)
  onPlay, // (annotation: AnnotationData) => void (optional)
  axis, // TimelineAxis (optional; default: the provider's, useTimelineAxis())
});
```

```tsx
// annotations: useAnnotations().annotations
<div role="listbox" aria-label="Annotations" onKeyDown={onKeyDown} onFocus={onFocus}>
  {annotations.map((a) => (
    <div
      key={a.id}
      role="option"
      data-annotation-id={a.id}
      aria-selected={a.id === activeAnnotationId}
      tabIndex={a.id === tabStopId ? 0 : -1}
    >
      {a.lines.join(' ')}
    </div>
  ))}
</div>
```

The hook reads the annotations from `store`. Enter calls `onPlay(annotation)` with the annotation it is pressed on (the Tab stop, or a box focused by a press on its edge handle); a navigation key also moves from that annotation; pass `playAnnotation` from `usePlaybackControls()` (either provider), which selects and plays it as a click does, with the provider's continuous play. Without `onPlay`, Enter only selects it. A boundary key finds the selected annotation by its id in the store's list when the key is pressed and changes it there. Without a store there is nothing to select or move. The shortcuts of a `<KeyboardShortcuts>` mounted under the same provider, and those of `usePlaybackShortcuts` while `enabled`, go first without being listed in `reservedBindings`; those of another provider on the page do not.

With `getScrollContainers` (pass the provider's, `usePlaybackControls().getScrollContainers`, as the box row and the list do), a navigation key (an arrow key, Home, End) centres the annotation it selects, as far as the scroll range allows, in each view where that annotation is not fully in view. `null` entries are skipped. The function is called when the hook scrolls, and the latest one you passed is the one called, so an inline function rebuilds nothing. The returned `selectPrevious`, `selectNext`, `selectFirst` and `selectLast` do the same when your code calls them. Nothing else scrolls: not playback moving on to the next annotation, not a click on a box or a row, not a boundary key, a change to the store or a zoom. `scrollToAnnotation(id)` scrolls the same way when you call it.

A navigation key also focuses the item it selects. In a widget inside one of those views the hook does the scrolling and the focus scrolls nothing. In any other widget, a list for example, or without `getScrollContainers`, the browser scrolls to the focused item, the page included.

## A Row of Boxes of Your Own

`<WaveformAnnotationBoxes>` needs none of this. To draw the boxes yourself and keep the edge drag, use the two hooks the part uses.

```tsx
import { DragDropProvider } from '@dnd-kit/react';
import { Accessibility } from '@dnd-kit/dom';
import { RestrictToHorizontalAxis } from '@dnd-kit/abstract/modifiers';
import type { Plugins } from '@dnd-kit/abstract';
import {
  useAnnotations,
  useAnnotationOptions,
  usePlaybackControls,
  useTimelineAxis,
  useAnnotationDragHandlers,
  useAnnotationsWithPreview,
} from '@waveform-playlist/browser';

const HORIZONTAL_ONLY = [RestrictToHorizontalAxis];
// dnd-kit's plugins without Accessibility, as the built-in row has them: the
// edges have no keyboard drag (the keys of the lane move them), and the plugin
// announces each drag in English with internal ids.
const withoutAccessibility = (defaults: Plugins): Plugins =>
  defaults.filter((plugin) => plugin !== Accessibility);

function MyAnnotationBoxes({ duration }: { duration: number }) {
  const { annotations } = useAnnotations();
  const { linkEndpoints } = useAnnotationOptions();
  const { annotationStore, annotationPreview } = usePlaybackControls();
  const axis = useTimelineAxis();

  const { onDragStart, onDragMove, onDragEnd } = useAnnotationDragHandlers({
    store: annotationStore, // written once, on release, when `preview` is passed
    preview: annotationPreview, // shows the drag without writing to the store per move
    axis,
    duration, // seconds; an edge does not go past it (Infinity: only the 2^22 s limit)
    linkEndpoints,
  });

  // The annotations as the drag in progress would leave them.
  const shown = useAnnotationsWithPreview(annotations, annotationPreview);

  return (
    <DragDropProvider
      plugins={withoutAccessibility}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
      modifiers={HORIZONTAL_ONLY}
    >
      {/* your boxes, drawn from `shown` */}
    </DragDropProvider>
  );
}
```

With `preview`, the release writes the bounds of every annotation the drag touched, by id (see [Changes During an Edge Drag](#changes-during-an-edge-drag)). Without `preview`, every pointer move writes all the touched bounds to the store. Escape cancels the drag and restores every annotation it touched: with `preview` nothing was written; without it each touched annotation's bounds from the start of the drag are written back. A drag that ends for another reason (its annotation was removed or given other times, the store changed, the component unmounted) puts back what it moved in the same way, and leaves what your app wrote. Without `preview` the moves are in the store: a `set` or `update` of your app that overlaps them throws the store's `TypeError` in your call, for example when it adds back a neighbour that the dragged edge now covers. With `preview` that call does not throw. Without a store the handlers do nothing.

The handlers act on a draggable whose data is `{ annotationId, edge: 'start' | 'end' }`; a drag with other data, or of an annotation that the store does not hold, is ignored. `onDragStart` takes the manager that @dnd-kit passes as its second argument, and ends its drag when something other than the release ends the edge's: in a handler of your own that calls it, pass on both arguments. The `AnnotationBox` of the annotations package registers its two edge handles that way.

For the click on one of your boxes, call `playAnnotation(annotation)` from `usePlaybackControls()`. It is what the built-in boxes and list rows call: the annotation becomes the selected one and plays from its start, and with continuous play off playback ends where the annotation ends (a play started with `play()` does not end there). The function never changes, under either provider. So it can be a prop of memoized boxes.

For the keys of the built-in row, add [`useAnnotationKeyboardControls`](#useannotationkeyboardcontrols) with `editable`, `shortcuts` from `useAnnotationOptions()` and `onPlay: playAnnotation`, and give its `onKeyDown`, `onFocus` and `tabStopId` to your row and boxes.

## Annotation Package Components

`@waveform-playlist/annotations` exports the components the two browser components are built from. Use them for an annotation UI that does not go through the provider. They take everything as props and read no playlist context (the checkboxes and the download button, below, are the exception).

### AnnotationText

The scrollable list that `<AnnotationList>` renders.

```tsx
import { useCreateAnnotationStore, useStoredAnnotations } from '@waveform-playlist/browser';
import { AnnotationText } from '@waveform-playlist/annotations';
import type { AnnotationData } from '@waveform-playlist/core';

function Transcript({
  initialAnnotations,
  activeId,
  playingId,
  seekTo,
}: {
  initialAnnotations: AnnotationData[];
  activeId?: string;
  playingId?: string;
  seekTo: (time: number) => void;
}) {
  const store = useCreateAnnotationStore(() => initialAnnotations);
  const annotations = useStoredAnnotations(store);

  return (
    <AnnotationText
      annotations={annotations}
      store={store}
      activeAnnotationId={activeId}
      playingAnnotationId={playingId}
      shouldScrollToActive
      editable
      height={200}
      onAnnotationClick={(annotation) => seekTo(annotation.start)}
    />
  );
}
```

`annotations` is what the list draws; `store` is where its edits are written. A text edit, an id edit and an action button call `store.update` and find their annotation by id in the store's list as it is then, as under the provider. Without `store` the list is read-only: no field can be edited and no action button is drawn, whatever `editable` says. Without React state of your own, `createAnnotationStore` from `@waveform-playlist/core` makes the store.

`activeAnnotationId` is the selected annotation and `playingAnnotationId` the one the playhead is in while playing, or the cursor while paused; the cell of the playing row has `aria-current="true"`. With `shouldScrollToActive`, the list scrolls the selected row into view when `activeAnnotationId` changes and the playing row when `playingAnnotationId` changes. `onAnnotationClick` is called for a click on a row. Its other props are `controls` (the action buttons; drawn whenever given, with a `store`), `annotationListConfig` (the fourth argument of an action), `scrollActivePosition`, `scrollActiveContainer` and `renderAnnotationItem` (the function that draws a row), `gridProps`, `tabStopId` and `takesKeyFirst`. The list is always a `grid` of rows, each with one focusable `gridcell`, and F2 / Escape move focus into a row and back. `gridProps` (`{ role: 'grid', 'aria-label', onKeyDown, onFocus }`) names the grid and gets the keys pressed on a row (not in a row's field) and every focus inside it: pass the `onKeyDown` and `onFocus` of `useAnnotationKeyboardControls` for the selection keys and for focus moving on when the focused annotation is removed. `tabStopId` is the annotation whose row is the Tab stop (default: the first). `takesKeyFirst` (`(event) => boolean`) is asked before F2 enters a row: return `true` to leave the key to a shortcut of yours.

### AnnotationBox

One annotation box; with `editable`, a handle on each edge.

```tsx
import { AnnotationBox } from '@waveform-playlist/annotations';

<AnnotationBox
  annotationId={annotation.id}
  annotationIndex={index}
  startPosition={startPixels}
  endPosition={endPixels}
  label={annotation.id}
  color="#ff9800"
  isActive={annotation.id === activeId}
  isPlaying={annotation.id === playingId}
  editable
  onClick={() => selectAnnotation(annotation)}
/>;
```

`color` is the border of a box that is not active. `isActive` gives the box the selected look. `isPlaying` sets `aria-current="true"` on it and, when the box is not active, gives it the playing background. `editable` defaults to `false` and decides whether the two handles are drawn. The box is an `option` (`role="option"`, `aria-selected={isActive}`, `data-annotation-id`); `tabIndex` (`0` or `-1`, default `-1`) and `accessibleName` (its `aria-label`; core's `annotationBoxName(label, start, end)` gives the built-in one) make it a stop of a listbox of yours. The handles are out of the Tab order and hidden from assistive technology; they are as wide as core's `annotationHandleWidth` says, and draw only the 8 px at the box's edge. A click on one that drags nothing calls `onClick`. The handles are dnd-kit draggables: to move an edge, render the boxes inside a `DragDropProvider` with the handlers of `useAnnotationDragHandlers` (above).

### AnnotationBoxesWrapper

The positioned container for a row of boxes. Props: `height` (default 32, core's `DEFAULT_ANNOTATION_LANE_HEIGHT`), `width`, `className`, and `widgetProps`, spread onto the element that holds the boxes: the row's `role="listbox"`, `aria-orientation`, `aria-label`, `onKeyDown` and `onFocus`.

```tsx
import { AnnotationBoxesWrapper, AnnotationBox } from '@waveform-playlist/annotations';

<AnnotationBoxesWrapper height={30} width={timelineWidth}>
  {annotations.map((annotation, index) => (
    <AnnotationBox
      key={annotation.id}
      annotationId={annotation.id}
      annotationIndex={index}
      startPosition={annotation.start * pixelsPerSecond}
      endPosition={annotation.end * pixelsPerSecond}
      label={annotation.id}
    />
  ))}
</AnnotationBoxesWrapper>;
```

### Checkboxes and Download Button

`ContinuousPlayCheckbox`, `LinkEndpointsCheckbox`, `EditableCheckbox` and `DownloadAnnotationsButton` are described under [Option Checkboxes](#option-checkboxes). They read the playlist provider and have no controlled form (no `checked`, `onChange` or `annotations` props). For a checkbox with a state of your own, build one from `BaseCheckboxWrapper`, `BaseCheckbox` and `BaseCheckboxLabel` of `@waveform-playlist/ui-components`. To save annotations without a provider, serialize them yourself: `annotations.map(serializeAeneas)` ([Aeneas Format](#aeneas-format)).

## Styling Annotations

The annotation colours are theme keys. Pass the ones you want to change in the provider's `theme`:

```tsx
const theme = {
  // Annotation boxes
  annotationBoxBackground: 'rgba(255, 255, 255, 0.85)',
  annotationBoxActiveBackground: 'rgba(255, 255, 255, 0.95)', // the selected box
  annotationBoxHoverBackground: 'rgba(255, 255, 255, 0.98)',
  annotationBoxBorder: '#ff9800', // border of a box that is not active, glow of the active one
  annotationBoxActiveBorder: '#d67600', // border of the active box, and of a hovered one
  annotationLabelColor: '#2a2a2a',

  // Edge handles
  annotationResizeHandleColor: 'rgba(0, 0, 0, 0.4)',
  annotationResizeHandleActiveColor: 'rgba(0, 0, 0, 0.8)',

  // Text list
  annotationTextItemHoverBackground: 'rgba(0, 0, 0, 0.03)',
  annotationTextItemActiveColor: '#ff9800', // the active row (edge, tint, glow) and the list's focus rings
};

const createAdapter = useToneAdapter();
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter} theme={theme}>
  <AnnotationProvider>
    <Waveform />
  </AnnotationProvider>
</WebAudioProvider>;
```

The values shown are the defaults of the light theme. See [Theming](/docs/react/guides/theming).

"Active" in a key's name is the selected annotation. The box and the row the playhead is in while playing, when they are not the selected ones, have two optional keys of their own, which no theme sets:

```tsx
const theme = {
  // Without it: the box's border colour mixed 30% into annotationBoxBackground
  annotationBoxPlayingBackground: 'rgba(255, 224, 178, 0.9)',
  // Without it: annotationTextItemActiveColor at 8%
  annotationTextItemPlayingBackground: 'rgba(255, 152, 0, 0.08)',
};
```

A playing box keeps its border; a playing row also gets a lighter left edge (`annotationTextItemActiveColor` at 45%). A box or a row that is both selected and playing shows the selected look.

## Import/Export

### Aeneas Format

`parseAeneas` converts one Aeneas fragment (`begin` and `end` are strings) to one annotation; `serializeAeneas` converts one annotation back. Map over an array:

```tsx
import { parseAeneas, serializeAeneas } from '@waveform-playlist/annotations';

const fragments = [
  { id: 'f000001', begin: '0.000', end: '2.680', lines: ['First line'], language: 'en' },
  { id: 'f000002', begin: '2.680', end: '5.880', lines: ['Second line'], language: 'en' },
];

const annotations = fragments.map(parseAeneas);
// [{ id: 'f000001', start: 0, end: 2.68, lines: ['First line'], language: 'en' }, …]

const exported = annotations.map(serializeAeneas);
// begin and end as strings with three decimals; language 'en' when the annotation has none
```

### Download Button

`<DownloadAnnotationsButton filename="annotations.json" />` from `@waveform-playlist/annotations` downloads the provider's annotations as an array of Aeneas fragments.

### Custom Export

```tsx
function ExportAnnotations({ annotations }) {
  const handleExport = () => {
    const json = JSON.stringify(annotations, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = 'annotations.json';
    a.click();

    URL.revokeObjectURL(url);
  };

  return <button onClick={handleExport}>Export Annotations</button>;
}
```

### Import from JSON

```tsx
function ImportAnnotations({ onImport }) {
  const handleImport = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const json = e.target?.result as string;
      const imported = JSON.parse(json);
      onImport(imported);
    };
    reader.readAsText(file);
  };

  return <input type="file" accept=".json" onChange={handleImport} />;
}
```

A file written by the download button holds Aeneas fragments: pass `imported.map(parseAeneas)` to `onImport`, and store them with `annotationStore.set(…)`. A list with an annotation whose `start` or `end` is not a number, or with two annotations of one id, makes `set` throw: catch it to tell the user the file was not loaded.

## Complete Example

The options start from `annotationList` and are changed with the checkboxes. The annotations are the store's.

```tsx
import {
  WaveformTimescale,
  WaveformTracks,
  WaveformAnnotationBoxes,
  WaveformSelection,
  WaveformPlayhead,
  WaveformViewOptions,
  AnnotationList,
  PlayPauseButton,
  StopButton,
  KeyboardShortcuts,
  useCreateAnnotationStore,
} from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  WaveformRoot,
  WaveformLoopRegion,
  WaveformTrackControls,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import {
  AnnotationProvider,
  ContinuousPlayCheckbox,
  LinkEndpointsCheckbox,
  EditableCheckbox,
  DownloadAnnotationsButton,
} from '@waveform-playlist/annotations';
import { audioTrack, type AnnotationData, type AnnotationAction } from '@waveform-playlist/core';

const annotationActions: AnnotationAction[] = [
  {
    text: '🗑',
    title: 'Delete annotation',
    action: (annotation, index, annotations) => {
      annotations.splice(index, 1);
    },
  },
];

const boxLabel = (annotation: AnnotationData, index: number) => String(index + 1);

function AnnotationsExample() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/podcast.mp3', name: 'Podcast Episode' }),
  ]);

  const annotationStore = useCreateAnnotationStore(() => [
    { id: '1', start: 0, end: 10, lines: ['Introduction'] },
    { id: '2', start: 10, end: 30, lines: ['Main Topic'] },
    { id: '3', start: 30, end: 45, lines: ['Conclusion'] },
  ]);

  return (
    <WebAudioProvider
      arrangement={arrangement}
      createAdapter={createAdapter}
      samplesPerPixel={1024}
      annotationStore={annotationStore}
      annotationList={{ editable: true, linkEndpoints: true }}
    >
      <AnnotationProvider>
        {/* Space, Escape, 0; the annotation keys belong to the boxes and the list */}
        <KeyboardShortcuts playback />

        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
          <PlayPauseButton />
          <StopButton />
        </div>

        <div style={{ display: 'flex', gap: '1rem', marginBottom: '1rem' }}>
          <ContinuousPlayCheckbox />
          <LinkEndpointsCheckbox />
          <EditableCheckbox />
          <DownloadAnnotationsButton />
        </div>

        <WaveformViewOptions waveHeight={100}>
          <WaveformRoot>
            <WaveformTimescale />
            <WaveformLoopRegion />
            <WaveformTrackControls />
            <WaveformTracks />
            <WaveformAnnotationBoxes getLabel={boxLabel} />
            <WaveformSelection />
            <WaveformPlayhead />
          </WaveformRoot>
        </WaveformViewOptions>
        <AnnotationList height={200} actions={annotationActions} />
      </AnnotationProvider>
    </WebAudioProvider>
  );
}

export default AnnotationsExample;
```

To drive an option from your own state instead, put it in the prop: `annotationList={{ editable, linkEndpoints, isContinuousPlay }}`. The provider's option takes each new value.

## Use Cases

### Podcast Chapters

Mark sections of a podcast for easy navigation:

```tsx
const chapters = [
  { id: '1', start: 0, end: 120, lines: ['Intro & Sponsors'] },
  { id: '2', start: 120, end: 600, lines: ['Guest Interview'] },
  { id: '3', start: 600, end: 900, lines: ['Q&A Session'] },
  { id: '4', start: 900, end: 960, lines: ['Outro'] },
];
```

### Transcription Segments

Break down audio into transcribed segments:

```tsx
const transcription = [
  { id: '1', start: 0, end: 3.5, lines: ['Welcome to the show.'] },
  { id: '2', start: 3.5, end: 7, lines: ["Today we're discussing..."] },
  // ...
];
```

### Music Markers

Mark sections in music:

```tsx
const musicSections = [
  { id: 'v1', start: 0, end: 16, lines: ['Verse 1'] },
  { id: 'c1', start: 16, end: 32, lines: ['Chorus'] },
  { id: 'v2', start: 32, end: 48, lines: ['Verse 2'] },
  { id: 'c2', start: 48, end: 64, lines: ['Chorus'] },
  { id: 'br', start: 64, end: 80, lines: ['Bridge'] },
  { id: 'c3', start: 80, end: 96, lines: ['Final Chorus'] },
];
```

### Multi-line Annotations

Annotations support multiple lines of text:

```tsx
const detailedAnnotations = [
  {
    id: '1',
    start: 0,
    end: 30,
    lines: [
      'Speaker: John Smith',
      'Topic: Introduction to the project',
      'Key points: overview, timeline, goals',
    ],
  },
];
```

## Live Example

See the [Annotations Example](/examples/annotations) for a full working demo.

## Next Steps

- [Recording](/docs/react/guides/recording) - Record audio with annotations
- [Theming](/docs/react/guides/theming) - Customize annotation appearance
