# Component Reference

All elements are registered as custom elements when `@dawcore/components` is imported. No manual registration needed.

## Core

### `<daw-editor>`

The central orchestrator. Manages the audio engine, loads tracks, renders waveforms, handles interactions.

**Attributes:**

| Attribute               | Type    | Default | Description                                                                                                                                                                                                                                                                 |
| ----------------------- | ------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `samples-per-pixel`     | number  | `1024`  | Zoom level (lower = more zoomed in)                                                                                                                                                                                                                                         |
| `wave-height`           | number  | `128`   | Height of each channel's waveform in pixels: a track's row is this times its channel count, plus `clip-header-height` with `clip-headers`                                                                                                                                   |
| `timescale`             | boolean | `false` | Show time ruler above tracks                                                                                                                                                                                                                                                |
| `mono`                  | boolean | `false` | Merge channels to mono display                                                                                                                                                                                                                                              |
| `bar-width`             | number  | `1`     | Waveform bar width in pixels                                                                                                                                                                                                                                                |
| `bar-gap`               | number  | `0`     | Gap between waveform bars                                                                                                                                                                                                                                                   |
| `rounded-bars`          | boolean | `false` | Pill-shaped bar caps (radius bar-width/2)                                                                                                                                                                                                                                   |
| `gain-scaled-waveforms` | boolean | `false` | Draw each clip's waveform scaled by its `gain` (clamped to the channel height) instead of at source level                                                                                                                                                                   |
| `file-drop`             | boolean | `false` | Enable drag-and-drop file loading                                                                                                                                                                                                                                           |
| `clip-headers`          | boolean | `false` | Show clip name headers                                                                                                                                                                                                                                                      |
| `clip-header-height`    | number  | `20`    | Height of clip headers in pixels                                                                                                                                                                                                                                            |
| `interactive-clips`     | boolean | `false` | Enable clip move/trim/split interactions                                                                                                                                                                                                                                    |
| `indefinite-playback`   | boolean | `false` | Disable the end-of-timeline auto-stop — roll until explicit stop (DAW style). Implies `fill-viewport`. Recording sessions suppress the auto-stop automatically                                                                                                              |
| `fill-viewport`         | boolean | `false` | Timeline fills the visible viewport even when audio is shorter (layout only)                                                                                                                                                                                                |
| `track-reordering`      | boolean | `false` | Show a drag grip + move up/down buttons on `<daw-track-controls>` for vertical track reordering (drag and buttons both undoable), and enable every `<daw-track-grip>` and `<daw-move-track-button>` linked to the editor. Turning it off cancels a reorder drag in progress |

