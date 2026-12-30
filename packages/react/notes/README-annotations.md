# @waveform-playlist/annotations

Time-synchronized text annotations for waveform-playlist — mark up an audio timeline with editable regions for transcripts, podcast chapters, cue points, or music markers.

Used with [`@waveform-playlist/browser`](https://www.npmjs.com/package/@waveform-playlist/browser): make an annotation store with `useCreateAnnotationStore`, pass it as `annotationStore` to `WebAudioProvider` or `MediaElementProvider`, and render `AnnotationProvider` above the view. `<Waveform />` and `<MediaElementWaveform />` then render the annotation boxes and the annotation text list. To give either one an option, compose the view with `<WaveformAnnotationBoxes>` and `<AnnotationList>` from `@waveform-playlist/browser`.

## Features

- **Timeline annotation boxes** — a row of boxes under the waveform, with a drag handle on each edge while annotations are editable. A click on a box selects its annotation and plays it. The row is a listbox, one Tab stop: while a box has focus, the arrow keys, Home and End move the selection, Enter plays the focused annotation, Escape deselects, and `[` `]` `Shift+[` `Shift+]` move the selected annotation's edges while annotations are editable
- **Editable text list** — a scrollable list of annotation text that follows the selection and playback. A click on a row selects its annotation and plays it. The list is a grid, one Tab stop, with the same keys while a row has focus; F2 moves focus into a row's fields and buttons, Escape back to the row (cancelling a field's edit; Enter keeps it)
- **Selected and playing, shown apart** — the selected annotation keeps its look until the user or the app changes it; the box and the list row's cell the playhead is in while playing, or the cursor while paused, carry `aria-current="true"` and a lighter look of their own
- **Drag-to-edit boundaries** — move an annotation's start or end by dragging the edge of its box, with optional linked endpoints so adjacent segments stay contiguous. `<WaveformAnnotationBoxes>` wires the drag itself
- **Continuous play mode** — off: playing an annotation (a click on it, Enter, `playAnnotation`) stops at its end; on: playback runs on through the following annotations. A play started any other way is never cut at an annotation's end
- **Aeneas import/export** — `parseAeneas` / `serializeAeneas` for the Aeneas forced-alignment JSON format
- **Prebuilt controls** — `ContinuousPlayCheckbox`, `LinkEndpointsCheckbox`, `EditableCheckbox` and `DownloadAnnotationsButton`, bound to the playlist provider above them (either one)
- **Composable building blocks** — use `AnnotationBox`, `AnnotationBoxesWrapper`, and `AnnotationText` directly for custom annotation UIs

## Installation

```bash
npm install @waveform-playlist/annotations
```

Peer dependencies: `react` and `react-dom` (^19.0.0), `styled-components` (^6.0.0), `@dnd-kit/react` and `@dnd-kit/dom` (^0.5.0), and `@waveform-playlist/browser` (matching major version).

## Usage

```tsx
import { useCreateAnnotationStore } from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  Waveform,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';
import { AnnotationProvider } from '@waveform-playlist/annotations';

function AnnotatedPlaylist() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/podcast.mp3', name: 'Podcast' }),
  ]);

  // The owner of the annotations: the boxes, the list and your code change them through it.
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

Change the annotations with `annotationStore.set(list)` and `annotationStore.update((current) => next)`; read them with `useStoredAnnotations(annotationStore)` (also above the provider) or `useAnnotations()` below it. To save them, subscribe to the store. The store keeps the list in time order, and refuses (a `TypeError`) an annotation without finite numeric `start` and `end`, a time below 0 or at 2^22 seconds and past, two annotations with one id, two that overlap (touching is fine), one ending before it starts, and a list that mixes beat-based (`startBeat` and `endBeat`, in quarter notes) and seconds-based annotations ([What a List Must Be](https://naomiaro.github.io/waveform-playlist/docs/react/guides/annotations#what-a-list-must-be)). An action button whose result breaks one of these rules changes nothing and warns. See the [Annotations guide](https://naomiaro.github.io/waveform-playlist/docs/react/guides/annotations#the-annotation-store).

Each annotation is a plain object:

```typescript
interface AnnotationData {
  id: string; // Unique identifier
  start: number; // Start time in seconds
  end: number; // End time in seconds
  lines: string[]; // Text content as array of lines
  language?: string; // Optional language code (e.g., 'en', 'es')
}
```

`annotationList` holds the annotation options: `editable`, `linkEndpoints` and `isContinuousPlay`. The three options (`editable`, `linkEndpoints`, `isContinuousPlay`) are provider state that follows the prop. Read them with `useAnnotationOptions()` and change them with `setAnnotationsEditable`, `setLinkEndpoints` and `setContinuousPlay` from `usePlaybackControls()`, or render this package's checkboxes:

```tsx
import {
  WaveformTimescale,
  WaveformTracks,
  WaveformAnnotationBoxes,
  WaveformSelection,
  WaveformPlayhead,
  AnnotationList,
} from '@waveform-playlist/browser';
import { WaveformRoot } from '@waveform-playlist/browser/web-audio';
import {
  ContinuousPlayCheckbox,
  LinkEndpointsCheckbox,
  EditableCheckbox,
  DownloadAnnotationsButton,
} from '@waveform-playlist/annotations';

// Under either playlist provider:
<ContinuousPlayCheckbox />
<LinkEndpointsCheckbox />
<EditableCheckbox>Allow editing</EditableCheckbox>
<DownloadAnnotationsButton filename="chapters.json">Save chapters</DownloadAnnotationsButton>

<WaveformRoot>
  <WaveformTimescale />
  <WaveformTracks />
  <WaveformAnnotationBoxes height={30} />
  <WaveformSelection />
  <WaveformPlayhead />
</WaveformRoot>
<AnnotationList height={300} />
```

Without `AnnotationProvider` the boxes and the list draw nothing. The checkboxes and the download button do not need it: they read the playlist provider (`useAnnotationOptions()`, `usePlaybackControls()`, `useAnnotations()` of `@waveform-playlist/browser`) and throw without one.

The checkboxes take `disabled`, `children` (the label; default "Continuous Play", "Link Endpoints", "Editable Annotations") and `className`. The download button takes `filename` (default `annotations.json`), `children` (the label; default "Download JSON"), `title` (the tooltip; default one of two English sentences), `disabled` and `className`; with `disabled`, and while there are no annotations, it is unavailable (`aria-disabled="true"`: it keeps focus and ignores a press). Every string the four controls draw can be supplied by your app. None of the four has a controlled form: `checked`, `onChange` and `annotations` props are not read.

`AnnotationText`, `AnnotationBox` and `AnnotationBoxesWrapper` are driven by props, for an annotation UI that does not go through a playlist provider. `AnnotationText` draws its `annotations` and writes its text, id and action edits to its `store` prop (an `AnnotationStore`: `createAnnotationStore` of `@waveform-playlist/core`, or `useCreateAnnotationStore`); without `store` the list is read-only. Its `controls` (core's `AnnotationAction[]`; `actions` on `<AnnotationList>`) are the buttons of a row: a held Enter runs an action once, unless the action has `repeats: true`. `activeAnnotationId` (on `AnnotationText`) and `isActive` (on `AnnotationBox`) are the selected annotation; `playingAnnotationId` and `isPlaying` are the one the playhead is in while playing, or the cursor while paused, which gets `aria-current="true"`. A function passed as `renderAnnotationItem` is called with `{ annotation, index, isActive, isPlaying, onClick, formatTime, fieldTabIndex }`; give `fieldTabIndex` to each button, field or link of the row. For keyboard use, `AnnotationText` takes `gridProps`, `tabStopId` and `takesKeyFirst` (asked before F2 enters a row), `AnnotationBox` takes `tabIndex` and `accessibleName`, and `AnnotationBoxesWrapper` takes `widgetProps`: build them from the `onKeyDown`, `onFocus` and `tabStopId` of `useAnnotationKeyboardControls` (`@waveform-playlist/browser`), as `<AnnotationList>` and `<WaveformAnnotationBoxes>` do. For a checkbox with a state of your own there, build one from `BaseCheckboxWrapper`, `BaseCheckbox` and `BaseCheckboxLabel` of `@waveform-playlist/ui-components`; move an edge with `updateAnnotationBoundaries` of `@waveform-playlist/core`; save with `annotations.map(serializeAeneas)`.

`parseAeneas(fragment)` converts one Aeneas fragment to one annotation, and `serializeAeneas(annotation)` converts one back: `fragments.map(parseAeneas)`.

## Examples & Documentation

- [Annotations guide](https://naomiaro.github.io/waveform-playlist/docs/react/guides/annotations) — full provider configuration, keyboard controls, styling, and Aeneas import/export
- [Live Annotations example](https://naomiaro.github.io/waveform-playlist/examples/annotations)
- [naomiaro.github.io/waveform-playlist](https://naomiaro.github.io/waveform-playlist/) — full documentation

## License

MIT