A number attribute that is invalid draws its default or is ignored: see [Number Attributes](#number-attributes).

**JS Properties:**

| Property          | Type                   | Description                                                                                                                                                              |
| ----------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `adapter`         | `PlayoutAdapter \| null` | The audio backend (`NativePlayoutAdapter` from `@dawcore/transport`, or `createToneAdapter()` from `@waveform-playlist/playout`). The engine is built as soon as the editor is connected with one; tracks wait for it, silently (`play()` without one warns and fires `daw-error` with `operation: 'play'` and the no-adapter error). `null` after the editor is removed from the document once an engine had been built (the engine disposed it): set a fresh one when the editor is inserted again. |
| `arrangement`     | `Arrangement` (set: `Arrangement \| null`) | The arrangement the editor plays: one handed in, or else the editor's own, whose content the `<daw-track>` children declare. Set an arrangement (`createArrangement()` from `@waveform-playlist/engine`) to play it alone, `null` to go back to the own one. See [The Arrangement](#the-arrangement). |
| `audioContext`    | `AudioContext`         | Read-only: the adapter's AudioContext, used for decoding and recording. Throws when no adapter is set.                                                   |
| `recordingStream` | `MediaStream \| null`  | Mic stream for recording. Consumer provides via `getUserMedia`.                                                                                                          |
| `tracks`          | `TrackWithId[]`        | Read-only. Every track of the arrangement played, in its order, read from it (name, kind, mix, clips as it holds them; a clip's times in seconds; `kind: 'dom'` when a `<daw-clip>` declares it, else `'drop'`), then the tracks waiting for `editor.adapter` (the page's, as their elements declare them, and those from `addTrack()`; while a handed-in arrangement is played, the page's are not listed). It follows Undo and Redo; a track an Undo took out is not listed until a Redo brings it back. |
| `samplesPerPixel` | number                 | Zoom level, as the attribute (see [Number Attributes](#number-attributes)); a zoom finer than the loaded peaks allow is clamped to their floor                                                                                                         |
| `selectedTrackId` | `string \| null`       | The selected track: the row drawn selected and the track a take records onto. Writable, as `select.selectedIndex` is: an id `editor.tracks` lists selects it and fires one `daw-track-select`; the id already selected changes nothing; `null` clears it without an event; any other id is refused with a warning. Not an undo step. The editor owns it: it is kept when the adapter is set later and across a reparent, and cleared (no event) when its track is removed or taken away by an Undo, a Redo or a swap of `editor.arrangement`, never by the arrangement's `setTracks`. A timeline click and a pointerdown or focus in a track's strip set it; the control elements on the page do not. |
| `trackControlStrings` | `Partial<DawTrackControlStrings> \| undefined` | Every word the track controls draw or speak (the strip, and each control element linked to this editor that has no word of its own), English for each key left out. See [Track Control Elements](#track-control-elements). A new object is a new value: assigning one redraws every control; changing the object in place does not. |

**Methods:**

| Method                                    | Returns                    | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `addTrack(config, options?)`              | `Promise<string>`          | Add a track built from `config` (`name`, `kind`, the mix, `renderMode`, `spectrogramConfig`, `clips`, `midi`) to the arrangement played when it is called; no element is created. A swap of `editor.arrangement` before it enters rejects with an `AbortError` (it enters nowhere); to add to another arrangement, call that arrangement's own `addTrack`. Resolves with its id once it has entered, before its audio has loaded. Add a `daw-track-ready` / `daw-track-error` listener BEFORE calling it: for a track with nothing to fetch, or whose audio is already loaded, the event fires before the promise resolves. Waits for `editor.adapter` when none is set; rejects when the engine cannot be built. Not an undo step (#994): what the page adds stays through every Undo, and the Redo steps are kept ([Undo and the Mix](#undo-and-the-mix)). `options.undoable: true` makes it one undo step, for a user's own "Add track" button. `options.signal` (`EditorCallOptions`): an abort before the track has entered takes it out of the queue (it never enters) and rejects with the signal's `reason`; after that it changes nothing. A `volume` or `pan`, or a clip number, that is invalid is left out with a warning and takes its default ([Number Attributes](#number-attributes)). |
| `removeTrack(trackId)`                    | `void`                     | Remove a track: its `<daw-track>` when it has one (as `select.remove(i)` removes an option), else the track itself. An undo step; Undo brings the track back with no element. While a handed-in arrangement is played it acts on that arrangement alone: an id `editor.tracks` does not list is refused with a warning (a page track, or a track of the editor's own arrangement, stays), except a track with no element (a dropped or loaded file, a `loadMidi()` track, an `addTrack(…, { undoable: true })` track) that that arrangement's Undo took out, which is removed for good as on the own arrangement (and, the other way round, such a track of a handed-in arrangement is refused while the own one is played); for an id it holds its track is removed while a page element of that id stays (it declares the editor's own arrangement). A `<daw-remove-track-button>` (the strip's included) calls it.                                                                                                                                                                                                                                                                                                                                                                                  |
| `addClip(trackId, config, options?)`      | `Promise<string>`          | Add a clip (`src` required, times in seconds, `gain`, `name`, `peaksSrc`) to any track; no `<daw-clip>` is created. Resolves with its id once its audio has loaded; rejects when it fails, is refused, or leaves the arrangement first, and with an `AbortError` when the arrangement is swapped out (`editor.arrangement`) before it loads (the loading clip stays there). Without an adapter, also on an editor that is out of the document, the clip is added as a loading clip and the call waits: it resolves once an adapter is set on the connected editor and the audio has loaded (`loadFiles()` differs: it adds nothing while the editor is disconnected). Not an undo step (#994), like a `<daw-clip>` the page appends; `options.undoable: true` makes it one undo step when the track has entered (on a track still waiting to enter, the clip enters with the track). `options.signal`: an abort before the clip has loaded removes it for good (no undo step) and rejects with the signal's `reason`; after that it changes nothing. A number that is invalid is left out with a warning and takes its default ([Number Attributes](#number-attributes)).                                                                                                                              |
| `updateClip(trackId, clipId, partial)`    | `void`                     | Change a clip's `start`, `duration`, `offset`, `gain`, `name` or MIDI fields: one undo step on the arrangement. A `<daw-clip>`'s properties show the change, its attributes do not. Fades are a `<daw-clip>` declaration only (not carried into the arrangement yet, #489): `fadeIn` / `fadeOut` / `fadeType` here change nothing. A number that is invalid is left out with a warning; the other fields apply ([Number Attributes](#number-attributes)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `removeClip(trackId, clipId)`             | `void`                     | Remove a clip: its `<daw-clip>` when it has one, else the clip itself. An undo step (none for a detached `<daw-clip>`, whose clip the arrangement does not hold: there is nothing to undo, and it is gone for good). While a handed-in arrangement is played it acts on that arrangement alone: a track `editor.tracks` does not list, or a clip its track does not hold, is refused with a warning; a clip it holds is removed while a `<daw-clip>` of that id stays.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `retryTrack(trackId)`                     | `void`                     | Load again every source of the track whose load failed. `daw-track-ready` follows when it loads. A source that loaded but could not make a clip (an offset past its end) is not loaded again.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `loadFiles(files, options?)`              | `Promise<LoadFilesResult>` | Add each audio file as a track with no `<daw-track>` element (its clip's source is the `File`), in the order given, and resolve once each has loaded or failed. The files of one call are queued at once, enter together as ONE undo step and load side by side (#994); with `options.undoable: false` they make no undo step, for content the page loads itself. A file that cannot be loaded is removed again, with no undo step. A file of a non-audio MIME type, and every file of a call made while the editor is disconnected, is not added and is listed in `failed`. When the editor is removed from the document meanwhile, it resolves at once: a file whose track has entered and is still loading is kept and listed in `loaded` (it loads after a reparent), a file still waiting to enter is listed in `failed`. A swap of `editor.arrangement` ends the call with the same result (the editor is still in the document then, so a `daw-files-load-error` fires for each file that failed). `options.signal`: an abort rejects with its `reason` and removes every track the call added, for good, also one that enters after the abort.                                                                                                                                                 |
| `startRecording(stream?, options?)`       | `Promise<void>`            | Start a take on `options.trackId`, else the selected track. One take at a time: a call for another track while a take runs warns and starts nothing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `stopRecording()`                         | `Promise<void>`            | Stop and finalize the take; resolves when it has ended                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `pauseRecording()`                        | `void`                     | Pause recording                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `resumeRecording()`                       | `void`                     | Resume recording                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `updateTrack(trackId, partial, options?)` | `void`                     | Change a track's `name`, `volume`, `pan`, `panLaw` (`'mono'` or `'stereo'`; `'auto'` changes nothing on a track that has entered), `muted`, `soloed` (on the arrangement: the mixer fields of one call are one undo step, a rename another, undone first), `renderMode` or `spectrogramConfig`. `options.gesture` (`UpdateTrackOptions`): the mixer fields of every call that shares the id are ONE undo step, as a slider drag is (make one with `createMixerGesture()` from `@waveform-playlist/core`). The track control elements change the mix with it. No element is written: a `<daw-track>`'s properties show the change, its attributes do not. On a track still waiting to enter, it changes what the track enters with (no undo step, `gesture` changes nothing). A `volume` or `pan` that is invalid is left out with a warning; the other fields apply ([Number Attributes](#number-attributes)).                                                                                                                                                                                                                                                                                                                                                                                         |
| `reorderTrack(trackId, toIndex)`          | `void`                     | Move a track to a 0-based position in the arrangement's order, every track counted (those with no element too; `trackEl.index` and `editor.tracks` give the positions). No element moves. Undoable.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

**Events:**

| Event                    | Detail                                                                  | Description                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------ | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `daw-play`               | —                                                                       | Playback started                                                                                                                                                                                                                                                                                                                                                  |
| `daw-pause`              | —                                                                       | Playback paused                                                                                                                                                                                                                                                                                                                                                   |
| `daw-stop`               | —                                                                       | Playback stopped                                                                                                                                                                                                                                                                                                                                                  |
| `daw-seek`               | `{ time: number }`                                                      | Cursor position changed                                                                                                                                                                                                                                                                                                                                           |
| `daw-selection`          | `{ start, end }`                                                        | Selection region changed                                                                                                                                                                                                                                                                                                                                          |
| `daw-track-select`       | `{ trackId }`                                                           | Track selected: a timeline click, a pointerdown or focus in its strip or its custom controls row, or `selectedTrackId` set (not on a clear)                                                                                                                                                                                                                       |
| `daw-track-connected`    | `{ trackId, element }`                                                  | Track element connected to DOM                                                                                                                                                                                                                                                                                                                                    |
| `daw-track-ready`        | `{ trackId }`                                                           | The track's audio has loaded (its peaks are drawn a moment later), or the track asked for no audio. Fires again each time the track has loaded again after loading or failing (a clip added later, `retryTrack`)                                                                                                                                                  |
| `daw-track-error`        | `{ trackId, error }`                                                    | Every clip of the track failed to load (or was refused for its kind). The track stays in the editor; its clip is drawn failed where its length is known                                                                                                                                                                                                           |
| `daw-clip-ready`         | `{ trackId, clipId }`                                                   | A clip's audio has loaded                                                                                                                                                                                                                                                                                                                                         |
| `daw-clip-error`         | `{ trackId, clipId, error }`                                            | A clip's audio failed to load, the clip or a change to it was refused (a clip of the other kind than its track, one that would overlap another clip of its track, a time at the clip-time limit, or an audio clip run past its audio), or the arrangement removed it when its audio arrived (nothing of it left after its `offset`; its `<daw-clip>` stays on the page; `addClip()` of it rejects with the same error)                               |
| `daw-track-removed`      | `{ trackId }`                                                           | A track the editor held was removed: its `<daw-track>` taken out of the editor, or `removeTrack()` (a remove button included). Fired after the removal; not while the editor is out of the page. (With a handed-in arrangement that holds a page track's id, a page removal takes the own arrangement's track and `editor.tracks` still lists the handed-in one.) |
| `daw-clip-move`          | `{ clipId, trackId, delta }` (seconds)                                  | Clip moved                                                                                                                                                                                                                                                                                                                                                        |
| `daw-clip-trim`          | `{ clipId, trackId, boundary, delta }` (seconds)                        | Clip boundary trimmed                                                                                                                                                                                                                                                                                                                                             |
| `daw-clip-split`         | `{ originalClipId, leftClipId, rightClipId }`                           | Clip split at playhead. The left half keeps the clip's id (`leftClipId === originalClipId`), so a `<daw-clip>` follows its left half; `rightClipId` is the new clip                                                                                                                                                                                               |
| `daw-error`              | `{ operation, error }`                                                  | Playback or engine error                                                                                                                                                                                                                                                                                                                                          |
| `daw-recording-start`    | `{ trackId, stream }`                                                   | Recording started                                                                                                                                                                                                                                                                                                                                                 |
| `daw-recording-complete` | `{ trackId, audioBuffer, start, duration, offset }` (seconds)           | Recording finished, before the clip exists (cancelable)                                                                                                                                                                                                                                                                                                           |
| `daw-recording-clip-add` | `{ trackId, clipId }`                                                   | The take's clip is in the engine — address it with `updateClip` / `removeClip`                                                                                                                                                                                                                                                                                    |
| `daw-recording-error`    | `{ trackId, error }`                                                    | Recording failed                                                                                                                                                                                                                                                                                                                                                  |
| `daw-files-load-error`   | `{ file, error }`                                                       | File drop failed for a specific file                                                                                                                                                                                                                                                                                                                              |

**Parts.** `controls-row`: each row of the controls column, the strip's or a [custom one](#its-own-controls-row-slotcontrols), with the track's height, a 1px bottom border, the `--daw-controls-background` background and `overflow: hidden` (`daw-editor::part(controls-row) { border-bottom-color: … }`). The strip's own parts are forwarded as `track-controls-<part>` (see [`<daw-track-controls>`](#daw-track-controls)).

**Children and slots.** The editor assigns its children to its slots itself (manual slot assignment, redone after each render): a `<daw-track>` with a custom controls row is drawn in that row, a `<daw-track>` with `slot="controls"` content and no custom row is assigned to the editor's hidden slot and not drawn, and every other element and text child goes to the slot below the rows (where content other than a `<daw-track>` is drawn, as before). A `slot` attribute on a direct child of the editor is ignored: such a child is drawn below the rows like any other (before, it was not drawn). Comments are skipped.

**What the column does to custom content.** A custom row sits in the controls column, which:

- takes the wheel: a wheel over the column scrolls the editor, and its default is prevented when the editor scrolled, so a scrollable area in a row is not scrolled by the wheel while the editor can scroll;
- clips: the rows and the column's viewport are `overflow: hidden` and the column is moved with a transform, so a menu positioned in a row (`position: absolute` or `fixed`) is cut at the row. Put a menu in the top layer: `popover`, or a `<dialog>` opened with `showModal()`;
- drops focus: a focused element in a custom row loses focus to `<body>` when the row goes (a removal made on the arrangement, a handed-in arrangement holding its id, the row switching back to the strip).

---

## Data Elements

The whole lifecycle of these elements (pending, live, detached; what an attribute change, a property set, a move or a removal does in each state; the native element each case follows) is one table in [Element Lifecycle](../../docs/specs/web-components-migration.md#element-lifecycle-declaration-and-live-state-848). The sections below describe each element.

Data elements declare timeline content as HTML. Their children are light-DOM children (`trackEl.querySelectorAll('daw-clip')`, `clipEl.closest('daw-track')`): `<daw-clip>` has no shadow root, and `<daw-track>` has an open one that draws only its `slot="controls"` content (see [Its own controls row](#its-own-controls-row-slotcontrols)).

### `<daw-track>`

Declares a track. Must be a direct child of `<daw-editor>`.

**Attributes:**

| Attribute     | Type    | Default      | Description                                                                                                                                                                                                                                                                                                                                               |
| ------------- | ------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src`         | string  | —            | Audio file URL (single-clip shorthand)                                                                                                                                                                                                                                                                                                                    |
| `name`        | string  | `''`         | Track display name                                                                                                                                                                                                                                                                                                                                        |
| `volume`      | number  | `1`          | Track volume (0.0 to 1.0+)                                                                                                                                                                                                                                                                                                                                |
| `pan`         | number  | `0`          | Stereo pan (-1.0 left, 0 center, 1.0 right)                                                                                                                                                                                                                                                                                                               |
| `pan-law`     | string  | —            | The pan law the track enters with: `'mono'` (equal power, −3 dB per side at centre) or `'stereo'` (unity at centre, panning folds one channel into the other). Without it the track's first decoded audio decides, and the track keeps that law whatever clips follow. `'auto'` is the same as no attribute; any other value is not a declaration (one warning). Property: `panLaw`. `<daw-track-controls>` has no control for it: set the property from a control of your own |
| `muted`       | boolean | `false`      | Whether track is muted                                                                                                                                                                                                                                                                                                                                    |
| `soloed`      | boolean | `false`      | Whether track is soloed                                                                                                                                                                                                                                                                                                                                   |
| `kind`        | string  | `'audio'`    | `'audio'` or `'midi'`. What the track holds: every `<daw-clip>` must be of this kind (a clip with `src` is audio, a clip without is MIDI). A clip of the other kind is not added and is reported with `daw-clip-error`. A MIDI track mounts `<daw-piano-roll>` for each clip. Set it before the track is added; a later change is ignored with a warning. |
| `render-mode` | string  | `'waveform'` | How an audio track is drawn: `'waveform'` or `'spectrogram'`. Ignored on a MIDI track, which is always a piano roll. Any other value (the former `'piano-roll'` included) warns and is treated as `'waveform'`.                                                                                                                                           |

A number attribute that is invalid draws its default or is ignored: see [Number Attributes](#number-attributes).

When `src` is set without child `<daw-clip>` elements, a single clip spanning the full audio is created automatically.

**Attributes are the declaration; properties are live (#848).** The attributes say what the track starts with and are never written by the editor, like `<input value>`. While the arrangement played holds the track, the properties `name`, `volume`, `pan`, `panLaw` (`'auto'` until the track has audio; a law its first audio decided shows here and never in the `pan-law` attribute), `muted` (the stored mute; a take's mute is not shown) and `soloed` read it, and setting one, or changing its attribute, is a request to it, one undo step: `trackEl.volume = 0.5` reads back 0.5 at once, and the `volume` attribute keeps what the page wrote. Mix changes made together (in one synchronous run, before the next microtask) are one step; a rename is a step of its own; a value the arrangement already holds changes nothing. A property set before the track has entered is the value it enters with. `src`, `render-mode` and `spectrogramConfig` are the page's declaration only (`updateTrack()` changes what is drawn; read it from `editor.tracks`). `kind` is live: once the track has entered, `trackEl.kind` reads the kind it entered with, which cannot change; a later change of the property or the attribute logs a warning, and the attribute keeps what the page wrote. (`kind` reflects a set of the property, as `input.type` does; the default is not written onto the markup, and removing the attribute goes back to `audio`. The editor writes no attribute.)

**JS-only properties:** `index` (number): the track's position in the arrangement played (as `option.index`), `-1` when it is not in it.

#### Its own controls row: `slot="controls"`

Content marked `slot="controls"` inside a `<daw-track>` replaces the track's strip in the editor's controls column (#484): the editor draws the `<daw-track>` in that track's row, and the page's CSS lays the content out. The track elements in it need no `for`: they link to the `<daw-track>` they are in (see [Linking](#track-control-elements)).

```html
<daw-editor id="editor" track-reordering>
  <daw-track id="lead" name="Synth 1">
    <div slot="controls" class="row">
      <daw-track-grip></daw-track-grip>
      <daw-track-name></daw-track-name>
      <daw-mute-button></daw-mute-button>
      <daw-volume-slider></daw-volume-slider>
      <button popovertarget="fx-lead">FX</button>
      <div popover id="fx-lead">…</div>
    </div>
    <daw-clip src="/synth1.opus"></daw-clip>
  </daw-track>
</daw-editor>
```

**Only that content is drawn.** The `<daw-track>`'s shadow root holds one `<slot name="controls">` and nothing else, so any other content of a `<daw-track>` (text, an element without `slot="controls"`) is not drawn (before #484 it was drawn: below the editor's rows, or where a `<daw-track>` in no editor sat). Two or more `slot="controls"` children are drawn in DOM order.

**When the content is the row.** The row is custom while the track is live (in the arrangement played), its `<daw-track>` is a direct child of `<daw-editor>` and it has `slot="controls"` content; otherwise the row is the strip. Adding the first `slot="controls"` child switches the row to it; removing the last (or its `slot` attribute) switches it back. A track waiting to enter (no adapter yet) or detached has no row, and while a handed-in arrangement holds the track's id its row is the strip: in these cases the editor assigns the `<daw-track>` to its hidden slot and the content is not drawn. A `<daw-track>` with content inside a page element in the editor keeps the strip, its wrapper (and so the content) is drawn below the editor's rows, and the editor warns once (a custom row needs the `<daw-track>` directly inside the editor). A `<daw-track>` in no editor draws its `slot="controls"` content where it sits; the controls in it draw the track's declaration, disabled.

**Size.** The row has the track's height and a 1px bottom border (`daw-editor::part(controls-row)`). The `<daw-track>` in it is `display: block`, `height: 100%` and the size container (`container-type: size`), so a page `@container` rule on the content resolves against it (e2e in Chromium; Firefox and WebKit in a one-off run with a temporary config, 2026-11-30). Give the content `height: 100%` to fill the row; content taller than the row is clipped. See [What the column does to custom content](#daw-editor) for the wheel, menus and focus.

**Selection and reordering.** A pointerdown or a focus anywhere in a custom row selects its track (`daw-track-select`), as in the strip. The reorder drag moves the custom rows as it moves the strip's; a `<daw-track-grip>` in the content drags its track.

**The strip and your own buttons.** A `<daw-track-controls>` placed in the content, with no `trackId` and no `editor`, is supported: its eight elements link to the track by nesting, and the row selects the track. Give it `height: 100%` (it has `container-type: size`, so without a height it collapses), set its `reorderable` property from script for the grip and move buttons (the editor sets it only on its own strips), and give it `border-bottom: 0` if the row's border should be the only one (a strip keeps its own 1px border except in the editor's own rows). See `examples/dawcore-native/controls-slot.html` (`#pad`).

**Detached.** An element is linked to its track by id. When the arrangement no longer holds that id (an `arrangement.removeTrack` made by the app, or a Redo of one; a refusal) or a handed-in arrangement is set, the element is detached: it is not drawn, not in `editor.tracks`, its properties read its declaration, and a change on it changes nothing in the arrangement and logs a warning that names the element and the reason (an attribute change still updates the declaration, which the property then reads). It carries the custom state `detached`: `daw-track:state(detached) { … }` in CSS, `el.matches(':state(detached)')` in script (nothing is written to the DOM). The editor never adds it again; an Undo of the removal makes it live again. An Undo never takes out a page element's arrival: what the page adds is not an undo step (#994). (A `<daw-clip>` can still be detached by an Undo back to a state where its clip would overlap another clip of the track; see `<daw-clip>`.) Removing it and inserting it again declares a new track. Removing a `<daw-track>` removes its track and every clip its `<daw-clip>` children declared, also one that another track holds (an element left there by an Undo of a move), for good: no undo step, and no Undo or Redo brings them back. `editor.removeTrack()` (and `<daw-remove-track-button>`) removes the element as one undo step.

**The children of a detached `<daw-track>`.** A `<daw-clip>` (or the `<daw-track>` itself) that the page removes is gone for good, live or detached (a removal made through the arrangement, a refusal): it is taken out of the undo and redo states too, so no Undo or Redo brings it back, and no Redo is lost. A `<daw-clip>` added to a detached `<daw-track>` never enters, also after an Undo that brings the track back: it logs a warning and carries `:state(detached)`. (While a handed-in arrangement is played, the page's tracks are still in the editor's own arrangement: removing one of their elements takes its track or clip out of that one, for good in the same way.) (The rule follows `<track>` in `<video>`: removing the element removes what it declared.)

**Events:** `daw-track-update` `{ trackId, changed }` after a reflected property changes (not on the first render). `changed` names the properties of that update.

### `<daw-clip>`

Declares a clip within a track. Must be a direct child of `<daw-track>`.

**Attributes:**

| Attribute           | Type   | Default | Description                                                             |
| ------------------- | ------ | ------- | ----------------------------------------------------------------------- |
| `src`               | string | —       | Audio file URL                                                          |
| `peaks-src`         | string | —       | Pre-computed peaks URL                                                  |
| `start`             | number | `0`     | Start position on timeline (seconds)                                    |
| `duration`          | number | —       | Clip duration (seconds). Defaults to the rest of the audio, or of the notes, after `offset`. |
| `offset`            | number | `0`     | Offset into the audio file (seconds)                                    |
| `gain`              | number | `1`     | Clip volume multiplier                                                  |
| `name`              | string | `''`    | Clip name (shown in the clip header)                                    |
| `fade-in`           | number | `0`     | Fade in duration (seconds); declared only, not played yet               |
| `fade-out`          | number | `0`     | Fade out duration (seconds); declared only, not played yet              |
| `fade-type`         | string | `linear`| Fade curve type; declared only                                          |
| `midi-channel`      | number | —       | MIDI channel (0-indexed). Channel 9 = GM percussion.                    |
| `midi-program`      | number | —       | GM program (0-127). Used by `SoundFontToneTrack` for instrument lookup. |

A number attribute that is invalid draws its default or is ignored: see [Number Attributes](#number-attributes).

A clip plays a part of its source. An audio clip declared with a `duration` past the end of its audio is cut to the audio when it loads, with a console warning (one whose `offset` is at or past the end is removed, with `daw-clip-error`). A change to a loaded audio clip that would run it past its audio (its `offset` or `duration` set) changes nothing and is reported with `daw-clip-error` (a `RangeError`). A MIDI clip's source spans its notes, its window (`offset + duration`) and at least 1 s, so a MIDI clip may run past its last note, and a change of its `offset` or `duration` never runs it past its source.

**JS-only properties:**

| Property    | Type                     | Description                                                                                                                                                                                                                                            |
| ----------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `midiNotes` | `MidiNoteData[] \| null` | MIDI notes for this clip. Not reflected as an attribute (note arrays are too large). Live like the other properties (below): while the clip is in the arrangement it returns the arrangement's notes array (set a new array to change them; do not edit it in place), and setting it changes the clip, one undo step. A clip is treated as MIDI iff `midiNotes != null`. |

**Properties are live (#848).** As for `<daw-track>`: `start`, `duration`, `offset`, `gain`, `name`, `midiNotes`, `midiChannel` and `midiProgram` read the arrangement while it holds the clip (after a drag, `clipEl.start` is where the clip is; the `start` attribute keeps what the page wrote), and setting one is a request, one undo step (a clip still loading has its loading clip changed, and its audio loads into it). A request that would make the clip overlap another clip of its track changes nothing and fires `daw-clip-error` (#859: clips on a track do not overlap); so does a declared `<daw-clip>` that overlaps an earlier one when its track enters (the track enters with the others). The attributes are the declaration. A split keeps the clip's id on its LEFT half, so the element follows the left half. A detached `<daw-clip>` (its clip removed from the arrangement, an Undo back to a state where its clip would overlap another clip of the track, which a Redo undoes (#994), or a handed-in arrangement set) carries `:state(detached)`, as above. Removing a `<daw-clip>` removes its clip for good, with no undo step (#994); `editor.removeClip()` is one step. Appending a `<daw-clip>` to a track that has entered adds its clip with no undo step: in an older undo or redo state where it would overlap a clip of the track, it is left out. Moving it into another `<daw-track>` of the editor (`appendChild`, or `moveBefore()`, which keeps the element's state) moves its clip there as it is (its times and audio), one undo step; moved out of the editor, its clip goes. A track of the other kind refuses it, and so does a track where it would overlap another clip: nothing changes (no undo step), `daw-clip-error` fires and a warning is logged. Into a track still waiting to enter, the clip moves when that track enters: the track arrives with no undo step and the move is one step, so no Undo shows the clip in both tracks; into a detached track, the move is refused in the same way. The editor moves no element, also on an Undo or Redo of a move: a `<daw-clip>` is linked to its clip by id wherever it sits, so after an Undo of a move it stays in the new track's element and its properties read (and change) the clip in the old track; removing it removes that clip.

---

## Annotation Elements

Annotation elements let you attach a timeline of labeled regions (lyrics, chapter markers, transcription segments) to a `<daw-editor>`, with a synchronized timeline-lane view and text-panel view over the same underlying data.

**The markup is the declaration; the track holds the live annotations.** Each `<daw-annotation-track>` owns its annotations in a store. A `<daw-annotation>` child declares one: its `start`, `end`, `start-tick`, `end-tick` and `id` attributes and its text are what the page wrote, as `<input value>` is the default of `input.value`, and the library never writes them (a drag, a key, the tempo, a property set or an edit in `<daw-annotation-list>` leaves them as they were). Read live values from `annEl.start`, `end`, `startTick`, `endTick`, `annotationId` and `annEl.toAnnotationData()`, or from `track.annotations`; subscribe with `track.annotationStore.subscribe`; save from `track.annotations`, and restore by rendering `<daw-annotation>` elements. Details are under [`<daw-annotation>`](#daw-annotation).

### `<daw-annotation-track>`

Declarative annotation track. Its children stay light-DOM children; the element draws nothing itself (a shadow root with no slot, `display: none`) and writes no attribute or style on connect: a default stays off the markup, and removing an attribute goes back to its default. Owns its annotations (a store made with the element and kept for its life, also while the track is out of the page), the ephemeral selection state and the keyboard/navigation API. Children are `<daw-annotation>` elements that declare the annotations; the editor renders the timeline lane and `<daw-annotation-list>` renders the text panel from the track's store.

**Attributes:**

| Attribute           | Type    | Default  | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------- | ------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `editable`          | boolean | `false`  | Allow drag/resize of annotation boxes and boundary-editing shortcuts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `link-endpoints`    | boolean | `false`  | Snap adjacent annotation boundaries together; a moved edge moves the touching edge of its neighbour and stops at the neighbour's minimum duration. Without it, a neighbour is a hard stop                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `continuous-play`   | boolean | `false`  | `playActive()` plays past the annotation's end instead of stopping there                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `keyboard-controls` | boolean | `false`  | Enable keyboard navigation and boundary-editing shortcuts (capture-phase, see Key Patterns below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `box-label`         | string  | `'text'` | Lane box label mode: `'text'` (all text lines joined with spaces), `'id'` (the annotation's id, or its 1-based position when the id is a generated one), `'none'` (bare region bars). Only affects the timeline lane — `<daw-annotation-list>` always shows full text.                                                                                                                                                                                                                                                                                                                                                                       |
| `name`              | string  | `''`     | Display label for the editor's controls-column lane row (mirrors `<daw-track name>`). Empty renders a blank spacer.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `height`            | number  | `32`     | Height in pixels of the lane in the editor and of its row in the controls column; the beats grid starts below the sum of the lanes. Read as `<canvas height>` reads its attribute: HTML's integer rules (`"40px"` is 40, `"12.5"` is 12); a number set from JavaScript is cut to whole pixels. A value that gives no whole pixels from 1 to 2147483647 draws 32 and warns once per element; the property reports the height drawn, and the attribute keeps the page's text. Every property set writes the drawn value to the attribute (`null` draws and writes 32); removing the attribute goes back to 32. |

**JS-only properties:**

| Property              | Type                                        | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `activeAnnotationId`  | `string \| null`                            | Currently selected annotation id. Setting an unknown id warns and is ignored. Setting fires `daw-annotation-select`.                                                                                                                                                                                                                                                                                                                                                                                                      |
| `annotationShortcuts` | `AnnotationShortcutMap \| null`             | Key remap (`null` = defaults from `@waveform-playlist/core`)                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `annotations`         | `AnnotationData[]` (read-only)              | The live annotations in time order (by start tick in a tick-based track), as fresh mutable copies of the store's; a lone `startTick` or `endTick` shows                                                                                                                                                                                                                                                                                                                                                                   |
| `annotationStore`     | `{ getAnnotations, subscribe }` (read-only) | The store's read side. `getAnnotations()` returns a frozen array of frozen annotations that stays the same until a change (the shape of a `useSyncExternalStore` snapshot function); `subscribe(listener)` returns the unsubscribe function, and calls the listener with no argument (the React store's `{ renamed }` is not given: an element whose id changes is the rename). There is no write side: change annotations through the elements. The first read after a DOM change flushes it, which notifies subscribers |
| `annotationElements`  | `DawAnnotationElement[]` (read-only)        | Child elements: those of the track's kind in the store's order of their read times (core's `compareAnnotationOrder`), then any of the other kind (refused) in their own time order. Includes elements that are not in the store (pending, or detached), so it need not pair one to one with `annotations`                                                                                                                                                                                                                 |

**Methods:**

| Method                                                    | Description                                                                                                            |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `selectNext()`                                            | Select next annotation. No selection → selects first. Wraps at the end.                                                |
| `selectPrevious()`                                        | Select previous annotation. No selection → selects last. Wraps at the start.                                           |
| `selectFirst()` / `selectLast()`                          | Select first/last annotation                                                                                           |
| `clearSelection()`                                        | Deselect (sets `activeAnnotationId = null`)                                                                            |
| `playActive()`                                            | `editor.play(start, continuousPlay ? undefined : end)` for the active annotation; warns if no parent `<daw-editor>`    |
| `moveStartBoundary(deltaMs)` / `moveEndBoundary(deltaMs)` | Shift the active annotation's boundary by `deltaMs` milliseconds (requires `editable`; no-op with a warning otherwise) |

**Events:** `daw-annotation-track-connected` (`{element}`), `daw-annotation-select` (`{annotation: AnnotationData \| null}`), `daw-error` (`{operation: 'annotation-shortcut', key, error}`) — all bubble + compose.

Boundary edits (drag or `moveEndBoundary`) clamp `end` to the parent `<daw-editor>`'s timeline duration by default. Setting `<daw-editor indefinite-playback>` lifts that end bound entirely, so annotations may extend past the audio; in temporal mode (not beats mode) the editor's timeline width also extends to cover the furthest annotation end, keeping such annotations reachable/scrollable.

The library's own edits (an edge drag, `moveStartBoundary` / `moveEndBoundary` and the boundary keys, a text edit in `<daw-annotation-list>`, the tempo sweep) change the track's store and write nothing onto the elements. A drag works out each move over the store's current list, with its own earlier moves in it, and writes only the edges it moved, so a page change made during it (another annotation's text, say) is kept: an annotation the page added in the edge's path stops the edge, and with `link-endpoints` an edge that reaches a neighbour carries it along; some page changes cancel the drag (see "A change made elsewhere also cancels an annotation edge drag" under Undo and Escape During a Drag). A drag of a tick-based annotation moves whole ticks, and a carried neighbour's edge shares the dragged edge's tick, so the two meet exactly; where no whole tick fits (past the timeline's end with a tick longer than 0.1 s), the edge stays where it is. The seconds of tick-based annotations are derived from their ticks by the editor's tempo: the sweep runs after every change of the store, when the track is registered, and when `bpm`, `ppqn` or the tempo callbacks change (a `bpm` change does not sweep while the two tempo callbacks are both set).

### `<daw-annotation>`

Declarative annotation element. Its attributes and text content are the declaration of one annotation, and must be a direct child of `<daw-annotation-track>` to enter its store. The track keeps its annotations in time order (by start tick in a tick-based track), so the order of the children in the page does not matter. A track's annotations are all tick-based or all seconds-based, no annotation may end before it starts, and no two may overlap (they may touch): a child that would break one of these does not enter, and a set that would is refused (below).

**Attributes:**

| Attribute    | Type           | Default | Description                                                                                                                                                           |
| ------------ | -------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `start`      | number         | `0`     | Start time (seconds). A property set writes no attribute. An invalid value is ignored with a warning ([Number Attributes](#number-attributes)).                       |
| `end`        | number         | `0`     | End time (seconds). Same as `start`.                                                                                                                                  |
| `start-tick` | number \| null | `null`  | Musical start position (ticks). A property set writes no attribute. A value that is not a whole number of 0 or more written as digits is ignored with a warning.      |
| `end-tick`   | number \| null | `null`  | Musical end position (ticks). Same as `start-tick`.                                                                                                                   |
| `id`         | string         | —       | Standard HTML `id`. Names the annotation (`annotationId`); without one a generated `annotation-<uuid>` is used. Changing it on a live element re-keys the annotation. |

**Tick authority rule:** the annotation is tick-based (`isTickBased` returns `true`) iff BOTH `start-tick` and `end-tick` are set — `start`/`end` seconds then become a derived cache the host editor keeps fresh (clip `startTick` pattern; the editor's `AnnotationController.deriveSecondsCaches` sweep does the work). Setting only one of the two tick attributes is a half-configured state, treated as seconds-based and logged with a one-time warning per annotation. Tick-based boundary edits (drag, `moveStartBoundary`/`moveEndBoundary`) require a parent `<daw-editor>` for tempo conversion — without one, the edit is ignored with a warning.

Text content (light-DOM children) is the annotation's label — read via `.trim()`, split on `\n` into `AnnotationData.lines`.

**Pending, live and detached.** A `<daw-annotation>` that is not a direct child of a defined `<daw-annotation-track>` is *pending*: its properties read, and a set changes, its declaration, and the attributes and text it enters with. A direct child enters the track's store from its declaration (times, ticks, text, `id`) and is *live*: its properties read the store, and a number property or attribute set, a text change and an `id` change are requests to it. The attribute and text keep what the page wrote, and a value the number rules refuse changes nothing ([Number Attributes](#number-attributes)). An element whose `id` another element of the track holds does not enter, or its move into the track is refused: it is *detached*, `:state(detached)` matches it, it warns once and reads and changes its declaration only. So is an element whose annotation would break a rule of the track's list: overlap one that entered before it (touching is fine; the children are judged in DOM order), end before it starts, or be of the other kind than the track's annotations (a list is all tick-based, both ticks set, or all seconds-based); the warning names the rule, `[dawcore] daw-annotation "b": annotations "a" (0–1.5) and "b" (1–2) overlap; annotations may touch but not overlap. — not entered`. A seconds-based track is judged on the clip-time grid, a tick-based one on its ticks. A detached element does not enter by itself when the id is freed: remove it and add it again.

**What a page change does.**

- A number attribute or property set on a live element changes the store's annotation at once, and the list stays in time order. A set whose result would break a rule of the list (an overlap, an end before the start, a tick that makes the annotation tick-based in a seconds-based track) changes nothing and warns (`[dawcore] daw-annotation "b": … The change is refused.`), as a refused `<daw-clip>` change does. To move an annotation, set the far edge first. A move past a neighbour cannot be made by sets (each one would overlap it): remove the element, set its new times as attributes (a property set before the track has seen the removal is still a request to it), and append it in a later task.
- Setting an attribute or the text to the text it already has is not a change and makes no request, as an `<input>` whose value was edited keeps it when its `value` attribute is set again: re-setting `start="1"` on an element whose attribute is `1` does not undo a drag.
- A text change is a request: the annotation's `lines` become the new text. An `id` change re-keys the annotation (its values stay), and removing `id` goes back to the generated one. Text and `id` changes apply when the track next reads (the next read of the track or an element, or a microtask later), not at the set; a read flushes them first, so `el.textContent = 'x'; el.toAnnotationData().lines` reads `['x']`. A refusal, such as an `id` another annotation holds, is final at the end of the task: until then the element waits, so a framework that writes an id and reads in the same task gets no warning.
- In an editor, the seconds of a live tick-based annotation (both ticks set) are derived from its ticks: setting `start` or `end` is refused with a warning that names `startTick` / `endTick`. Outside an editor the set is a request. Setting `startTick` and then `endTick` on a seconds-based annotation makes it tick-based at the second set. Setting a tick to `null` (or removing its attribute) on a live tick-based annotation makes it seconds-based from its current seconds. Either change is refused with a warning while the track holds other annotations, which are of the old kind (a list is one kind); the annotation keeps the tick that was set before.
- Removing a live element removes its annotation; moving it into another `<daw-annotation-track>` moves the annotation with its live values (a move that is refused there drops it from the old track, where a refused `<daw-clip>` move leaves the clip live); moving it within its track changes nothing. An element taken out in one task and put back in a later one enters from its declaration, not with the edits made while it was live; a move inside one task, also through a fragment, keeps them.
- A track keeps its store while it is out of the page or moved, and still sees its children change.
- A property set before the element is defined wins over the attribute, as for the other elements.

**Serialising the markup does not carry edits.** `track.cloneNode(true)`, `outerHTML` and `innerHTML` give the declaration (the attributes and text as the page wrote them), as a cloned `<input>` gives its `value` attribute and not what was typed. Save from `track.annotations`.

**Frameworks: render the attributes once.** An app that copies `track.annotations` into its own state and renders it back into `start` / `end` has two owners: during an edge drag the framework sends the value of the previous move back as a request and the annotation jumps back. Give the elements their attributes when they are first rendered and read live values from the track.

**JS-only properties:**

| Property                               | Type                                                   | Description                                                                                                                                                                                                    |
| -------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `start`, `end`, `startTick`, `endTick` | `number`, `number`, `number \| null`, `number \| null` | Live: the store's values. Pending or detached: the declaration. A set follows the attribute's rules and writes no attribute                                                                                    |
| `isTickBased`                          | `boolean` (read-only)                                  | `true` iff both ticks are set                                                                                                                                                                                  |
| `toAnnotationData()`                   | `AnnotationData`                                       | A fresh copy of the live annotation (a lone tick included), else the declaration (ticks only when both are set)                                                                                                |
| `annotationId`                         | `string` (read-only)                                   | Live: the id of its annotation (a page `id` change applies at the next flush; a re-key that is refused keeps the old id until it succeeds). Otherwise the `id` attribute, else a generated `annotation-<uuid>` |

**Events:** `daw-annotation-connected` (`{annotationId, element}`, deferred one tick), `daw-annotation-update` (`{annotationId}`; fires on the element when its annotation's live values (`start`, `end`, ticks, text) change, whatever changed them: a page request, a drag move, a key, the tempo sweep, a text edit; once per synchronous run of the page's changes (it is dispatched from a microtask, so sets on either side of an `await` give two events), not on entry, not for a re-key alone, and not for a change of a pending or detached element's declaration) — both bubble + compose.

**Rendering:** draws nothing (a shadow root with no slot, `display: none`; it writes no `style`) — it's a data container, not a visual element. Its text stays a light-DOM child. No attribute or text of it is ever written (`start` and `end` default to 0 in the declaration, and a refused `start` / `end` (`start="abc"`) keeps the page's text, as does an invalid `start-tick` / `end-tick`; the property keeps the value it had, and `startTick` reads `null` when there was none). The editor's annotation lane and `<daw-annotation-list>` render views of the track's store.

### `<daw-annotation-list>`

Scrollable text panel (Shadow DOM) over a `<daw-annotation-track>`'s annotations. Linked via the `for` attribute (the track element's `id`) — reads the same store the editor's timeline lane draws from (it subscribes to it); no duplicate data.

**Attributes:**

| Attribute      | Type   | Default  | Description                                                                                                                                                                                                                                                                                                                                      |
| -------------- | ------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `for`          | string | `''`     | `id` of the target `<daw-annotation-track>`. Warns once if missing or pointing at the wrong tag; warning resets when `for` changes.                                                                                                                                                                                                              |
| `time-display` | string | `'time'` | `'time'`: m:ss.mmm clock times (unchanged). `'bars'`: `B.b – B.b` bar.beat ranges from the host editor's meter map (`this.track.closest('daw-editor')`). Falls back to time display, and warns once, when no host editor is resolvable; while the host editor is not defined yet it draws times without the warning, and bars once it is (#981). |

`time-display` is not written onto the markup when the page gave none; removing it goes back to `'time'`.

**Behavior:** each row shows the formatted time range and annotation text. Clicking a row selects it (`track.activeAnnotationId = id`) and seeks the editor to the annotation's start. When the target track is `editable`, row text becomes `contenteditable` — `Enter` commits (blur), `Escape` cancels and restores the original text; committing writes the annotation's text to the track's store: the `<daw-annotation>` element's own text is not changed (read the live text from `annEl.toAnnotationData().lines` or `track.annotations`). Auto-scrolls the active row into view on `daw-annotation-select`. While the host editor plays, the row of the annotation the playhead is in (`start <= time < end`) has the class `playing` and `aria-current="true"`; both are kept on pause and removed on `daw-stop`. The box of that annotation in the editor's lane (`.annotation-box`) carries the same class and attribute. Playback does not change `activeAnnotationId`.

CSS custom properties: `--daw-annotation-list-max-height` (default `240px`), `--daw-annotation-list-background`, `--daw-annotation-text-color`, `--daw-annotation-active-background`, `--daw-annotation-playing-background` (the playing row; default `rgba(196, 154, 108, 0.12)`).

```html
<daw-editor id="my-editor">
  <daw-annotation-track id="lyrics" editable link-endpoints keyboard-controls>
    <daw-annotation start="0.0" end="2.5">First line of lyrics</daw-annotation>
    <daw-annotation start="2.5" end="5.1">Second line of lyrics</daw-annotation>
  </daw-annotation-track>
  <daw-track src="/audio/vocals.mp3" name="Vocals"></daw-track>
</daw-editor>

<!-- Text list view linked to the same data via for/id -->
<daw-annotation-list for="lyrics"></daw-annotation-list>
```

---

## Visual Elements

Visual elements use Shadow DOM with canvas rendering.

### `<daw-waveform>`

Renders waveform data on canvas. Receives peak data as JS properties (not attributes).

Uses chunked rendering (1000px chunks) with virtual scrolling for performance. Only visible chunks are rendered. Dirty pixel tracking enables incremental updates without full redraws.

### `<daw-piano-roll>`

Renders MIDI notes on canvas — alternative to `<daw-waveform>` for clips on MIDI tracks (`<daw-track kind="midi">`). Auto-mounted by `<daw-editor>`; rarely instantiated directly.

Same chunked rendering pattern as `<daw-waveform>` (1000px chunks, virtual scrolling). Auto-fits the pitch range to the actual notes (± 1 note for breathing room), maps velocity to opacity (0.3 → 1.0), and respects `--daw-piano-roll-note-color` / `--daw-piano-roll-selected-note-color` / `--daw-piano-roll-background` CSS custom properties.

Properties (set by `<daw-editor>`): `midiNotes`, `length`, `waveHeight`, `samplesPerPixel`, `sampleRate`, `clipOffsetSeconds`, `visibleStart`, `visibleEnd`, `originX`, `selected`.

### `<daw-playhead>`

Animated vertical line showing current playback position. Uses `requestAnimationFrame` for smooth 60fps updates.

### `<daw-ruler>`

Time ruler with tick marks above the timeline. Shows hours:minutes:seconds labels with adaptive tick density based on zoom level.

### `<daw-selection>`

Visual overlay for the selected time region.

### `<daw-track-controls>`

The strip of one track in the editor's controls column, made of eight [track elements](#track-control-elements) linked to the track by `trackId` + `editor`: `<daw-track-name>`, `<daw-remove-track-button>`, `<daw-mute-button>`, `<daw-solo-button>`, `<daw-volume-slider>`, `<daw-pan-slider>`, and with `track-reordering` a `<daw-track-grip>` and two `<daw-move-track-button>`s. Fixed position: it does not scroll with the waveforms. The editor makes one per track whose row is not custom (see [Its own controls row](#its-own-controls-row-slotcontrols), "When the content is the row"). Consumers rarely create one: inside that content, where its elements link to the track by nesting, or anywhere with `trackId` + `editor`; one with no `trackId` + `editor` and no `<daw-track>` around it draws no name and its controls disabled.

Its controls draw the arrangement's mix, so they follow Undo and Redo, and change it through `editor.updateTrack`: one pointer drag on a slider, or one key press (a held key included), is one undo step; each Mute or Solo click is one step. Keyboard Undo (`<daw-keyboard-shortcuts undo>`) does not fire while a slider has focus; click elsewhere or press `Tab` first (#730). Mute is disabled while a take records onto the track.

**Selection.** A pointerdown or a focus anywhere in the strip (a control, its name, a button, `Tab`) selects its track through `editor.selectedTrackId`: one `daw-track-select`, nothing when it is selected already. A pointerdown on a disabled Mute selects too (Chromium).

**Words.** The elements in the strip have no content of their own, so every word comes from the editor's `trackControlStrings`: `M` and `S` shown, spoken `Mute, Kick` and `Solo, Kick`; `Volume` and `Pan` shown and spoken with the track's name; `100%`, `L30` / `C` / `R30` read out, spoken `100%`, `Left 30` / `Centre` / `Right 30`. The remove, grip and move buttons are named and titled `Remove track Kick`, `Drag to reorder track Kick`, `Move track up Kick`, `Move track down Kick` (`removeTrack`, `dragToReorder`, `moveTrackUp`, `moveTrackDown`); their symbols (`×`, `⠿`, `▲`, `▼`) are hidden from assistive technology. A track with an empty name is shown and spoken as `untitledTrack` (`Untitled`, `Mute, Untitled`, `Remove track Untitled`). No word is in capitals; add them with `::part` and `text-transform` (the spoken names keep the case they have).

**Parts.** The editor forwards the strip's parts as `track-controls-<part>`: `name`, `remove-control`, `grip-control`, `move-up-control`, `move-down-control`, `volume-label`, `volume-value`, `volume-control`, `pan-label`, `pan-value`, `pan-control`, `mute-control`, `solo-control`. For example `daw-editor::part(track-controls-volume-label) { color: … }`.

**Layout.** A grid of two columns (`minmax(50px, max-content)` and the rest): both sliders share the label column, which is as wide as the widest word and readout and at most 96px (a longer word ends in an ellipsis). With the English words and macOS's system font the column is about 63px (the author's run in Chromium, WebKit and Firefox, 2026-11-29). On short rows the pan slider is hidden first, then the volume slider (container queries on the strip's content height: at most 76px, then at most 60px).

**JS Properties (set by `<daw-editor>`, not attributes):**

| Property      | Type      | Default | Description                                                                                                                                        |
| ------------- | --------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `trackId`     | `string \| null` | `null` | The track the strip and its elements belong to |
| `editor`      | `Element \| null` | `null` | The `<daw-editor>`; its elements are linked to it |
| `reorderable` | `boolean` | `false` | Mirrors the editor's `track-reordering` attribute — shows the drag grip + move up/down buttons (on a strip in `slot="controls"` content, set it yourself) |

It dispatches no events and keeps no copy of the name, the position or the mix: its elements read them from the editor, the remove and move buttons call `editor.removeTrack` and `editor.reorderTrack`, and the grip starts the editor's reorder drag. Until this release it read the name and the position from its own `trackName`, `trackIndex` and `trackCount` properties and dispatched `daw-track-remove`, `daw-track-reorder` and `daw-track-reorder-grab` for the editor to act on; it also drew the mix from its own `volume`, `pan`, `muted` and `soloed` properties (and `recording`, in the `next` prereleases) and dispatched `daw-track-control`. All are gone (see [Upgrading](./README.md#upgrading)).

---

## Track Control Elements

`<daw-mute-button>`, `<daw-solo-button>`, `<daw-volume-slider>` and `<daw-pan-slider>` control one track's mix from anywhere on the page: a mixer panel, a toolbar, a dialog. `<daw-track-name>`, `<daw-remove-track-button>`, `<daw-move-track-button>` and `<daw-track-grip>` name, remove and move a track the same way (see [Name, remove and move](#name-remove-and-move)). The strip in the editor is made of these eight elements. Linking, a missing track and a detached editor work alike for all eight, except that a `<daw-track-grip>` is disabled while its editor is out of the page; the paragraphs from "Changing the mix" to "Colours" are about the four mix controls.

```html
<section aria-label="Mixer">
  <daw-mute-button for="vox"></daw-mute-button>
  <daw-solo-button for="vox"></daw-solo-button>
  <daw-volume-slider for="vox"></daw-volume-slider>
  <daw-pan-slider for="vox"></daw-pan-slider>
</section>

<daw-editor id="editor">
  <daw-track id="vox" name="Vocals" src="/vox.opus"></daw-track>
</daw-editor>
```

**Linking.** Three ways, tried in this order:

1. `for` names a `<daw-track>` by its DOM `id`, in the element's own tree (the document, or the shadow root it is in); the editor is that track's `<daw-editor>`.
2. `trackId` + `editor` name a track with no element, from JavaScript: `slider.trackId = await editor.addTrack(…); slider.editor = editor;`. When `for` is set too, `for` wins (with a warning).
3. With no `for` and no `trackId`, the element links to the `<daw-track>` it is nested in: the nearest one up the tree, through shadow roots (a control inside an app component's shadow root inside the track's [`slot="controls"` content](#its-own-controls-row-slotcontrols) finds it); a `<daw-editor>` on the way ends the search.

A `trackId` of `''` or `undefined` counts as not set. Inside a `<daw-track>`, `trackId` without `editor` leaves the element unlinked, with one warning. `editor` without `trackId` links by nesting when `editor` is the `<daw-editor>` that track is in; otherwise (another editor, or the track in no editor) the element is unlinked, with one warning that names both editors. So a framework may set `editor` on every control it renders and leave the track to nesting. These two warnings are given after the element's property changes of one task are applied, so `trackId` set and then `editor` in the same task never warns. A nested element is linked to the track's id like a `for` element: while a handed-in arrangement holds that id, it acts on the handed-in track.

The link is looked up again whenever it can change: the element connects or is moved (`moveBefore()` included; a nested element moves with its `<daw-track>`, so it follows its track into another editor), `for` / `trackId` / `editor` change, for a `for` element an element is added or removed in its tree or an `id` changes there, and `<daw-editor>` or `<daw-track>` gets defined. So the element may come before the editor in the HTML and be upgraded before the editor's code has loaded; a `<daw-track>` replaced by a new one with the same id (a framework re-render) is followed, as `<label for>` follows its control; a `<daw-track>` moved to another editor is followed there.

**No track.** An element that finds no track draws its control disabled (`<daw-track-name>` draws nothing) and has the custom state `unlinked` (`:state(unlinked)`). It does not warn while it waits (the track may be parsed or defined later); it warns once when `for` names an element that is defined and is not a `<daw-track>`, or when `editor` is an element that is not a `<daw-editor>` (and in the two nesting cases above). A `for` that names a `<daw-track>` in no editor, or an element nested in one, draws the track's declaration, disabled, without `:state(unlinked)`, and links when the track is put into an editor. A track removed (by the page or `removeTrack`), taken away by an Undo, or missing from the arrangement an `editor.arrangement` swap plays is unlinked too, and enabled again with the restored mix when it comes back. A control linked by `for` remembers the track it last found: an Undo of `removeTrack()` brings the track back with no `<daw-track>`, and the control follows it through its editor. An element with that id added later is followed instead; a new `for` forgets the track; a `<daw-track>` that is still in the tree under another `id` (the page renamed it) leaves the control unlinked.

**A detached editor.** While the editor is out of the page (reparented), its controls draw the kept arrangement's mix, and a change through one is drawn by another. The remove and move buttons work on it; a `<daw-track-grip>` is disabled (a drag needs the editor's drawn rows) and is enabled again when the editor is back. A control linked by `for` follows the track it remembered (its `<daw-track>`, inside the editor, is no longer in the control's tree) and finds the element again when the editor is back.

**Changing the mix.** A click or a slider move calls `editor.updateTrack(trackId, …)`, as an app's own control would; the element keeps no copy of the mix and draws what the editor reports, so it follows Undo, Redo and any other change. One pointer drag or one key press (a held key included) on a slider is one undo step; each Mute or Solo click is one. A change refused by the editor does not stay on the slider. On a track still waiting for the adapter, a change goes to its declaration (what it enters with). Mute is disabled while a take records onto its track (it plays muted then). A control on the page does not select the track (the strip does, and a custom controls row does). The elements fire no events of their own: the inner control's `click` and `input` reach the page from the host; read the mix from `editor.tracks` or `editor.arrangement`.

**Words.** Each word has three sources, in this order: the element's own; the editor's `trackControlStrings`; English.

| | Mute / Solo | Volume | Pan |
| --- | --- | --- | --- |
| Visible word: the text content, trimmed (whitespace only counts as none) | `M` / `S` (`mute`, `solo`) | `Volume` (`volume`) | `Pan` (`pan`) |
| Readout: `formatValue` | — | `100%` (`formatVolume`) | `L30` / `C` / `R30` (`formatPan`) |
| Spoken value (`aria-valuetext`): `formatValueText` | — | `100%` (`formatVolumeText`) | `Left 30` / `Centre` / `Right 30` (`formatPanText`) |

The element follows later changes to its content, a text node's data included (a framework switching language).

A readout formatter given without its text formatter, on the element or in the strings, is spoken too: an app's `-6 dB` is never spoken as `50%`. Only English pairs the pan abbreviation with words (`L30` is read as letters).

**Spoken name** (`aria-label` on the inner control), the first that applies:

1. `label` (attribute or property);
2. the element's content and the track's name: `Muet, Vocals`;
3. the editor's `muteLabel` / `soloLabel` / `volumeLabel` / `panLabel`, a function of the track's name;
4. the word the app gave in `trackControlStrings` and the track's name: `{ mute: 'Stumm' }` alone speaks `Stumm, Vocals`;
5. English: `Mute, Vocals`, `Solo, Vocals`, `Volume, Vocals`, `Pan, Vocals` (never `M, Vocals`).

A track with an empty name is named with the `untitledTrack` word (`Mute, Untitled`; a label function is called with it). With no track (unlinked, or linked to a track that was removed) each is the word alone, and no label function is called. `label` is a fixed string: rewrite it when the track is renamed. Mute's and Solo's `title` (tooltip) is the spoken name, for sighted users of a one-letter button; Chromium also exposes it as the button's description, the same words as its name (accessibility tree, 2026-11-29).

**`editor.trackControlStrings`** (`DawTrackControlStrings`; English for each key left out):

| Key | Type | English |
| --- | --- | --- |
| `volume`, `pan` | `string` | `Volume`, `Pan` |
| `mute`, `solo` | `string` | `M`, `S` |
| `muteLabel`, `soloLabel`, `volumeLabel`, `panLabel` | `(trackName) => string`, optional | none: the spoken-name order above |
| `formatVolume`, `formatPan` | `(value) => string` | `100%`; `C` / `L30` / `R30` |
| `formatVolumeText`, `formatPanText` | `(value) => string` | `100%`; `Centre` / `Left 30` / `Right 30` |
| `untitledTrack` | `string` | `Untitled`: shown and spoken for a track with an empty name |
| `removeTrack`, `moveTrackUp`, `moveTrackDown`, `dragToReorder` | `(trackName) => string` | `Remove track <name>`, `Move track up <name>`, `Move track down <name>`, `Drag to reorder track <name>` |

A function that throws or returns no string falls back to its English default, with one warning for that function (a label function goes on to step 4). The same holds for an element's `formatValue` and `formatValueText`, and for a value there that is not a function (a falsy value counts as unset). A word that is empty or only spaces counts as not given. A track declared, added or renamed (`updateTrack`, `trackEl.name`) with no name stores an empty name (`trackEl.name` and `editor.tracks[i].name` read `''`); a name that is not a string (`0`, `false`) is stored as `''` too (`editor.tracks[i].name` reads `''`). The elements and the clip header show `untitledTrack` for it. Warnings and error messages, which are for developers, keep the English `Untitled`.

**Attributes and properties** (each element):

| | Type | Description |
| --- | --- | --- |
| `for` (attribute and property) | `string` | The DOM id of the `<daw-track>` |
| `label` (attribute and property) | `string` | Replaces the spoken name (not on `<daw-track-name>`) |
| `trackId` (property) | `string \| null` | A track with no element (with `editor`) |
| `editor` (property) | `Element \| null` | The `<daw-editor>` of `trackId` (upgraded or not) |
| `formatValue` (property, sliders) | `(value) => string` | The readout |
| `formatValueText` (property, sliders) | `(value) => string` | The spoken value |
| `direction` (attribute and property, `<daw-move-track-button>`) | `'up' \| 'down'` | The way it moves the track; default `up` (another value is `up`, with one warning) |

Nothing else is an attribute, and the element writes none of its own. A property set before the element is defined is kept.

**Parts and states.** `part="control"` (the inner `<button>` or `<input type="range">`), and on the sliders `part="label"` (the word) and `part="value"` (the readout). `:state(pressed)` on a pressed Mute or Solo (`::part(control)` cannot be combined with an attribute selector, so style a pressed button with `daw-mute-button:state(pressed)::part(control)`), `:state(unlinked)` with no track. A slider is `display: flex` (word and readout, then the input); the strip lays its two sliders on a shared grid.

**Focus.** The shadow root delegates focus: `element.focus()` focuses the inner control, and a click on the word, the readout or the padding focuses it too, as a click on a `<label>` does. A focused slider keeps every key (see [Focused controls keep their keys](#daw-keyboard-shortcuts)): after a click on its word, `Space` and Undo go to the slider until focus moves. A focused control that becomes disabled (an Undo that removes its track) loses focus to `<body>` (Chromium).

**Colours.** The elements use the strip's `--daw-controls-text` and its dark-page tints (`rgba(255, 255, 255, …)` button backgrounds, borders and slider tracks, a faint word and readout). On a light page those nearly vanish: set your own with `::part` until the palette is themable (#493).

### Name, remove and move

`<daw-track-name>`, `<daw-remove-track-button>`, `<daw-move-track-button>` and `<daw-track-grip>` (#484) are the strip's other parts, usable anywhere on the page and linked like the mix controls (`for`, or `trackId` + `editor`):

```html
<div class="my-row">
  <daw-track-grip for="vox"></daw-track-grip>
  <daw-track-name for="vox"></daw-track-name>
  <daw-move-track-button for="vox" direction="up"></daw-move-track-button>
  <daw-move-track-button for="vox" direction="down"></daw-move-track-button>
  <daw-remove-track-button for="vox"><svg aria-hidden="true">…</svg></daw-remove-track-button>
</div>
```

| Element | Draws | Does | Disabled |
| --- | --- | --- | --- |
| `<daw-track-name>` | the track's name (a waiting track's, or a `<daw-track>`'s in no editor: its declaration), `untitledTrack` for an empty one; nothing while unlinked | nothing: text, not a control (it takes no focus) | — |
| `<daw-remove-track-button>` | its content, else `×` | click: `editor.removeTrack(trackId)` | unlinked; no editor (a `<daw-track>` in no editor) |
| `<daw-move-track-button direction="up\|down">` | its content, else `▲` / `▼` | click: `editor.reorderTrack(trackId, index - 1)` / `index + 1` | as the remove button; `track-reordering` off; a track waiting to enter; at the first (up) or last (down) place |
| `<daw-track-grip>` | its content, else `⠿` | pointerdown: starts the editor's reorder drag of the track | as the remove button; `track-reordering` off; a track waiting to enter; its editor out of the page |

**Content and spoken name.** The three buttons draw their content (a word, an `<svg>` icon: the default slot), else the symbol, which is hidden from assistive technology. Their spoken name and `title` are `label`, else the editor's `removeTrack` / `moveTrackUp` / `moveTrackDown` / `dragToReorder` of the track's name (`Remove track Kick`), with `untitledTrack` for an empty name or no track. The content does not replace the spoken name, as it does for a mix control's word: an icon has no word to speak, so a translated name goes in `label` or `trackControlStrings`.

**At the click.** The position and `track-reordering` are read from the editor when a button is drawn and again at its click (the grip's pointerdown): two clicks before it redraws move the track two places, never past the end, and a second click on a remove button whose track is gone does nothing.

**The grip.** A grip anywhere on the page drags its track's row in the controls column by the pointer's movement; the release moves the track (one undo step), and Escape cancels (see [Undo and Escape During a Drag](#undo-and-escape-during-a-drag)). A grip removed or moved while its drag is in progress (a framework re-render) gets no `pointerup`: it cancels the drag, and the next drag starts as usual. A grip whose link changes during its drag (to another track, editor or `<daw-track>` element, or to none: a change of `for`, `trackId` or `editor`, or the linked `<daw-track>` replaced or removed) cancels it too, in the editor where it began. Turning `track-reordering` off cancels a drag in progress (any value set on `trackReordering` is read as a boolean). An editor in the page with no layout (`display: none`, a closed `<details>`) leaves the grip enabled, and a press on it starts no drag. The grip acts on a pointerdown only: a click or a key press on it does nothing (the move buttons are the keyboard's way).

**Parts, states and focus.** `<daw-track-name>`: `part="name"` (the text, with the name as its `title`). The buttons: `part="control"` (the inner `<button>`), and focus is delegated to it (`element.focus()`). All four have `:state(unlinked)` with no track. A disabled grip or move button is dimmed. They fire no events of their own and do not select the track (the strip does, and a custom controls row does).

---

## Transport Elements

Transport elements provide playback controls. They find their target editor via the `for` attribute on the parent `<daw-transport>`.

### `<daw-transport>`

Container for transport buttons. Resolves the target `<daw-editor>` via `for` attribute.

**Attributes:**

| Attribute | Type   | Description                             |
| --------- | ------ | --------------------------------------- |
| `for`     | string | ID of the target `<daw-editor>` element |

### `<daw-play-button>`

Starts playback. Must be inside a `<daw-transport>`.

### `<daw-pause-button>`

Pauses playback, preserving position.

### `<daw-stop-button>`

Stops playback and returns to the beginning.

### `<daw-record-button>`

Starts recording on the selected track (`<daw-stop-button>` stops it). Requires `recordingStream` to be set on the editor.

---

## Keyboard Shortcuts

### `<daw-keyboard-shortcuts>`

Render-less element that adds keyboard shortcuts to the editor. Must be inside a `<daw-editor>` (it finds it with `closest()`). Inside an editor that is not defined yet, the preset shortcuts start once it is (#981); `customShortcuts` work from the start.

**Attributes:**

| Attribute   | Type    | Default | Description                                            |
| ----------- | ------- | ------- | ------------------------------------------------------ |
| `playback`  | boolean | `false` | Enable default playback shortcuts (Space = play/pause, Escape = stop, 0 = rewind to start) |
| `splitting` | boolean | `false` | Enable split shortcut (S = split at playhead)          |
| `undo`      | boolean | `false` | Enable undo/redo (Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z); they do nothing while a clip or track drag is in progress |

**JS Properties (for custom key bindings):**

| Property             | Type                   | Description                   |
| -------------------- | ---------------------- | ----------------------------- |
| `playbackShortcuts`  | `PlaybackShortcutMap`  | Custom playback key bindings (the three map types are exported from `@waveform-playlist/core`) |
| `splittingShortcuts` | `SplittingShortcutMap` | Custom splitting key bindings |
| `undoShortcuts`      | `UndoShortcutMap`      | Custom undo/redo key bindings |
| `customShortcuts`    | `KeyboardShortcut[]`   | Your own shortcuts, matched before the presets and before the keys of `<daw-annotation-track keyboard-controls>`: one on a built-in combination runs in its place |

**Escape and the annotation keys.** With the `playback` preset and a `<daw-annotation-track keyboard-controls>` on the page, Escape goes to Stop while the editor is playing (the selection stays); while it is not playing (stopped or paused), Escape deselects a selected annotation, and with none selected it is Stop's.

**A binding is exact about Ctrl, Cmd and Alt.** `true` must be held; unset or `false` must not be, so the presets and `{ key: 'k' }` are the key alone and leave Cmd+K to the browser. Shift left unset matches either state (Shift changes the key itself: `?`, `{`); Space and S name `shiftKey: false`. The presets are core's `DEFAULT_PLAYBACK_SHORTCUTS`, `DEFAULT_SPLITTING_SHORTCUTS` and `DEFAULT_UNDO_SHORTCUTS`, the bindings React's `<KeyboardShortcuts>` uses. A remapped undo or redo that names neither Ctrl nor Cmd runs with either.

**Focused controls keep their keys.** A shortcut does not fire when the focused control uses the key itself, however it got focus: text fields, sliders, `<select>` and `contenteditable` keep every key; `Escape` closes an open modal dialog; `Space` and `Enter` go to a focused `<button>` or `<summary>`, and `Enter` to a focused link. While a slider or other input has focus no shortcut fires at all, including `S` (split) and undo/redo. A control you clicked still has focus: after clicking M, `Space` toggles M again, and after clicking `<daw-play-button>`, `Space` presses Play again and does not pause. `Space` is play/pause when focus is not on a control (click the timeline, or press `Tab`). The check looks through shadow DOM, so it covers the track control elements (in the strip or on the page) and the transport buttons, and `<daw-annotation-track keyboard-controls>` applies the same rule to its own shortcuts.

## Number Attributes

A number attribute keeps the page's text: no element writes it back, and `getAttribute` returns what the page wrote. What an invalid value does depends on what the number does (#980):

| Attributes                                                                                                                                                                                                           | The text is read                                                                                                                                                   | An invalid value                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `<daw-editor>` `wave-height` (whole pixels from 1, default 128), `clip-header-height` (from 1, default 20); `<daw-player>` `wave-height` (from 1, default 128)                                                       | by HTML's integer rules, as `<canvas height>` reads it: the leading digits (`"64px"` is 64, `"24.9"` is 24); unlike `<canvas>`, 0 is invalid                       | draws the default, with a warning                                                                           |
| `<daw-editor>` and `<daw-player>` `bar-width` (above 0, default 1), `bar-gap` (0 or more, default 0); `<daw-editor>` `samples-per-pixel` (above 0, default 1024), `ticks-per-pixel` (above 0, default 24)            | by HTML's float rules, as `<meter value>` reads it: the leading number (`"2.5px"` is 2.5, `"1e2"` is 100)                                                          | draws the default, with a warning                                                                           |
| `<daw-player>` `playback-rate` (default 1)                                                                                                                                                                           | by HTML's float rules                                                                                                                                              | text that is no number plays at 1, with a warning; a number outside 0.25–4 is clamped there, with a warning |
| `<daw-annotation>` `start`, `end`; `<daw-clip>` `start`, `duration`, `offset`, `gain`, `fade-in`, `fade-out`; `<daw-track>` `volume` (each 0 or more); `<daw-track>` `pan` (-1 to 1); `<daw-editor>` `bpm` (above 0) | only text that is all a number, as `<input type=range value>` takes it: `"1.5"`, `"-0.5"`, `".5"`, `"1e2"`; not `"1.5s"`, `"12o"`, `"2,5"`, `" 1"`, `"+1"` or `""` | ignored, with a warning: the value stays as it was                                                          |
| `<daw-annotation>` `start-tick`, `end-tick` (0 to 2^53 − 1); `<daw-clip>` `midi-channel` (0–15), `midi-program` (0–127); `<daw-editor>` `ppqn` (1 to 2^53 − 1)                                                       | only a whole number written as digits: not `"480.5"`, `"1e2"`, `"+5"` or `"9x"`                                                                                    | ignored, with a warning: the value stays as it was                                                          |

**Why two rules.** A number that only changes how something is drawn follows the native elements: `<canvas height="abc">` draws its default height, and `canvas.height` reports it. A number that places, mixes or shapes something does not fall back, since a fallback would move a clip or an annotation to 0, put a track back to unity volume, remove a fade (once fades play, #489), or change the tempo or the tick resolution (which moves clips and tick-based annotations): a typo is refused and changes nothing, on a live element too (no request to the arrangement, no undo step). These numbers take only text that is all a number, so `bpm="12o"` is refused rather than read as 12.

**No value.** Removing the attribute goes back to the default, without a warning: the default drawn, or for a data value the default asked for (`start` 0, `gain` and `volume` 1, `pan` 0, `bpm` 120, which is a tempo change like any other, `ppqn` 960; the ticks and MIDI values go back to none). Removing `duration` asks for 0, the default length: a clip that enters takes the rest of its source after `offset` (an audio clip the rest of its audio; a MIDI clip the rest of its notes' span, which lasts at least 1 s, and it is refused when `offset` is at or past the span's end), and a clip already in the arrangement keeps the length it has.

**Properties.** A property set follows the same rules: a string set from code is read as the attribute is (`clipEl.start = "1.5"`), and a number the element cannot use (`NaN`, a negative volume, `1.5` for a tick, a MIDI value or `ppqn`) draws the default or is refused. `undefined` is refused for the data values, with a warning (a typo such as `clipEl.start = cfg.strat` moves nothing), and draws the default for the drawn ones; `null` asks for the default, as removing the attribute does (`<daw-annotation>` `start` / `end` then go back to 0, and a live annotation's seconds are requested as 0; the attribute is not written). A number of pixels is cut to whole (`editor.waveHeight = 64.7` draws 64, as `canvas.height = 64.7` does). A property set never writes the attribute, except where the element reflects it: `<daw-annotation-track height>` (every set writes the drawn height). `<daw-annotation>` `start`, `end`, `start-tick` and `end-tick` write nothing on a set from code (until #983 they did). A refused set writes nothing. `height` follows the first rule (whole pixels from 1, default 32; see its row).

**The editor's methods.** `addTrack`, `updateTrack`, `addClip` and `updateClip` check the same numbers by the same rules (a track's `volume` and `pan`; a clip's `start`, `duration`, `offset`, `gain`, `midiChannel`, `midiProgram`, and `fadeIn` / `fadeOut` in `addTrack` and `addClip`, since `updateClip` does not change the fades): a field the rules refuse is left out, with a warning that names the call (`editor.updateTrack volume "abc" is invalid — ignored`), and the other fields apply; an added track or clip takes the default for it. A field that is `undefined` is not given.

---

## Architecture

```
<daw-editor>                    ← Orchestrator (Shadow DOM)
  ├── <daw-keyboard-shortcuts>  ← Render-less, light DOM
  ├── <daw-track>               ← Data element; Shadow DOM with one slot (controls); children stay light DOM
  │     ├── <daw-clip>          ← Data element, light DOM
  │     └── [slot="controls"]    ← The page's content: the track's row in the controls column
  ├── <daw-track-controls>      ← Visual, Shadow DOM (auto-generated, one per track whose row is not custom)
  │     └── <daw-track-name>, <daw-remove-track-button>, <daw-track-grip>, <daw-move-track-button>,
  │         <daw-mute-button>, <daw-solo-button>, <daw-volume-slider>, <daw-pan-slider>
  ├── <daw-waveform>            ← Visual, Shadow DOM (auto-generated; render-mode="waveform")
  ├── <daw-piano-roll>          ← Visual, Shadow DOM (auto-generated; kind="midi")
  ├── <daw-playhead>            ← Visual, Shadow DOM (auto-generated)
  ├── <daw-ruler>               ← Visual, Shadow DOM (auto-generated)
  └── <daw-selection>           ← Visual, Shadow DOM (auto-generated)

<daw-transport for="editor">    ← Light DOM container
  ├── <daw-play-button>         ← Walks up to <daw-transport>
  ├── <daw-pause-button>
  ├── <daw-stop-button>
  └── <daw-record-button>
```

**Data elements** (`<daw-track>`, `<daw-clip>`) keep their children in the light DOM. They declare the editor's own arrangement: the editor reads them when a track enters, never writes their attributes and never moves them (a DOM move of a `<daw-track>` is a reorder request: it is placed after the track of the `<daw-track>` before it, one undo step; an Undo of a reorder moves no element). Adding a `<daw-track>` or `<daw-clip>` is not an undo step, and removing one is for good ([Undo and the Mix](#undo-and-the-mix)). Their properties read the arrangement. `<daw-clip>` renders nothing; `<daw-track>` renders only its `slot="controls"` content (in its controls row, or where it sits when it is in no editor).

**Visual elements** (`<daw-waveform>`, `<daw-piano-roll>`, `<daw-playhead>`, `<daw-ruler>`, `<daw-selection>`, `<daw-track-controls>`) use Shadow DOM and are created internally by the editor. Consumers don't create these directly, except `<daw-track-controls>`, and that rarely: inside a track's `slot="controls"` content, where its elements link by nesting, or anywhere with `trackId` + `editor`. The editor mounts `<daw-waveform>` or `<daw-piano-roll>` per clip based on the parent `<daw-track>`'s `render-mode` attribute.

**The `hidden` attribute** hides `<daw-editor>`, `<daw-track-controls>`, the eight track elements, `<daw-player>` and `<daw-annotation-list>`: each sets `display` on `:host`, which would override the browser's `[hidden] { display: none }`, so each also has `:host([hidden]) { display: none; }` (#848).

**Transport elements** are light DOM. The `<daw-transport>` container resolves the target editor via `document.getElementById(this.getAttribute('for'))`. Button elements walk up to the closest `<daw-transport>` to find their target.

## Engine Lifecycle

1. Import `@dawcore/components` registers all custom elements. A `<daw-editor>` owns an arrangement (`createArrangement()` from `@waveform-playlist/engine`) from the moment it is created.
2. Setting `editor.adapter` on a connected editor (or connecting an editor that has one) builds the `EditorEngine` on that arrangement. Without an adapter, tracks wait.
3. `<daw-track>` connects to the DOM → dispatches `daw-track-connected` → enters the arrangement at its DOM position, each audio `<daw-clip>` as a loading clip. The arrangement fetches and decodes; `daw-clip-ready` / `daw-track-ready` (or `daw-clip-error` / `daw-track-error`) follow. Whether `<daw-editor>` is defined before or after its `<daw-track>` and `<daw-annotation-track>` children no longer matters (#981): an editor defined in a later task (a page that defines the data elements in an earlier script, or whose editor script loads later) registers the ones already inside it when it connects, and an `editor.arrangement` set before the definition is played (a value that is not an arrangement is reported with `reportError()`, and the editor plays its own). A `<daw-clip>` defined after its track entered enters when it is defined, with no undo step, like a clip the page appends (#994). Until then the editor is a plain element and counts as no editor: `<daw-annotation-track>`'s `playActive()` warns that it is not defined yet, the `<daw-track>` effects methods throw (`effects` is `[]`, `getEffectsState()` resolves `[]`), and `<daw-keyboard-shortcuts>` and a `<daw-annotation-list time-display="bars">` wait for the definition.
4. A clip still loading is drawn dimmed where its length is known (a `duration`, or its `peaks-src` `.dat`); a clip whose audio failed stays, drawn failed where its length is known, until `retryTrack(trackId)` loads it or the app removes the track.
5. Waveforms render from peaks as each clip loads (no play required)
6. First play click resumes `AudioContext` (user gesture requirement)

## Undo and Escape During a Drag

**Undo and redo do nothing while a drag is in progress (#848).** From the moment a clip move or trim has moved past the 3 px drag threshold, or a track-reorder grip is grabbed, until the pointer is released or the drag is cancelled, `editor.undo()` and `editor.redo()` return without doing anything, and so do the `<daw-keyboard-shortcuts undo>` keys. The drag does not change `editor.canUndo` / `canRedo`: an Undo button stays enabled, and pressing it does nothing. A clip that is pressed but not yet moved is not a drag: undo works, and a drag that follows starts from the clip as the undo left it and is one undo step. An annotation edge drag does not block undo either: annotations are not in the undo history (there is no undo of annotation edits). `editor.engine.undo()` is not blocked.

**Escape cancels a drag and does nothing else.** During a clip move, a clip trim, a track-reorder drag or an annotation edge drag, Escape puts everything back as it was when the drag began, as a `pointercancel` does, and the rest of the pointer's travel is ignored. The editor listens on `window` in the capture phase and calls `preventDefault()` on that Escape, so `<daw-keyboard-shortcuts playback>` does not also stop playback and `<daw-annotation-track keyboard-controls>` does not deselect. With no drag left, Escape works as it does without one: while the editor is playing it stops (`<daw-keyboard-shortcuts playback>`); not playing, a selected annotation is deselected first, then Escape is Stop's. A clip or annotation pressed but not yet moved is not a drag, so Escape goes to the shortcuts then. An Escape your own code calls `preventDefault()` on before the library's listeners run switches off Stop (`<daw-keyboard-shortcuts>`, a `document` listener) and the annotation deselect (`<daw-annotation-track keyboard-controls>`, a `document` capture listener) the same way. Disconnecting the editor in the middle of a drag, or of a press, cancels it.

**A change made elsewhere cancels a drag when it changes what is dragged.** A drag writes nothing to the arrangement until its release (a move is one `moveClip`, a trim one `trimClip`, a reorder one `reorderTrack`). When the app or an agent changes the arrangement during the drag (`arrangement.undo()`, `reorderTrack`, `removeTrack`), the change goes through, and the drag is cancelled, as a `pointercancel` would, when the dragged clip is gone or no longer where it was when the drag began, or the dragged track is gone, a track came or went, or the track order changed (so a track that enters during a track drag cancels it). A mix change, another clip loading or an edit of another clip let the drag go on.

**A change made elsewhere also cancels an annotation edge drag (#983).** An annotation edge drag is cancelled, as Escape does it, when the page changes the `id` of any annotation of the track, when any annotation of the track leaves it (removed, or moved into another track), and when the tempo changes during it (`ppqn` or the tempo callbacks; `bpm` too, except while the two tempo callbacks are both set). A removal or a move applies after every touched edge is put back; a rename applies first and the edges are put back right after it, so the end state is the same. When putting the edges back would overlap an annotation that entered during the drag (one the page added, or a waiting child that the drag made room for), an Escape or a cancel writes nothing and warns (`[dawcore] annotations … overlap; … The change is refused.`), and the edges stay where the drag left them. "Any annotation of the track" means any the track held when the drag began; one added during the drag does not cancel it, and a page change to another field (a text, another annotation's edge) is kept. A drag also ends as a cancel when its own annotation is removed.

## The Arrangement

`editor.arrangement` is the one object an app or an AI agent needs to drive the editor: the tracks, the clips, the mix, undo and loading (see the engine guide, "The Arrangement"). Reading it returns the arrangement the editor plays. By default that is the editor's own: the `<daw-track>` children declare its content, and the editor's methods (`addTrack`, `updateTrack`, `reorderTrack`, `addClip`, `updateClip`, `removeTrack`, `removeClip`) change it as calls on the arrangement.

**Handing one in** (`editor.arrangement = createArrangement({ tracks })`) plays it alone, as `video.srcObject` replaces `<source>` children: the children are not added to it, they are detached while it is set, and a `<daw-track>` the page adds meanwhile waits for the own arrangement. The editor's methods change the arrangement handed in. `editor.arrangement = null` goes back to the own arrangement with what it held, its history included. The editor never disposes or clears an arrangement it was handed. A value that is not an arrangement throws a `TypeError`.

**How long a load may take** is an option of the arrangement, not of the editor. The editor's own arrangement has the defaults: a download that receives no data for 30 seconds fails (`daw-clip-error`, with an `Error` whose `name` is `'TimeoutError'`; `retryTrack(trackId)` loads it again), a download that keeps arriving is never cut off, and there is no limit on the total time. There is no attribute for these, so tracks declared in markup always load with the defaults. An arrangement handed in sets its own: `createArrangement({ tracks, sourceStallTimeout, sourceTimeout })`, both in milliseconds (the engine guide, "A load that takes too long").

**Memory:** each source is decoded whole into an `AudioBuffer`, 4 bytes per sample per channel at the `AudioContext`'s rate: about 1.38 GB for one hour of stereo audio at 48 kHz, whatever the file's size, and two to three times that while it decodes, more for an uncompressed file in Chrome and Safari (runs in three browsers: the React loading guide, "Memory Use of Decoded Audio"). There is no limit and no warning. Long material that is only played belongs in `<daw-player>`, which streams it through an audio element and decodes nothing up front.

**Avoid handing in an arrangement that reuses the page's ids.** A copy made straight from `editor.arrangement.getTracks()` keeps the ids of the `<daw-track>` and `<daw-clip>` elements, so a page removal, `removeTrack()` and `removeClip()` each have to decide which arrangement they act on. The editor handles it (a page removal acts on the own arrangement, the methods on the one handed in, and what the editor keeps by id stays with the track still there), but the rules are easy to misread. To try edits on a copy, give every track and clip a new id, and carry the mix over (a track's own mixer fields are the values it entered with):

```js
const own = editor.arrangement;
const mix = own.getMixer();
editor.arrangement = createArrangement({
  tracks: own.getTracks().map((track) => ({
    ...track,
    ...mix.get(track.id),
    id: crypto.randomUUID(),
    clips: track.clips.map((clip) => ({ ...clip, id: crypto.randomUUID() })),
  })),
});
```

The page's `for` controls and the copy's tracks are then not linked (other ids); the strip draws the copy.

**What a copy with new ids does not carry.** The editor keeps some of a track's settings by its id, outside the arrangement: its render mode, its spectrogram config and its effects chain. The copy's tracks have new ids, so they start from the defaults for their kind (no spectrogram config, no effects), and the swap disposes the effects chains of the page's tracks (every track the copy does not hold, as described below), which swapping back does not rebuild: add them again, or save each track's chain before the swap (`const entries = await trackEl.getEffectsState()`) and restore it after swapping back (`await trackEl.setEffectsState(entries)`). A copy that keeps the page's ids keeps all of these, at the cost of the rules above.

**A swap keeps the adapter.** Setting it once an engine exists cancels a drag in progress, stops playback when it is playing (one `daw-stop`), lets the engine go without disposing the adapter (`engine.dispose({ keepAdapter: true })`, which empties it), disposes the effects chains of the tracks the new arrangement does not hold, and builds a new engine on the new arrangement with the same adapter. The playhead goes back to 0, and `daw-track-ready` fires for each track of the arrangement swapped in (a new load cycle). During a take the swap is refused with a warning: set it after `stopRecording()` resolves. Set before an adapter, the arrangement is played once the adapter arrives.

## Undo and the Mix

Mixer moves are undo steps, like clip and track edits: a control gesture, a `<daw-track>` attribute update and an `editor.updateTrack()` call are one step each, and Undo brings back the volume, pan, pan law, mute and solo of the state it returns to. `editor.tracks` and the track controls report the arrangement's mix.

**A take mutes the track it records onto.** During a take the recorded track plays muted (`engine.setTrackRecording`): its controls and `editor.tracks` show it muted, and `exportAudio()` during the take leaves it out. The take's mute is not an undo step and does not change the track's own mute: a mute set during the take (through the element, `updateTrack` or the engine) stays after it, and the take's end only clears the take's mute.

**What the page adds is not an undo step; what the user does is (#994).** A `<daw-track>` the page adds, at load or later, a `<daw-clip>` the page appends (also one defined after its track entered), and a track or clip from `editor.addTrack()` / `editor.addClip()` are the page's content, like a project a DAW opens: no Undo takes them out, and they keep the Redo steps. A call made for the user (an "Add track" button) passes `{ undoable: true }` and is one undo step. A `<daw-track>` or `<daw-clip>` the page removes is gone for good, with no undo step. The user's edits are undo steps: a file drop, a `loadFiles()` call and a `loadMidi()` call are one step for all the tracks they add (a file of the call that cannot be loaded is removed with no step; `loadFiles(files, { undoable: false })` and `loadMidi(src, { undoable: false })` make none, for content the page loads itself), and so are a clip move, trim or split, a mixer move, a reorder, `editor.removeTrack()` / `editor.removeClip()` and `<daw-remove-track-button>`. A page move of an element is a request, one step: a `<daw-track>` moved to another place, a `<daw-clip>` moved into another track; a `<daw-track>` that enters with a `<daw-clip>` the page moved into it from another track arrives with no step, and the move is one.

**Loading does not clear the history (#848).** A track is in the arrangement while its audio loads, so a step made meanwhile, a mixer move included, stays undoable. A page that adds its starting content with `addTrack()`, or loads it with `loadFiles()` / `loadMidi()` and `{ undoable: false }`, needs no `clearHistory()` after it: the adds are no undo steps.

## File Drop

When `file-drop` is enabled, drag audio files onto the editor:

- Each file creates a new track with no `<daw-track>` element (its clip's source is the `File`); the files of one drop enter together as one undo step and load side by side; a file that cannot be loaded is removed again, with no undo step
- Supports any format the browser can decode (mp3, wav, ogg, opus, flac, etc.)
- Files with non-audio MIME types are rejected
- `daw-files-load-error` event fired for individual failures
- `loadFiles()` returns `{ loaded: string[], failed: Array<{ file, error }> }`

## Virtual Scrolling

For long timelines, only visible waveform chunks are rendered:

- `<daw-waveform>` uses 1000px canvas chunks
- `ViewportController` tracks scroll position with 1.5x overscan
- Chunks outside the visible range are not rendered
- Controls column stays fixed while waveforms scroll
