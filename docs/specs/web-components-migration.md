# Web Components Migration Spec

Migrate to native Web Components under the **dawcore** brand, making the library truly framework-agnostic — works with vanilla JS, React 19+, Vue, Svelte, Angular, or any framework that supports Custom Elements.

**Status:** Living spec — core shipped in `@dawcore/components`; remaining work tracked in epics [#452](https://github.com/naomiaro/waveform-playlist/issues/452)–[#458](https://github.com/naomiaro/waveform-playlist/issues/458). Last audited against code 2026-12-02.
**Target:** dawcore 1.0.0
**npm:** `@dawcore/*`
**GitHub:** [github.com/dawcore](https://github.com/dawcore) (repo transfer deferred — see Open Questions)

---

## Motivation

- **Framework-agnostic** — usable in vanilla JS, Lit, Svelte, Vue, Angular, or React without adapters
- **Smaller bundle** — no React/ReactDOM/styled-components runtime dependency
- **Web standard** — Custom Elements, Shadow DOM, and CSS Parts are supported in all modern browsers
- **Ecosystem alignment** — WAM plugins, Storybook, and @dnd-kit/dom all support Web Components natively
- **Simpler API** — HTML elements with attributes, properties, methods, and events

---

## Package Landscape

The original plan renamed every `@waveform-playlist/*` package into the `@dawcore/*` scope and replaced the React packages outright. **Decision (shipped): the two ecosystems coexist instead.**

- **`@waveform-playlist/*`** remains the React surface (`browser`, `ui-components`, `recording`, `annotations`, `spectrogram`) plus the shared framework-agnostic foundations (`core`, `engine`, `playout`, `worklets`, `webaudio-peaks`, `loaders`, `media-element-playout`). No renames.
- **`@dawcore/*`** is the Web Components ecosystem, versioned independently at 0.x:

| Package                | Directory                      | Description                                                                        |
| ---------------------- | ------------------------------ | ---------------------------------------------------------------------------------- |
| `@dawcore/components`  | `packages/dawcore`             | Web Components UI layer — Lit Custom Elements with Shadow DOM                      |
| `@dawcore/transport`   | `packages/transport`           | Native Web Audio transport/scheduler (no Tone.js); provides `NativePlayoutAdapter` |
| `@dawcore/spectrogram` | `packages/dawcore-spectrogram` | Framework-agnostic spectrogram compute (worker pool)                               |
| `@dawcore/midi`        | `packages/dawcore-midi`        | Framework-agnostic MIDI parsing and `loadMidiTracks` (optional peer of components) |
| `@dawcore/wam`         | `packages/dawcore-wam`         | WAM 2.0 plugin hosting (optional peer)                                             |
| `@dawcore/faust`       | `packages/dawcore-faust`       | In-browser Faust DSP → WAM compilation (optional peer)                             |

`@dawcore/components` consumes the shared foundations as peers (`@waveform-playlist/core`, `@waveform-playlist/engine`) and `@waveform-playlist/worklets` as a dependency (the peaks worker and the recording processor) — the engine and type layer serve both surfaces. When a React package has framework-agnostic logic worth sharing, it follows the two-flavor split convention: `@dawcore/X` core + `@waveform-playlist/X` React wrapper (precedent: spectrogram). A wrapper with no React code left is removed: `@waveform-playlist/midi` went in #807, and React apps import `loadMidiTracks` from `@dawcore/midi`.

React packages without a Web Components equivalent yet: the recording arming surface (epic #453).

---

## Custom Elements

> **Implementation status:** the core editor elements are shipped. `<daw-player>` core (#473) is implemented. Annotation elements (epic #455) and individual track controls (epic #457) are implemented. Remaining work includes transport/control elements (#452), record arming + VU meter (#453), `<daw-player>` follow-ups — effects (#475), `<daw-playback-rate>` (#476), transport-compat tests (#474), and annotation hosting in `<daw-player>` (#477).

### Core Elements

```html
<!-- Minimal setup -->
<daw-editor id="my-editor" samples-per-pixel="1024" wave-height="128" timescale>
  <daw-keyboard-shortcuts playback splitting></daw-keyboard-shortcuts>
  <daw-track src="/audio/vocals.mp3" name="Vocals"></daw-track>
  <daw-track src="/audio/guitar.mp3" name="Guitar"></daw-track>
</daw-editor>

<!-- With transport (recording-aware by default) -->
<daw-transport for="my-editor">
  <daw-play-pause-button></daw-play-pause-button>
  <daw-stop-button></daw-stop-button>
  <daw-record-button></daw-record-button>
  <daw-rewind-button></daw-rewind-button>
  <daw-fast-forward-button></daw-fast-forward-button>
  <daw-loop-button></daw-loop-button>
  <daw-time-display></daw-time-display>
  <daw-selection-start></daw-selection-start>
  <daw-selection-end></daw-selection-end>
  <daw-time-format></daw-time-format>
  <daw-tempo></daw-tempo>
  <daw-time-signature></daw-time-signature>
  <daw-snap-to></daw-snap-to>
  <daw-scale-mode></daw-scale-mode>
  <daw-zoom-in></daw-zoom-in>
  <daw-zoom-out></daw-zoom-out>
</daw-transport>
```

### Element Registry

| Element                     | Wraps                                                          | Responsibilities                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<daw-editor>`              | EditorEngine + external `PlayoutAdapter`                       | Root element. Manages engine, tracks, state. Requires a consumer-provided adapter (`editor.adapter`) — it creates no AudioContext or adapter of its own (#378).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `<daw-track>`               | Track state                                                    | Declares a track. Contains clip children, and optional `slot="controls"` content: its own row in the controls column (#484). Attributes: `name`, `volume`, `pan`, `pan-law`, `muted`, `soloed`, `record-armed`, `input-device` (not implemented, #469), `kind`, `render-mode`. `src` is shorthand for a track with a single implicit clip.                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `<daw-audio-clip>`          | AudioClip                                                      | Audio clip within an audio track. Attributes: `src`, `peaks-src`, `start`, `duration`, `offset`, `gain`, `name`, `color`, `fade-in`, `fade-out`, `fade-in-type`, `fade-out-type`. Multiple clips sharing the same `src` share one decoded AudioBuffer.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `<daw-midi-clip>`           | MidiClip                                                       | MIDI clip within a `<daw-track kind="midi">`. Attributes: `start`, `duration`, `offset`, `name`, `color`, `midi-channel`, `midi-program`; the notes are the `midiNotes` property. No gain and no fades.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `<daw-waveform>`            | Canvas rendering                                               | Waveform visualization. Renders peaks to canvas.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `<daw-transport>`           | Transport controls container                                   | Groups transport buttons, links to an editor via `for` attribute.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `<daw-track-controls>`      | Track mixer strip                                              | Shipped composite: the eight track elements below (`<daw-track-name>`, `<daw-remove-track-button>`, the four mix controls, and with `track-reordering` `<daw-track-grip>` and two `<daw-move-track-button>`s; `trackId` + `editor`, no content) for one track, rendered by the editor in the frozen controls column, unless the track's `slot="controls"` content replaces it (#484). A click, a focus or a slider's change in it selects its track (`editor.selectedTrackId`). Its words come from `editor.trackControlStrings`; its parts are forwarded as `track-controls-<part>` (#485, #910, #484). The `daw-track-control` event was removed with #485, and `daw-track-remove`, `daw-track-reorder` and `daw-track-reorder-grab` with #484: the elements call the editor. |
| `<daw-play-pause-button>`   | togglePlayPause()                                              | One button for Play and Pause (#726): its label (named slots `play` / `pause`) names what a press does. During recording it reads "Stop" (slot `stop`): a press ends and saves the take (a take cannot be paused). Follows the target through `TransportStateController`. If recording is armed, a press while stopped starts overdub recording too (arming not implemented, #470).                                                                                                                                                                                                                                                                                                                                                                                             |
| `<daw-stop-button>`         | stop()                                                         | Stops playback and recording. Finalizes any in-progress recording into a new clip. Unavailable (`aria-disabled`) only while stopped (#726).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `<daw-record-button>`       | record()                                                       | `record()` and arming not implemented (#470): today it calls `startRecording(editor.recordingStream)` on the selected track. Arms/starts recording on all armed tracks. When clicked during stop, arms the selected track (or first track). Unavailable during play and during a take (#1294).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `<daw-rewind-button>`       | seekTo(0)                                                      | **Not implemented (#460).** Rewinds playhead to the start of the timeline.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `<daw-fast-forward-button>` | seekTo(duration)                                               | **Not implemented (#460).** Jumps playhead to the end of the audio (the timeline has none).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `<daw-loop-button>`         | `setLoopEnabled()` / `setLoopRegion()`                         | **Not implemented (#461).** Toggles loop playback for the current selection. Reflects `aria-pressed` state.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `<daw-time-display>`        | currentTime                                                    | Shows formatted playback time.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `<daw-selection-start>`     | setSelection()                                                 | **Not implemented (#463).** Editable input showing selection start time. Updates selection on change.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `<daw-selection-end>`       | setSelection()                                                 | **Not implemented (#463).** Editable input showing selection end time. Updates selection on change.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `<daw-time-format>`         | setTimeFormat()                                                | Select for time display format (`hh:mm:ss.sss`, `hh:mm:ss`, `seconds`). Affects time display and selection inputs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `<daw-tempo>`               | editor.bpm property                                            | **Not implemented (#464).** Editable BPM input. Reflects current tempo. Drives grid/ruler musical time and snap. Display-only when consumer tick callbacks make the external tempo map authoritative (#407).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `<daw-time-signature>`      | editor.timeSignature property                                  | **Not implemented (#464).** Editable time signature (e.g., `4/4`, `3/4`, `6/8`). Drives ruler subdivisions and snap grid.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `<daw-snap-to>`             | `editor.snapTo`                                                | **Not implemented (#465).** Select for the snap value (core's `SnapTo`). Controls the snapping of clip moves and trims, selections, seek clicks and annotation edges, in both scale modes; `<daw-grid>` line density follows the zoom. See [Snap Subdivisions](#snap-subdivisions).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `<daw-scale-mode>`          | `editor.scaleMode`                                             | **Not implemented (#465).** Select for ruler display mode (`beats`, `temporal`). Switches between bar:beat and minutes:seconds ruler.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `<daw-zoom-in>`             | zoomIn()                                                       | **Not implemented (#462).** Zoom in button. Unavailable (`aria-disabled`) at maximum zoom.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `<daw-zoom-out>`            | zoomOut()                                                      | **Not implemented (#462).** Zoom out button. Unavailable (`aria-disabled`) at minimum zoom.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `<daw-undo-button>`         | undo()                                                         | **Not implemented (#466).** Undo last structural edit. Unavailable (`aria-disabled`) while `canUndo` is false.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `<daw-redo-button>`         | redo()                                                         | **Not implemented (#466).** Redo last undone edit. Unavailable (`aria-disabled`) while `canRedo` is false.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `<daw-playback-rate>`       | setPlaybackRate()                                              | **Not implemented (#476).** Playback speed control. Works with both `<daw-editor>` and `<daw-player>`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `<daw-player>`              | HTMLMediaElement                                               | Lightweight single-track player. Uses `<audio>` element internally — no Tone.js, no engine. Supports waveform and transport. Follow-ups include transport compatibility tests (#474), annotations (#477), and effects (#475).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `<daw-mute-button>`         | `updateTrack(id, { muted })`                                   | Shipped (#485). Linked by `for` (a `<daw-track>` DOM id) or `trackId` + `editor`, anywhere on the page. `aria-pressed`, `:state(pressed)`; unavailable (`aria-disabled`) during a take on its track. See [Custom Controls and Linking by Id](#custom-controls-and-linking-by-id).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `<daw-solo-button>`         | `updateTrack(id, { soloed })`                                  | Shipped (#485). Linked like `<daw-mute-button>`. `aria-pressed`, `:state(pressed)`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `<daw-volume-slider>`       | `updateTrack(id, { volume }, { gesture })` / setMasterVolume() | Per track: shipped (#485), linked like `<daw-mute-button>`; one drag is one undo step. Master volume: not implemented (#467); a slider with no `for` and no `trackId` outside any `<daw-track>` is left for it and is unlinked today.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `<daw-pan-slider>`          | `updateTrack(id, { pan }, { gesture })`                        | Shipped (#485). Per-track pan, linked like `<daw-mute-button>`; one drag is one undo step.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `<daw-track-name>`          | the track's name                                               | Shipped (#484). Linked like `<daw-mute-button>`. Draws the name (`trackControlStrings.untitledTrack` for an empty one), part `name`; text, takes no focus.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `<daw-remove-track-button>` | `removeTrack(id)`                                              | Shipped (#484). Linked like `<daw-mute-button>`. Draws its content, else `×`; named by `trackControlStrings.removeTrack` or `label`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `<daw-move-track-button>`   | `reorderTrack(id, index ∓ 1)`                                  | Shipped (#484). Linked like `<daw-mute-button>`; `direction="up\|down"`. Unavailable (`aria-disabled`) while `track-reordering` is off, for a waiting track, and at the ends; the position is read again at the click.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `<daw-track-grip>`          | the editor's reorder drag                                      | Shipped (#484). Linked like `<daw-mute-button>`. A press starts the drag past 3 px up or down, for a finger with `touch-optimized` after it has held 250 ms; the row in the controls column follows the pointer's movement, wherever the grip is. A grip removed, moved or relinked mid-drag cancels it. Unavailable like the move buttons, the ends excepted, and while its editor is out of the page.                                                                                                                                                                                                                                                                                                                                                                         |
| `<daw-clip-controls>`       | the selected clip (`selectedClipId`)                           | Shipped (#1113). Linked by `for` (the id of a `<daw-editor>`), or inside the editor. The clip's name, a field for its start and one for its length, a button for each step, and Remove clip. With `interactive-clips` a click or a key selects the clip. Words: `editor.clipControlsText`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `<daw-vu-meter>`            | Meter worklet                                                  | **Not implemented (#472).** Level metering (replaces SegmentedVUMeter).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `<daw-ruler>`               | Time ruler                                                     | Renders the time or beats ruler above tracks (`@waveform-playlist/core`'s `computeTimeTicks` / `computeMusicalTicks`, the React editor's rulers), for the visible chunks only (`visibleStart` / `visibleEnd` from the editor). Labels are thinned so they never overlap: time labels `m:ss` / `h:mm:ss` on major and, where they fit, minor ticks; bar numbers, and `bar.beat` from 48 px a beat. `aria-hidden`. Shares tick computation with `<daw-grid>`.                                                                                                                                                                                                                                                                                                                     |
| `<daw-grid>`                | Timeline grid                                                  | Background grid of line elements behind the track rows, in both scale modes. Drawn by the editor in its shadow root with `<daw-editor grid>`; the page writes no `<daw-grid>`. Chunked rendering with virtual scrolling (1000 px chunks, as `<daw-waveform>`). See [Timeline Grid](#timeline-grid).                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `<daw-playhead>`            | Playhead                                                       | Animated playhead line.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `<daw-selection>`           | Selection overlay                                              | Internal: the selected time range, drawn by the editor in its shadow root. Registered and its class exported; the page writes none.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `<daw-spectrogram>`         | Spectrogram canvas                                             | Internal: drawn by the editor for a clip of a track with `render-mode="spectrogram"`. Registered and its class exported; the page writes none.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `<daw-piano-roll>`          | Piano-roll canvas                                              | Internal: drawn by the editor for a clip of a MIDI track (`kind="midi"`). Registered and its class exported; the page writes none.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `<daw-keyboard-shortcuts>`  | Keyboard handler                                               | Render-less element inside `<daw-editor>`. Boolean attributes: `playback`, `splitting`, `undo`. Properties: `customShortcuts`, `playbackShortcuts`, `splittingShortcuts`, `undoShortcuts` (key remapping), `shortcuts` (read-only, all active). Undo/redo do nothing during a clip or track drag; Escape during a drag only cancels the drag (#848).                                                                                                                                                                                                                                                                                                                                                                                                                            |

### Timeline Grid

`<daw-grid>` draws a grid behind the track rows when `<daw-editor>` has the `grid` attribute (default off), in either scale mode. It helps users visually align clips to the ruler and makes snapping intuitive. It is decorative (no role, no text): the ruler carries the same positions as text.

**Layer order:** `--daw-background` (editor base) → the grid → clips (opaque `--daw-track-background`) → waveforms → playhead. While the grid is drawn (`grid`, and core's `isGridDrawn`: time mode always, beats mode with a tempo, which dawcore always has) the track rows are transparent layout containers, a selected row (or one being dragged to a new place) is tinted with `--daw-grid-selected-row-background`, and the grid shows through the gaps between clips. The rules follow the class `.timeline.grid-drawn`, not the `scale-mode` attribute, so a `scaleMode` set from code is followed too. Without the grid the rows have their own background.

**What it draws** (following `<daw-ruler>` in its mode, `scaleMode`):

- **Lines** at every tick of the ruler, full height, 1 CSS pixel: major ticks (bar lines, or every few bars when zoomed out; the major time ticks in time mode) in the major colour, the others in the minor colour.
- **Stripes**, beats mode only, on every other beat, counted from each meter segment's first beat, in segments whose beat is 12 px or more and under 512 px (core's `beatStripeRanges`). Zoomed out further, or in further, only lines.

Each line is an element 1 CSS px wide (a 0-wide element with a 1 px left border) and each stripe an element under the lines. Only the chunks in the visible range are rendered, and the ticks are computed for that range only. The grid and the ruler ask core for the same range with the same parameters (`computeTimeTicks`; `computeMusicalTicks` through one shared cache entry), so their lines and ticks fall on the same pixels.

**CSS custom properties (shipped names — see `daw-grid.ts` and `daw-editor.ts`):**

```css
--daw-grid-highlight: rgba(255, 255, 255, 0.02); /* every other beat (beats mode) */
--daw-grid-major-line: rgba(255, 255, 255, 0.1); /* major ticks */
--daw-grid-minor-line: rgba(255, 255, 255, 0.06); /* the other ticks */
--daw-grid-selected-row-background: rgba(99, 199, 95, 0.08); /* a selected row over the grid */
```

In forced colours the first three are not read: the grid opts out of forcing (`forced-color-adjust: none`) and its rule makes the lines `GrayText`, the major lines solid and the others dashed borders, and hides the stripes. The selected-row tint is a background, which the browser forces like any other.

**Data source:** the editor renders the grid in its shadow root while it is drawn and hands it `scaleMode`, `samplesPerPixel` and `sampleRate` (time mode), `ticksPerPixel`, `meterEntries` (the editor's `meterEntries`, else one entry from `timeSignature`) and `ppqn` (beats mode), the visible range, the timeline width and the height of the track rows (with no tracks: what is left of the scroll area below the annotation lanes) as properties. The grid listens to no editor or transport event: it redraws when the editor's render gives it new values (zoom, scroll, a mode, meter or `ppqn` change), and when the device pixel ratio changes (#998). The tempo does not enter beats mode: the grid is drawn in ticks. A `<daw-grid>` used on its own draws time mode unless given `scaleMode = 'beats'`.

**Usage:**

```html
<!-- The editor draws the grid itself with `grid`: no <daw-grid> child -->
<daw-editor id="editor" scale-mode="beats" grid ticks-per-pixel="24" snap-to="beat" timescale>
  <daw-keyboard-shortcuts playback splitting></daw-keyboard-shortcuts>
  <daw-track src="/audio/drums.opus" name="Drums"></daw-track>
  <daw-track src="/audio/bass.opus" name="Bass"></daw-track>
</daw-editor>
```

### Snap Subdivisions

`SnapTo` (core, `src/utils/musicalTicks.ts`) is the one snap value of both editors: musical values, time values, `'smart'` and `'off'`. `SNAP_TO_VALUES` (core, `src/utils/snapValues.ts`) lists them in menu order, and `isSnapTo` tells a value from any other string.

```typescript
type SnapTo =
  | 'off'
  | 'smart' // the smallest step the ruler on screen draws at the zoom
  | 'bar' // ticksPerBar
  | 'beat' // ticksPerBeat (quarter in 4/4, eighth in 6/8)
  | '1/2'
  | '1/4'
  | '1/8'
  | '1/16'
  | '1/32'
  | '1/64'
  | '1/128' // straight subdivisions
  | '1/2T'
  | '1/4T'
  | '1/8T'
  | '1/16T'
  | '1/32T'
  | '1/64T' // triplets (2/3 of straight value)
  | 'second'
  | 'decisecond'
  | 'centisecond'
  | 'millisecond' // time steps
  | 'sample'; // the nearest whole sample
```

**Where `editor.snapTo` snaps:** clip moves and trims, the selection, a seek click, and the edges of annotations (seconds- and tick-based), in both scale modes. The value decides, not the ruler: a musical value snaps to the beats grid in time mode too (through `bpm` and the meter, or the tick callbacks), and a time value snaps to its step in beats mode too. `'smart'` is the one value that follows the ruler drawn: the time ruler's smallest step in time mode (`timeRulerSteps(...).minorMinor`), the beats ruler's in beats mode (`beatRulerSteps(...).stepBeats` at the position's meter segment, which can be a group of beats or of bars). `'off'`, a removed attribute, `null` and `undefined` do not snap; a value that is not a `SnapTo` is kept as the page set it, snaps nothing, and warns once per value. The React editor's `ClipInteractionProvider` takes the same values (its clip moves and trims only).

**Snap grid** of the musical values:

| SnapTo  | Grid ticks (at 960 PPQN, 4/4) | Musical value                      |
| ------- | ----------------------------- | ---------------------------------- |
| `bar`   | 3840                          | 1 bar                              |
| `beat`  | 960                           | quarter note                       |
| `1/2`   | 1920                          | half note                          |
| `1/4`   | 960                           | quarter note (same as beat in 4/4) |
| `1/8`   | 480                           | eighth note                        |
| `1/16`  | 240                           | sixteenth note                     |
| `1/32`  | 120                           | thirty-second note                 |
| `1/64`  | 60                            | sixty-fourth note                  |
| `1/128` | 30                            | hundred-twenty-eighth note         |
| `1/2T`  | 1280                          | half triplet (1920 \* 2/3)         |
| `1/4T`  | 640                           | quarter triplet (960 \* 2/3)       |
| `1/8T`  | 320                           | eighth triplet (480 \* 2/3)        |
| `1/16T` | 160                           | sixteenth triplet (240 \* 2/3)     |
| `1/32T` | 80                            | thirty-second triplet (120 \* 2/3) |
| `1/64T` | 40                            | sixty-fourth triplet (60 \* 2/3)   |

The `T` suffix denotes triplet — the note value is multiplied by 2/3. For compound meters (6/8), `beat` is an eighth note (480 ticks), so `1/8T` would be 320 ticks (eighth triplet). Every musical value is a whole number of ticks at 192 and at 960 PPQN.

**`<daw-snap-to>` element** renders a select/dropdown with these options. The current value would set `editor.snapTo`, which drives the snapping above. Grid line density does not follow it: `<daw-grid>` and `<daw-ruler>` take theirs from the zoom (core's `computeMusicalTicks` and `beatRulerSteps`).

**Utility functions** (shipped in `@waveform-playlist/core` — `src/utils/musicalTicks.ts`, `src/utils/snap.ts`):

```typescript
function snapToTicks(snapTo: SnapTo, timeSignature: [number, number], ppqn = 960): number;
function snapTick(tick: number, snapTo: SnapTo, grid: TickSnapGrid): number;
function snapSample(sample: number, snapTo: SnapTo, grid: SampleSnapGrid): number;
```

`snapToTicks` is the single source of truth for converting a musical `SnapTo` → tick count (0 for any other value), used by `snapTickToGrid`. Positions snap via `snapTickToGrid`, whose grid restarts at each bar line (#643): in 7/8 a quarter-note grid is 0, 960, 1920, 2880, then the bar line at 3360 — the same lines `computeMusicalTicks` draws and `@dawcore/transport`'s `quantizeTick` snaps to. `snapTick` snaps a position in ticks (a musical value through `snapTickToGrid`, `'smart'` on the beats ruler's step), and `snapTickLine` gives the same line or `null` where there is no grid; `snapSample` snaps a position in samples with any value (a time value through `snapSampleToStep`; a musical value, or `'smart'` in beats mode, through ticks with the tempo it is given, unrounded). dawcore's drags call them through `src/interactions/snap-position.ts`: a site that holds seconds (clips, selection, seek, seconds-based annotations) gets seconds back, never rounded through ticks; a tick-based annotation gets ticks (a time value snaps its time and converts back).

### Multi-Track Record Arming

> Epic #453 tracks open record-arming decisions for both React and dawcore. The recording backend already supports one take at a time, keyed by track, with latency compensation (a take cannot be paused and starts at rest). The API, examples, and multi-track behavior below are proposals pending those decisions.

```html
<!-- Arm individual tracks for recording -->
<daw-editor id="my-editor">
  <daw-track src="/audio/drums.mp3" name="Drums"></daw-track>
  <daw-track name="Vocal Take" record-armed></daw-track>
  <daw-track name="Guitar Take" record-armed input-device="abc123"></daw-track>
</daw-editor>

<daw-transport for="my-editor">
  <daw-record-button></daw-record-button>
  <daw-play-pause-button></daw-play-pause-button>
  <daw-stop-button></daw-stop-button>
</daw-transport>
```

**Behavior:**

- Tracks with `record-armed` attribute will record simultaneously when recording starts
- Each armed track can have its own `input-device` for different mic inputs
- Clicking `<daw-record-button>` during stop arms the selected track if none are armed, then starts record + play
- `<daw-record-button>` is unavailable during play and during a take: a take starts at rest, and an overdub starts playback with it (#1294)
- `<daw-stop-button>` stops playback and finalizes all in-progress recordings into new clips
- Tracks without `record-armed` play back normally during overdub
- `<daw-vu-meter>` on an armed track shows input level from the mic stream before and during recording

```javascript
// Programmatic multi-track arming
const editor = document.getElementById('my-editor');
const tracks = editor.querySelectorAll('daw-track');

// Arm specific tracks
tracks[1].arm(); // Default mic
tracks[2].arm('specific-device-id'); // Specific mic

// Check armed state
console.log(editor.armedTrackIds); // ['track-2', 'track-3']
console.log(editor.isRecordArmed); // true

// Listen for recording events
editor.addEventListener('daw-recording-start', (e) => {
  console.log('Recording started on track:', e.detail.trackId);
});

editor.addEventListener('daw-recording-complete', (e) => {
  console.log('Recorded buffer:', e.detail.audioBuffer);
  // Cancelable — preventDefault() to skip automatic clip creation
});

// The take has no clip element — this is where its clip id arrives
editor.addEventListener('daw-recording-clip-add', (e) => {
  editor.updateClip(e.detail.clipId, { gain: 2 });
});

// Disarm all
editor.armedTrackIds.forEach((id) => {
  editor.querySelector(`daw-track[id="${id}"]`).disarm();
});
```

### Optional Elements

> Annotation elements shipped under epic #455. `parseAeneas`/`serializeAeneas` remain React-only in `@waveform-playlist/annotations` — the dawcore elements consume `<daw-annotation>` light-DOM children directly, not those parsers. Hosting `<daw-annotation-track>`/`<daw-annotation>` children inside `<daw-player>` is still open (#477); today they're documented under `<daw-editor>`.

| Element                  | Package    | Responsibilities                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------ | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<daw-annotation-track>` | components | Timeline row containing draggable annotation boxes. Owns its annotations in a store (#983). Children are `<daw-annotation>` elements that declare them. Attributes: `editable`, `link-endpoints`, `continuous-play`, `box-label`, `name`, `height`. Its lane is a `listbox` of `option`s.                                                                                                                                                                                                                         |
| `<daw-annotation>`       | components | Declares one annotation: `start`, `end` (seconds) attributes, optional `start-tick`, `end-tick` (musical position) attributes, `id`, and text content, none of which the library writes. Drawn as a box in the track from the track's store. The track keeps its annotations in time order (by start tick in a tick-based track); their times are below 2^22 seconds, they are all of one kind, and none may overlap or end before it starts: a child or a set that would break a rule is refused with a warning. |
| `<daw-annotation-list>`  | components | Scrollable text panel. Links to a `<daw-annotation-track>` via `for` attribute and reads its store — no duplicate data. `time-display` (`'time'` default \| `'bars'`) switches the times column between clock times and bar.beat ranges. A `grid`: one `row` and one `gridcell` per annotation.                                                                                                                                                                                                                   |

```html
<!-- Annotations: declared once, one store in the track, dual view -->
<daw-editor id="my-editor">
  <daw-annotation-track id="lyrics" editable link-endpoints>
    <daw-annotation start="0.0" end="2.5">First line of lyrics</daw-annotation>
    <daw-annotation start="2.5" end="5.1">Second line of lyrics</daw-annotation>
    <daw-annotation start="5.1" end="8.0">Third line of lyrics</daw-annotation>
  </daw-annotation-track>
  <daw-track src="/audio/vocals.mp3" name="Vocals"></daw-track>
</daw-editor>

<!-- Text list view linked to the same data via for/id -->
<daw-annotation-list for="lyrics"></daw-annotation-list>
```

Annotations are declared once as `<daw-annotation>` children. The track keeps them in a store, and the lane and `<daw-annotation-list>` both draw from it — edits in either view (dragging a box or editing text) change the store, never the `<daw-annotation>` attributes or text, which stay as the page wrote them (as `<input value>` against `input.value`). Read live values from `annEl.start`, `end`, `startTick`, `endTick`, `annEl.toAnnotationData()`, `track.annotations` and `track.annotationStore`, and save from `track.annotations`. The states and what the page's changes do are under "Element Lifecycle", "The annotation elements".

**Tick authority rule:** an annotation is tick-based iff BOTH `start-tick` and `end-tick` are set — `start`/`end` seconds then become a derived cache the host editor keeps fresh (same pattern as clip `startTick`). Setting only one of the two tick attributes is a half-configured state: it's treated as seconds-based and logs a one-time warning per annotation. Tick edits (boundary drag, `moveStartBoundary`/`moveEndBoundary`) require a host `<daw-editor>` for tempo conversion — calling them on a tick-based annotation with no parent editor warns and is ignored.

**`<daw-annotation-list time-display="bars">`:** shows each row's times span as `B.b – B.b` bar.beat ranges instead of clock times. Resolves the host editor via `this.track.closest('daw-editor')`; tick-based annotations use `startTick`/`endTick` directly, seconds-based annotations convert via `editor._secondsToTicks()`. Both edges are converted with `ticksToBarBeat(tick, editor._meterEntries, editor.ppqn)` from `@waveform-playlist/core` (1-based bar/beat, multi-meter aware). No host editor → falls back to time display and warns once.

Spectrogram is a render mode on `<daw-track>` (the `render-mode` attribute) and a piano roll is how a MIDI track (`kind="midi"`) is drawn; neither is an element the page writes (the editor draws them with its internal `<daw-spectrogram>` and `<daw-piano-roll>`). See the [Spectrogram & Piano-Roll](#spectrogram--piano-roll) section.

---

## Properties, Attributes & Events

### `<daw-editor>` API

**Adapter (required):** `<daw-editor>` does not create an AudioContext or a default adapter. Set `editor.adapter` to a `PlayoutAdapter` before use — `NativePlayoutAdapter` (from `@dawcore/transport`) or `TonePlayoutAdapter` (Tone.js backend). The adapter owns the `AudioContext` and exposes a required `ppqn`; the engine aligns its tick resolution to `adapter.ppqn` on construction (#378); an `adapter.ppqn` that is not a whole number from 1 to 2^53 - 1 is ignored with a warning, and the editor and its engine keep the editor's `ppqn` (#985).

**Attributes** (read by the editor; none reflects: a property set from code writes no attribute):

```
samples-per-pixel    Number    1024     Zoom level
wave-height          Number    100      Height of each channel in px (a track's row: this x channels + clip header)
timescale            Boolean   false    Show time ruler
grid                 Boolean   false    Draw the timeline grid behind the tracks, in both scale modes (rows transparent, a selected row tinted)
mono                 Boolean   false    Mono waveform rendering
regenerate-peaks     Boolean   false    Generate peaks from the audio of clips given some: in place of those at another sample rate, and for zooms they do not reach
automatic-scroll     Boolean   false    Follow playhead — not implemented (#468)
bar-width            Number    1        Waveform bar width
bar-gap              Number    0        Waveform bar gap
rounded-bars         Boolean   false    Pill-shaped bar caps (radius bar-width/2)
gain-scaled-waveforms Boolean  false    Draw each clip's waveform scaled by its gain (clamped to channel height; draw-time only, no peak regeneration)
clip-headers         Boolean   false    Show clip name headers
clip-header-height   Number    24       Height of the clip headers in px
fades                Boolean   false    Draw each clip's fades: a see-through fill above the curve and a 1 px line along it (React's <WaveformFades />; not reflected)
interactive-clips    Boolean   false    Clips can be moved, trimmed and removed: by pointer, by the keys of the list of clips, and with <daw-clip-controls> (a split is splitAtPlayhead(), not gated by this)
touch-optimized      Boolean   false    A finger holds 250 ms, then moves more than 3 px, before it drags a clip, a trim handle, an annotation's edge or a grip (a swipe scrolls); 24 px trim handles
timeline-label       String    Timeline The spoken name of the scroll area, a role="region" that is a Tab stop while its content overflows it, tabindex -1 otherwise (core's timelineTabIndex; #1122)
clip-label           String    Clips    The spoken name of the list of clips (role="listbox"), there with interactive-clips
track-reordering     Boolean   false    Enable the grips and move buttons (the strip's, and every <daw-track-grip> / <daw-move-track-button> linked to this editor)
file-drop            Boolean   false    Accept dropped audio files (MIDI: #492)
time-format          String    hh:mm:ss.sss  The starting time display format ('hh:mm:ss.sss' | 'hh:mm:ss' | 'seconds'); editor.timeFormat is live and never writes it
scale-mode           String    temporal 'temporal' | 'beats': minutes:seconds or bars & beats ruler; the grid (with grid) follows it
ticks-per-pixel      Number    24       Zoom level in beats mode
snap-to              String    off      Snap value of every snap site, in both scale modes (the SnapTo union, see Snap Subdivisions)
bpm                  Number    120      The tempo of the arrangement played, 120 when it has none (set: changes the arrangement there is; one handed in keeps its own); display/grid only while both tick callbacks are set (#407)
ppqn                 Number    960      Ticks per quarter note; a ppqn the meter cannot use is ignored with a warning; replaced when the engine is built by the ppqn of the adapter it is built with, if that one is valid, with a warning when that replaces a value the page set, at whichever build does (the meter gives way: time signatures it cannot count are left out with a warning, and 4/4 is played); while an engine exists, a value other than the engine's is ignored with a warning (the engine's ppqn decides)
eager-resume         String    —        Resume the AudioContext on the first pointerdown/keydown: bare attribute = on the editor, "document", or a CSS selector
```

The timeline has no end (#851): playback rolls until `stop()` or `pause()` (a `play(start, end)` stops at its end), the editor always fills its area (the ruler with `timescale`, the controls column and the playhead are drawn with no tracks), and the timeline is drawn one to two visible widths past the further of the visible right edge and the playhead (core's `endlessTimelineEnd`, in pixels). There is no attribute for a stop at the end of the audio or for the filled layout.

**Properties (JS only):**

```typescript
editor.adapter: PlayoutAdapter | null // Required — consumer-provided audio backend (#378); null until set, and again after a disconnect that disposed the engine built on it
editor.audioContext: AudioContext    // Read-only: the adapter's context; throws when no adapter is set
editor.sampleRate: number            // Read-only: the adapter context's rate (without an adapter: a loaded clip's rate, else 48000)
editor.arrangement: Arrangement      // The arrangement played. Set one to play it in place of the one the children declare; null goes back (see Element Lifecycle)
editor.tracks: TrackWithId[]         // {trackId, name, …} for every track incl. element-less (dropped/programmatic); the trackId keys the per-track APIs (addTrackEffect, removeTrack, updateTrack, …)
editor.isPlaying: boolean            // Playback state
editor.isStarting: boolean           // Read-only: a play was asked for and waits for the audio context; pause() and stop() cancel it (#1341)
editor.canPlay: boolean              // Read-only: the arrangement's canPlay; play() and startRecording() wait for it (#1203)
editor.isPaused: boolean             // Read-only: a play was paused and not stopped since (#726)
editor.isRecording: boolean          // Recording state (any track recording)
editor.recordingStream: MediaStream | null  // The mic stream (from getUserMedia) that startRecording() and <daw-record-button> use when none is passed
editor.armedTrackIds: string[]       // Track IDs with record-armed attribute — not implemented (#470)
editor.isRecordArmed: boolean        // Derived: armedTrackIds.length > 0 — not implemented (#470)
editor.currentTime: number           // Current playback time
editor.duration: number              // Total duration
editor.selection: {start, end} | null // Selection range; null when there is none (start and end both 0)
editor.selectedTrackId: TrackId|null  // Selected track; writable (an id editor.tracks lists selects it and fires daw-track-select; null clears it, no event; another id is refused with a warning). The editor owns it across engines
editor.selectedClipId: ClipId|null  // Selected clip, of the selected track; writable (selects its track too, fires daw-clip-select; null clears it, no event; another id is ignored with a warning)
editor.clipShortcuts: ClipShortcutMap|null  // Keys of a focused clip in place of core's DEFAULT_CLIP_SHORTCUTS
editor.clipControlsText: Partial<ClipControlsText>  // The words of <daw-clip-controls>; English for each one left out
editor.trackControlStrings: Partial<DawTrackControlStrings>  // Every word the track controls draw or speak; English for each key left out
editor.effects: EffectState[]        // Read-only. Master effects chain (see Effects section for shape)
editor.spectrogramConfig: SpectrogramConfig | null  // Global spectrogram defaults (null = built-in defaults)
editor.spectrogramColorMap: ColorMapValue | null    // Colour map of every spectrogram track: a preset name or an array of [r, g, b, a?] entries
editor.timeFormat: TimeDisplayFormat // Live time display format; a set fires daw-time-format-change and never writes the attribute
editor.trackReordering: boolean      // The track-reordering attribute's property; turning it off cancels a reorder drag
editor.meterEntries?: readonly MeterEntry[] // A meter map for the ruler and grid (from tick 0, increasing, each on a bar line of the one before: core's meterEntriesProblem; anything else ignored with a warning). It is the arrangement's (musicalTime), undefined when that has fewer than two; the ruler and grid then draw timeSignature
editor.secondsToTicks / ticksToSeconds  // Optional, for a page that keeps its tempos outside the arrangement; with BOTH set the editor draws and snaps by them and bpm is display-only (#407). Several tempos need no callbacks: arrangement.setMusicalTime()
editor.canUndo: boolean              // Whether undo() does something now (a step with another tempo waits for rest)
editor.canRedo: boolean              // Has redo history
editor.arrangement.undoLimit: number // Read-only max undo steps (default 100)
editor.engine: EditorEngine | null // Direct engine access; null until the editor is connected with an adapter
```

**Methods:**

```typescript
editor.play(startTime?, endTime?): Promise<void>    // Starts overdub if record is armed (arming not implemented, #470). endTime disables
                                                     // looping and stops playback at that time (selection
                                                     // playback; playActive() plays an annotation through the
                                                     // editor's own path, which a Pause and a Play carry on)
editor.pause(): void                               // Pauses playback; during a take ends and saves it and stops playback
editor.stop(): void                                // Stops playback; ends and saves a running take
editor.togglePlayPause(): void                     // Play (the highlighted selection, else from the cursor) or pause; during a take stop() (what Space and the Play button call)
editor.record(): Promise<void>                     // Starts recording on all armed tracks — not implemented (#470)
editor.startRecording(stream?, options?: RecordingOptions): Promise<void>  // Start a take with the given MediaStream (else editor.recordingStream), on options.trackId or the selected track; options: bits, channelCount, overdub, clipName. The latency a take skips is the adapter's (roundTripLatency, else outputLatency). One take at a time: a call for another track while a take runs warns and starts nothing; simultaneous takes: #471. Refused while the editor plays (daw-recording-error)
editor.stopRecording(): Promise<void>              // End and save the take, and stop the playback that runs with it; resolves once its clip is on the track
editor.isRecording: boolean                        // (getter) any track currently recording
editor.armTrack(trackId: TrackId, deviceId?: string): Promise<void>  // Arm a track — not implemented (#470)
editor.disarmTrack(trackId: TrackId): void           // Disarm a track — not implemented (#470)
editor.seekTo(time: number): void
editor.setSelection(start: number, end: number): void   // The cursor, and a running play, go to its start; ignored unless both are finite numbers
// Track mixing changes go through updateTrack() — there are no per-property
// setTrackVolume/Pan/Mute/Solo methods:
//   editor.updateTrack(trackId, { volume: 0.8, muted: true })
//   editor.updateTrack(trackId, { volume: 0.7 }, { gesture: g.id })  // calls sharing a gesture are one undo step
editor.zoomIn(): void                              // not implemented (#462)
editor.zoomOut(): void                             // not implemented (#462)
editor.setMasterVolume(volume: number): void       // not implemented (#467)
// Programmatic track/clip mutation (see "Programmatic Track Mutation" section)
editor.ready(): Promise<EditorEngine>                                  // Ensure engine is built; resolves with it
editor.addTrack(config: TrackConfig, options?: EditorCallOptions): Promise<TrackId> // Add a track to the arrangement played at the call (no element, #848; a swap before it enters rejects); resolves with its id once it has entered (before its audio loads)
editor.retryTrack(trackId: TrackId): void                                 // Load the track's failed sources again
editor.removeTrack(trackId: TrackId): void                                // Remove track by ID
editor.reorderTrack(trackId: TrackId, toIndex: number): void              // Move the track to a place in the order, one undo step (what <daw-move-track-button> calls)
editor.updateTrack(trackId: TrackId, partial: Partial<TrackConfig>, options?: UpdateTrackOptions): void  // { gesture?: string }
editor.addClip(trackId: TrackId, config: ClipConfig, options?: EditorCallOptions): Promise<ClipId> // Returns clipId; options.signal cancels
editor.removeClip(clipId: ClipId): void
editor.updateClip(clipId: ClipId, partial: Partial<ClipConfig>): void
editor.splitAtPlayhead(): boolean                      // Split the clip under the playhead on the selected track; true when it split (fires daw-clip-split)
editor.setTimeFormat(format: TimeDisplayFormat): void  // 'hh:mm:ss.sss' | 'hh:mm:ss' | 'seconds'; sugar over editor.timeFormat
editor.setAutomaticScroll(enabled: boolean): void      // Toggle auto-scroll — not implemented (#468)
editor.bpm = 140                                       // Tempo: the clips placed by ticks move to their beats at it.
                                                       // Sets the tempo of the arrangement played,
                                                       // unless both tick callbacks are set:
                                                       // with consumer tick callbacks the external tempo
                                                       // map is authoritative and bpm is display-only (#407)
editor.timeSignature = [3, 4]                          // Property setter ([numerator, denominator]; core's meterProblem,
                                                       // anything else ignored with a warning; null sets 4/4)
editor.snapTo = 'beat'                                 // Property setter (full SnapTo union — see Snap Subdivisions)
editor.scaleMode = 'beats'                             // Property setter ('beats' | 'temporal')
editor.setLoopEnabled(enabled: boolean): void          // Toggle loop playback — not implemented (#461)
editor.setLoopRegion(start: number, end: number): void // Set loop boundaries — not implemented (#461)
// Effects (master chain)
editor.addEffect(type: string, params?: Record<string, number>): string  // Returns effectId
editor.removeEffect(effectId: string): void
editor.setEffectParams(effectId: string, params: Record<string, number>): void
editor.setEffectBypassed(effectId: string, bypassed: boolean): void
editor.moveEffect(effectId: string, newIndex: number): void
editor.prepareEffect(type: string): Promise<void>                        // Run the type's async prepare() on the live context before a synchronous addEffect (#657)
editor.addWamPlugin(url: string, initialState?: unknown): Promise<string>     // Optional @dawcore/wam peer
editor.addFaustEffect(dspCode: string, options?: { name?: string }): Promise<string> // Optional @dawcore/faust peer
editor.getEffectsState(): Promise<SerializedEffectEntry[]>               // The master chain, serializable (#424)
editor.setEffectsState(entries: SerializedEffectEntry[]): Promise<void>  // Restore it; an entry that fails becomes a placeholder and fires daw-effect-error
// The per-track forms by trackId (addTrackEffect, trackEffects, …) are under "Per-Track Effects by ID"
editor.openEffectGui(effectId: string, container: HTMLElement): Promise<HTMLElement> // Mount a master-chain effect's GUI into a consumer-provided container
editor.closeEffectGui(effectId: string): void                                        // Detach the GUI (cached for reopen)
// Offline rendering
editor.exportAudio(options?: ExportOptions): Promise<AudioBuffer>
// MIDI loading
editor.loadMidi(source: string | File, options?: MidiLoadOptions): Promise<MidiLoadResult>
// Undo/redo
editor.undo(): void
editor.redo(): void
editor.clearHistory(): void                        // not implemented (#466)
// File loading (audio + MIDI auto-detection)
editor.loadFiles(files: File[] | FileList, options?: EditorCallOptions): Promise<LoadFilesResult>
```

**Events:**

```typescript
'daw-ready'; // The first ready of the arrangement played (an engine built, no source pending, no track on its way), sent once by each editor for each arrangement it plays, when an engine is built on it and it can play (#1203); each track fires daw-track-ready
'daw-arrangement-change'; // editor.arrangement swapped (#1203): canPlay is the new arrangement's, false while it loads, until its daw-ready
'daw-starting'; // A play waits for the audio context; daw-play, daw-stop or daw-pause follows (#1341)
'daw-play'; // Playback started
'daw-pause'; // Playback paused (nothing when nothing plays)
'daw-stop'; // Playback stopped (nothing when stopped)
'daw-recording-start'; // Recording started on a track: detail: {trackId, stream}
'daw-recording-complete'; // Recording finalized: detail: {trackId, audioBuffer, start, duration, offset} (seconds) — cancelable; preventDefault() skips automatic clip creation
'daw-recording-clip-add'; // The take's clip now exists (skipped when daw-recording-complete was cancelled, when the take cannot be saved on its track, which sends daw-recording-error with the audio, or while the editor is out of the page): detail: {trackId, clipId} — clipId is the engine clip id for updateClip()/removeClip()
'daw-recording-error'; // Recording failed: detail: {trackId, error}; trackId null: refused, no track selected
'daw-record-arm'; // Track armed/disarmed: detail: {trackId, armed, armedTrackIds} — not implemented (#469)
'daw-timeupdate'; // Playback time changed (RAF): detail: {time} — seconds, latency-compensated while playing
'daw-seek'; // The playhead was placed (seekTo(), a click on the timeline): detail: {time}
'daw-time-format-change'; // editor.timeFormat changed: detail: {format}
'daw-selection'; // Selection changed (setSelection(), the release of a selection drag): detail: {start, end}; a running play has started again over it
'daw-track-select'; // Track selected: detail: {trackId}
'daw-clip-select'; // Clip selected (a click, the focus, selectedClipId set; not a clear): detail: {trackId, clipId}
'daw-error'; // An operation failed: detail: {operation, error} — operation is 'engine' (the engine could not be built), 'play', 'seek', 'file-drop', 'adapter' (the playout adapter threw on a change the arrangement made: a track entered, a clip element the page moved into another track moved there, a split, a clip move or trim the user dropped, `updateTrack()` or a `<daw-track>` property set that reaches the adapter (the mix; a rename only when the adapter threw on the last track change sent to it), `addClip()`, `updateClip()` or a clip element set, a `<daw-track src>` change, a track's or a clip's removal, `undo()` or `redo()`, a recording's take or its mute, a tempo change, audio that arrived after its clip was added, a call the page makes on the arrangement; one for each change, in order; the change stands, a method returns normally and only `addTrack()`, `addClip()` and `loadMidi()` reject, when the adapter threw as the track or clip entered), 'keyboard-shortcut' or 'annotation-shortcut' (from a <daw-annotation-track>); the last two also carry key
'daw-tracks-change'; // Tracks mutated: detail: {tracks} — not implemented (#468); today editor.arrangement.subscribe(listener) runs after every change (an edit, undo, redo)
'daw-zoom'; // Zoom changed: detail: {samplesPerPixel} — not implemented (#462)
// Effect events (bubble from <daw-track> for per-track, dispatched on <daw-editor> for master)
'daw-effect-add'; // Effect added: detail: {effectId, kind, type, params, index, url?, source?}
'daw-effect-remove'; // Effect removed: detail: {effectId}
'daw-effect-change'; // Params updated: detail: {effectId, params}
'daw-effect-bypass'; // Bypass toggled: detail: {effectId, bypassed}
'daw-effect-reorder'; // Effect moved: detail: {effectId, fromIndex, toIndex}
'daw-effect-error'; // An entry could not be restored by setEffectsState() and is a placeholder: detail: {effectId, message, url?, source?, type?}
// Spectrogram
'daw-spectrogram-ready'; // Visible viewport FFT complete: detail: {trackId, generation}
'daw-spectrogram-error'; // Visible viewport FFT failed: detail: {trackId, generation, error}
// Undo/redo
'daw-undo-state'; // canUndo/canRedo changed: detail: {canUndo, canRedo} — not implemented (#466); read editor.canUndo / editor.canRedo
// File loading
'daw-files-load-error'; // Decode/parse failed: detail: {file: File, error: unknown}
// Programmatic mutation
'daw-track-ready'; // Track finished loading: detail: {trackId}
'daw-track-removed'; // Track removed (DOM removal / removeTrack / controls): detail: {trackId} — fired after editor.tracks reflects the removal
'daw-track-error'; // Track failed to load: detail: {trackId, error}
'daw-clip-ready'; // Clip finished loading: detail: {trackId, clipId}
'daw-clip-error'; // Clip failed to load, was refused, or a change to it was (the other kind, it would overlap a clip of its track: #859, a time at the clip-time limit: #1066, an audio clip run past its audio: #1093), or was removed by the arrangement when its audio arrived (nothing of it left after its offset; its clip element stays), or was the part of a clip still loading that a take dropped (less than a grid unit of its peaks left after the take: #1067): detail: {trackId, clipId, error}
// Clip edits the user made (notifications, sent after the arrangement changed)
'daw-clip-move'; // A clip drag, a clip key or <daw-clip-controls> moved the clip: detail: {trackId, clipId, delta} — the delta applied, in seconds
'daw-clip-trim'; // The same three, for a trim with a non-zero delta: detail: {trackId, clipId, boundary: 'left' | 'right', delta} (seconds)
'daw-clip-split'; // splitAtPlayhead() split a clip: detail: {trackId, originalClipId, leftClipId, rightClipId}
// From the data elements (bubbling, composed; the editor listens to all but daw-clip-update)
'daw-track-connected'; // A <daw-track> connected or was moved: detail: {trackId, element}
'daw-track-update'; // A <daw-track> property changed: detail: {trackId, changed} — changed lists the property names
'daw-clip-connected'; // A clip element connected or was moved: detail: {clipId, element}
'daw-clip-update'; // A clip element's property changed after its first render: detail: {trackId, clipId} — a notification; the editor does not act on it
```

### `<daw-track>` API

**Attributes** (the page's declaration: never written by the editor, #848):

```
src              String    —        Audio source URL
name             String    —        Track display name
volume           Number    1        Track volume (0–1)
pan              Number    0        Stereo pan (-1 to 1)
pan-law          String    —        'mono' | 'stereo': the law the track enters with (default: its first decoded audio decides, #684)
muted            Boolean   false    Track is muted
soloed           Boolean   false    Track is soloed
timebase         String    —        'seconds' | 'ticks': what its clips hold on to at a tempo change (default: ticks for MIDI; for audio ticks in scale-mode="beats", else seconds)
record-armed     Boolean   false    Track is armed for recording — not implemented (#469)
input-device     String    —        MediaDeviceInfo.deviceId for mic input — not implemented (#469)
kind             String    audio    'audio' | 'midi'. What the track holds; every clip must be of this kind (#756)
render-mode      String    waveform 'waveform' | 'spectrogram' | 'both'. Audio tracks only; a MIDI track is a piano roll. 'both' reads back as set and draws the spectrogram, with a warning, until #491; 'split' is not a render mode: it warns and draws the waveform
```

**Properties (JS only):**

```typescript
track.recordArmed: boolean       // Reflects record-armed attribute — not implemented (#469)
track.inputDevice: string|null   // Reflects input-device attribute — not implemented (#469)
track.kind: 'audio' | 'midi'     // Reflects kind attribute (the default 'audio' is not written, #976); a change after the track has entered is ignored with a warning
track.name / volume / pan / panLaw / muted / soloed / timebase  // Live (#848; panLaw is 'auto' until the track has audio, #684): the arrangement's values while it holds the track (muted: the stored mute); a set is one undo step and never writes the attribute; the declaration otherwise
track.index: number              // Read-only: position in the arrangement the editor plays, -1 when not in it
track.trackId: TrackId            // Read-only: the id the track has in the arrangement and in every id-keyed editor method
track.src: string                // The src shorthand; a change after the track has entered replaces its clip with a new loading clip
track.renderMode: string         // The render-mode attribute's property (a set from code writes no attribute)
track.isRecording: boolean       // Read-only: currently recording (armed + editor.isRecording) — not implemented (#469)
track.inputStream: MediaStream   // Read-only: active mic stream when recording — not implemented (#469)
track.effects: EffectState[]     // Read-only. Per-track effects chain: [{id, type, params, bypassed}, ...]
track.spectrogramConfig: SpectrogramConfig | null  // Per-track override (null = inherit from editor)
```

**Methods:**

```typescript
track.arm(deviceId?: string): Promise<void>   // Arm for recording, request mic access — not implemented (#469)
track.disarm(): void                          // Disarm, release mic stream — not implemented (#469)
// Effects (per-track chain) — same API as editor master chain
track.addEffect(type: string, params?: Record<string, number>): string  // Returns effectId
track.removeEffect(effectId: string): void
track.setEffectParams(effectId: string, params: Record<string, number>): void
track.setEffectBypassed(effectId: string, bypassed: boolean): void
track.moveEffect(effectId: string, newIndex: number): void
track.addWamPlugin(url: string, initialState?: unknown): Promise<string>
track.addFaustEffect(dspCode: string, options?: { name?: string }): Promise<string>
track.getEffectsState(): Promise<SerializedEffectEntry[]>
track.setEffectsState(entries: SerializedEffectEntry[]): Promise<void>
track.openEffectGui(effectId: string, container: HTMLElement): Promise<HTMLElement>  // Mount a per-track effect's GUI into a consumer-provided container
track.closeEffectGui(effectId: string): void                                         // Detach the GUI (cached for reopen)
```

When `arm()` is called without a `deviceId`, it uses the default input device. The method requests mic permission via `getUserMedia()` and stores the stream for use when recording starts. Calling `arm()` on an already-armed track with a different `deviceId` switches the input device.

### `<daw-audio-clip>` and `<daw-midi-clip>`

One element per kind of clip: `<daw-audio-clip>` in an audio track, `<daw-midi-clip>` in a `<daw-track kind="midi">`.

**Attributes** (the page's declaration: never written by the editor, #848):

```
Both
start            Number    0        Position on timeline (seconds)
duration         Number    —        Clip duration (seconds). Defaults to the rest of the source after offset.
offset           Number    0        Where in the source the clip starts playing (seconds) — trim start
name             String    —        Clip label
color            String    —        Clip color for visual distinction

<daw-audio-clip>
src              String    —        Audio file URL
peaks-src        String    —        Pre-computed BBC audiowaveform peaks URL (.dat/.json) — a file that cannot be read or receives no data for 30 s: warned, drawn from the audio
gain             Number    1        Clip volume (0.0 to 1.0+)
fade-in          Number    0        Fade in duration (seconds)
fade-out         Number    0        Fade out duration (seconds)
fade-in-type     String    —        Fade-in curve: 'linear' | 'logarithmic' | 'sCurve' | 'exponential' (none: 'logarithmic'); without fade-in > 0 it waits for one
fade-out-type    String    —        Fade-out curve, as fade-in-type

<daw-midi-clip>
midi-channel     Number    —        MIDI channel (0-indexed, 9 = percussion)
midi-program     Number    —        MIDI program number (0-127)
```

**Properties (JS only):**

```typescript
midiClip.midiNotes: readonly MidiNoteData[] | null // The notes of a <daw-midi-clip>
// Live (#848): the arrangement's values while it holds the clip (after a drag, clip.start is where the
// clip is); a set is one undo step and never writes the attribute:
// both: start / duration / offset / name
// <daw-audio-clip>: gain / fadeIn / fadeOut / fadeInType / fadeOutType
// <daw-midi-clip>: midiNotes / midiChannel / midiProgram
```

Decoded audio is held by the editor's arrangement (#848), not exposed as properties on the element. There is no way to pass a decoded buffer or peak data through a clip element or `addClip`; give pre-computed peaks by URL (`peaks-src`, or `peaksSrc` in `addClip`).

Attributes are seconds, and so is the clip the arrangement holds (`start`, `offset`, `duration`): nothing is converted to samples, and a clip means the same at every sample rate.

```html
<!-- Single clip shorthand: <daw-track src="..."> expands to one implicit clip -->
<daw-track name="Vocals" src="/audio/vocals.mp3"></daw-track>

<!-- Equivalent explicit form -->
<daw-track name="Vocals">
  <daw-audio-clip src="/audio/vocals.mp3"></daw-audio-clip>
</daw-track>

<!-- Multi-clip with positioning, fades, and shared audio source -->
<daw-track name="Chorus Repeats">
  <daw-audio-clip
    src="/audio/chorus.mp3"
    start="0"
    duration="8"
    fade-in="0.5"
    fade-out="1.0"
    fade-in-type="sCurve"
    fade-out-type="sCurve"
  >
  </daw-audio-clip>
  <daw-audio-clip src="/audio/chorus.mp3" start="20" duration="8"> </daw-audio-clip>
  <daw-audio-clip src="/audio/chorus.mp3" start="40" duration="4" offset="2.0" fade-in="0.3">
  </daw-audio-clip>
</daw-track>

<!-- Pre-computed peaks for large files (render before decode) -->
<daw-track name="Full Mix">
  <daw-audio-clip src="/audio/full-mix.mp3" peaks-src="/peaks/full-mix.dat"> </daw-audio-clip>
</daw-track>
```

### Resource Caching

Fetch and decode are done once per source, by two owners:

- **Audio: the arrangement** (#848). It loads each `src` its clips name once (`arrangement.sources` reports each source as `pending`, `loaded` or `failed`), so multiple clip elements with the same `src` share one `AudioBuffer`: each clip is an independent window (start/offset/duration/fades) into the same data. Nothing is fetched until the editor has an adapter (the decode context is the adapter's). The loaded audio belongs to the arrangement and survives a disconnect of the editor; a load in flight at the disconnect is aborted and starts again with the next adapter. A source no state of the arrangement names any more is let go.
- **Peaks: the editor.** A `Map<string, Promise<WaveformData>>` keyed by `peaks-src`, scoped to the editor instance and cleared when the editor is disconnected, which also aborts the fetches in flight (#1151).

### `<daw-annotation-track>` API

**Attributes (reflected):**

```
editable           Boolean   false    Allow drag/resize of annotation boxes
link-endpoints     Boolean   false    Snap adjacent annotation boundaries together
continuous-play    Boolean   false    Auto-advance playback through annotations
box-label          String    'text'   Lane box label mode: 'text' | 'id' | 'none'
name               String    ''       Display label for the editor's controls-column lane row
height             Number    32       Lane height in whole pixels, read as <canvas height> (the default is not written until a set)
```

The annotation keys always work, while focus is in the track's lane or in a `<daw-annotation-list>` of it (see [Annotation Keyboard Controls](#annotation-keyboard-controls)). `box-label` only affects the timeline lane's box text — `'text'` shows the annotation's text lines joined with spaces (default), `'id'` shows the annotation's id, or a 1-based position when the id is a generated one, `'none'` renders bare region bars; `<daw-annotation-list>` always shows full text regardless of this setting. `name` mirrors `<daw-track name>` — an empty string (default) renders a blank spacer so setting it is opt-in and doesn't shift layout. `height` is the lane's height in pixels, also the height of its controls-column row; each lane has its own, and the beats grid starts below their sum. It follows `<canvas height>`: the text is read by HTML's integer rules (`"40px"` is 40, `"12.5"` is 12), a number set from JavaScript is cut to whole pixels, a value that gives no whole pixels from 1 to 2147483647 draws 32 (and warns once per element), the property reports the height drawn and the attribute keeps the page's text; every property set writes the drawn value to the attribute. Removing the attribute goes back to 32, and the default is not written onto the markup until a set (Lit's `useDefault`). A change to `height`, `name`, `box-label` or `editable` after the track connected redraws the lane and its controls-column row (#975).

**Properties (JS only):**

```typescript
annotationTrack.activeAnnotationId: string | null                  // Currently selected annotation
annotationTrack.annotationShortcuts: AnnotationShortcutMap | null  // Key remapping (null = defaults)
annotationTrack.annotations: AnnotationData[]                      // Live annotations in time order (fresh copies)
annotationTrack.annotationStore: Pick<AnnotationStore, 'getAnnotations'> & { subscribe(listener: () => void): () => void }  // Read-only store view
annotationTrack.annotationElements: DawAnnotationElement[]         // Child elements (pending and detached ones too)
```

**Methods:**

```typescript
annotationTrack.selectNext(): void
annotationTrack.selectPrevious(): void
annotationTrack.selectFirst(): void
annotationTrack.selectLast(): void
annotationTrack.clearSelection(): void
annotationTrack.playActive(): void
annotationTrack.moveStartBoundary(deltaMs: number): void
annotationTrack.moveEndBoundary(deltaMs: number): void
```

**Navigation with no active selection:** `selectNext()` with no `activeAnnotationId` selects the FIRST annotation (not the second); `selectPrevious()` with no selection selects the LAST annotation. Both wrap normally (last→first, first→last) once a selection exists. The keys of the widgets move from the focused annotation instead (core's `annotationIndexAfter`): with nothing selected, `ArrowDown` or `ArrowUp` selects the focused annotation itself (the first box or row unless focus was moved), as the first arrow key does in a native listbox with nothing selected.

**The keys belong to the widgets (#723):** the track listens for no key. Its lane in the editor and each `<daw-annotation-list>` of it handle a key pressed on one of their boxes or cells and hand it to the track, which runs core's `annotationWidgetAction` for the annotation that has focus. A key pressed elsewhere is not an annotation key. Before taking a key the track asks core's registry for the checks of the `<daw-keyboard-shortcuts>` in its own editor (`takenByShortcutsFirst`, #1170) whether one takes it first: a custom shortcut on the combination, or the Stop key of the `playback` preset while its editor is playing (so the first Escape of a playing editor stops it). A key it takes is prevented and stopped (the widget is in the shadow tree, below `<daw-keyboard-shortcuts>`' `document` listener). Keys it does not take (those, `Escape` with no selection, boundary keys when not `editable` or nothing selected) go on to `<daw-keyboard-shortcuts>`.

**Beats-mode variable-tempo limitation (seconds-based annotations only):** a **seconds-based** annotation (no `start-tick`/`end-tick`) positions its lane box with `left = floor(start_seconds * sampleRate / spp)` — using the same `spp` (`_renderSpp`) the beats grid uses. Clip positions in beats mode instead derive pixels from `startTick / ticksPerPixel` directly. Under a **fixed** tempo the two mappings agree, but under **variable tempo** (several tempos in the arrangement, or the page's `secondsToTicks`/`ticksToSeconds` callbacks), a seconds-based annotation's box drifts out of alignment with the tick-positioned clips and grid. A **tick-based** annotation (both `start-tick` and `end-tick` set) does not have this limitation: its lane box uses the same clip-identical tick math as clips (`round(tick / ticksPerPixel)`), so it stays pixel-exact under variable tempo. Give drifting annotations first-class tick positions (`start-tick`/`end-tick`) to eliminate the limitation.

The editor keeps a tick-based annotation's seconds cache fresh via a sweep (`AnnotationController.deriveSecondsCaches`) that runs after every change of a registered track's store, when a track is registered, and when the editor's `bpm`, `ppqn` or tempo callbacks change (not on a `bpm` change while the two tempo callbacks are both set), when an engine is built, and on every tempo change of the engine, one set at a tick included; it writes the store once, and only when a seconds value differs. The sweep is core's `createAnnotationSecondsSweep`, which React's `WebAudioProvider` runs too. It converts with the page's tempo callbacks, else with the arrangement's tempos (120 bpm when it has none), as the clips are placed. Temporal-mode rendering reads these seconds.

**Events (`<daw-annotation>` / `<daw-annotation-track>`):**

```typescript
'daw-annotation-connected'; // <daw-annotation> mounted: detail: {annotationId, element}
'daw-annotation-update'; // the annotation's live values changed (start/end, ticks or text; once per synchronous run, not on entry): detail: {annotationId}
'daw-annotation-select'; // activeAnnotationId changed on a track (incl. clear → null): detail: {annotation: AnnotationData | null}
'daw-annotation-track-connected'; // <daw-annotation-track> mounted: detail: {element}
'daw-error'; // annotation shortcut action threw: detail: {operation: 'annotation-shortcut', key, error}
```

All bubble and compose (cross Shadow DOM boundaries). `daw-annotation-select` is dispatched on the `<daw-annotation-track>` element (`e.target` identifies which track), consumed by `<daw-annotation-list for="...">` to sync its active row.

### `<daw-player>` API

> Core implemented in #473 (epic #454). Wraps `@waveform-playlist/media-element-playout`. Outstanding follow-ups: effects (#475), `<daw-playback-rate>` element (#476), transport-compat tests (#474), annotations (#477).

A lightweight single-track audio player that uses `HTMLMediaElement` (`<audio>`) internally — no Tone.js, no EditorEngine. Ideal for podcast players, music previews, audiobook readers, or any scenario that needs waveform visualization without multi-track editing.

**Attributes** (none reflects):

```
src              String    —        Audio source URL
name             String    —        What a screen reader hears the audio called
peaks-src        String    —        Pre-computed BBC audiowaveform peaks URL (.dat/.json) — a file that cannot be read or receives no data for 30 s: scrubber only, daw-ready fires
wave-height      Number    100      Waveform height in px
timescale        Boolean   false    Show time ruler
mono             Boolean   false    Mono waveform rendering
bar-width        Number    1        Waveform bar width
bar-gap          Number    0        Waveform bar gap
rounded-bars     Boolean   false    Pill-shaped bar caps (radius bar-width/2)
automatic-scroll Boolean   false    Follow playhead — not implemented
playback-rate    Number    1        Playback speed (the audio element decides which rates play)
```

**Properties (JS only):**

```typescript
player.isPlaying: boolean            // Read-only: playback state
player.isPaused: boolean             // Read-only: a play was paused and not stopped since (#726)
player.currentTime: number           // Current playback position (seconds)
player.duration: number              // Read-only: total duration (seconds)
player.volume: number                // Volume (0–1)
player.announcementText: Partial<AnnouncementText> | undefined // What a screen reader is told (see Live Region Announcements)
player.effects: EffectState[]        // Read-only: effects chain — not implemented (#475)
player.audioElement: HTMLAudioElement | null // Read-only: underlying <audio> element (null before the player has one)
player.theme: DawcoreTheme           // Theme object — not implemented
```

**Methods:**

```typescript
player.play(): void
player.pause(): void
player.stop(): void
player.seekTo(time: number): void
player.setPlaybackRate(rate: number): void
player.setVolume(volume: number): void
player.announce(message: string, options?: { assertive?: boolean }): void
// Effects — same API as editor/track
player.addEffect(type: string, params?: Record<string, number>): string // not implemented (#475)
player.removeEffect(effectId: string): void // not implemented (#475)
player.setEffectParams(effectId: string, params: Record<string, number>): void // not implemented (#475)
player.setEffectBypassed(effectId: string, bypassed: boolean): void // not implemented (#475)
player.moveEffect(effectId: string, newIndex: number): void // not implemented (#475)
```

**Events:**

```typescript
'daw-ready'; // Audio metadata loaded and the peaks settled: drawn, or failed or stalled (scrubber only)
'daw-play'; // Playback started
'daw-pause'; // Playback paused
'daw-stop'; // Playback stopped (the cursor returns to where the play began)
'daw-timeupdate'; // Playback time changed (RAF)
'daw-ended'; // Playback reached end of audio (the cursor returns to where the play began)
'daw-error'; // The audio could not be loaded, or a play failed: detail: {operation: 'load' | 'play', error}
```

**AudioContext lifecycle:** The player uses `HTMLMediaElement` directly — no AudioContext needed for basic playback. When the first effect is added via `addEffect()`, the player lazily creates an AudioContext, connects the `<audio>` element through a `MediaElementAudioSourceNode`, routes through the effects chain, and connects to the destination. This means zero Web Audio overhead for simple playback use cases.

**Children (planned, #477):** `<daw-player>` does not yet render `<daw-annotation-track>` / `<daw-annotation>` children for lyric display, chapter markers, or transcription overlays — only `<daw-editor>` hosts the annotation lane today (see [`<daw-annotation-track>` API](#daw-annotation-track-api)). The markup below is the target shape once #477 lands.

```html
<!-- Simple player -->
<daw-player src="/audio/episode-42.mp3" wave-height="80" timescale></daw-player>

<!-- Player with transport controls (annotation children not yet supported, #477) -->
<daw-player id="my-player" src="/audio/song.mp3" wave-height="64">
  <daw-annotation-track editable>
    <daw-annotation start="0" end="30">Intro</daw-annotation>
    <daw-annotation start="30" end="120">Verse 1</daw-annotation>
    <daw-annotation start="120" end="180">Chorus</daw-annotation>
  </daw-annotation-track>
</daw-player>

<daw-transport for="my-player">
  <daw-play-pause-button></daw-play-pause-button>
  <daw-stop-button></daw-stop-button>
  <daw-time-display></daw-time-display>
  <daw-playback-rate></daw-playback-rate>
  <daw-volume-slider></daw-volume-slider>
  <!-- master volume: not implemented (#467) -->
</daw-transport>

<!-- Player with effects (AudioContext created lazily) -->
<script>
  const player = document.querySelector('daw-player');
  player.addEffect('native-delay', { delayTime: 0.25, feedback: 0.4 }); // not implemented (#475)
  // AudioContext now exists, audio routed through the delay
</script>
```

### Transport Compatibility

`<daw-transport>` resolves the element with the ID given by its `for` attribute, including a `<daw-editor>` or `<daw-player>`. The table covers both shipped and planned controls. The [Element Registry](#element-registry) tracks implementation status.

| Element                     | `<daw-editor>` | `<daw-player>` | Notes                                                               |
| --------------------------- | :------------: | :------------: | ------------------------------------------------------------------- |
| `<daw-play-pause-button>`   |      Yes       |      Yes       |                                                                     |
| `<daw-stop-button>`         |      Yes       |      Yes       |                                                                     |
| `<daw-rewind-button>`       |      Yes       |      Yes       |                                                                     |
| `<daw-fast-forward-button>` |      Yes       |      Yes       |                                                                     |
| `<daw-time-display>`        |      Yes       |      Yes       |                                                                     |
| `<daw-volume-slider>`       |      Yes       |      Yes       | Master volume in transport context: not implemented (#467)          |
| `<daw-playback-rate>`       |      Yes       |      Yes       |                                                                     |
| `<daw-undo-button>`         |      Yes       |       No       | Player has no undo stack                                            |
| `<daw-redo-button>`         |      Yes       |       No       | Player has no undo stack                                            |
| `<daw-loop-button>`         |      Yes       |       No       | Player has no selection-based loop                                  |
| `<daw-record-button>`       |      Yes       |       No       | Player doesn't support recording                                    |
| `<daw-selection-start>`     |      Yes       |       No       |                                                                     |
| `<daw-selection-end>`       |      Yes       |       No       |                                                                     |
| `<daw-time-format>`         |      Yes       |       No       | Player has no `setTimeFormat()`                                     |
| `<daw-tempo>`               |      Yes       |       No       |                                                                     |
| `<daw-time-signature>`      |      Yes       |       No       |                                                                     |
| `<daw-snap-to>`             |      Yes       |       No       |                                                                     |
| `<daw-scale-mode>`          |      Yes       |       No       |                                                                     |
| `<daw-zoom-in>`             |      Yes       |       No       | Player has fixed zoom                                               |
| `<daw-zoom-out>`            |      Yes       |       No       |                                                                     |
| `<daw-clip-controls>`       |      Yes       |       No       | Its own `for`, in a `<daw-transport>` or not; a player has no clips |

The record button is unavailable (`aria-disabled="true"`, `:state(unavailable)`) and the time-format control disables its select when the resolved target lacks a required method; both with a `<daw-player>` target. A `pointerdown` on the unsupported control host logs a console warning once per control for that message. #474 tracks tests and an example with a real player, and whether to add time-format support to the player.

---

## Styling

### CSS Custom Properties (Theme)

Replace styled-components theme with CSS custom properties:

```css
daw-editor {
  --daw-wave-color: #ffc47a;
  --daw-clip-boundary-color: #ad6020; /* a trim handle's line */
  --daw-fade-overlay-color: rgba(200, 100, 80, 0.5); /* a clip's fade fill (fades) */
  --daw-fade-curve-color: #ad6020; /* the line along the fade curve; default --daw-clip-boundary-color */
  --daw-playhead-color: #d08070;
  --daw-playhead-edge-color: #000; /* the playhead's edge on each side; default black or white, by the playhead's colour */
  --daw-selection-color: rgba(99, 199, 95, 0.3);
  --daw-background: #1a1a2e;
  --daw-track-background: #16213e;
  --daw-ruler-color: #c49a6c;
  --daw-ruler-background: #0f0f1a;
  --daw-ruler-minor-tick-color: rgba(196, 154, 108, 0.6); /* default: --daw-ruler-color at 60% */
  --daw-ruler-minor-label-color: rgba(196, 154, 108, 0.75); /* default: --daw-ruler-color at 75% */
  --daw-controls-background: #1a1a2e;
  --daw-controls-text: #e0d4c8;
  /* Track controls (#493); defaults in styles/theme.ts THEME_DEFAULTS */
  --daw-controls-text-muted: color-mix(
    in srgb,
    #e0d4c8 70%,
    #1a1a2e
  ); /* default: 70 % of the text over the background */
  --daw-controls-button-background: rgba(255, 255, 255, 0.06);
  --daw-controls-button-hover-background: rgba(255, 255, 255, 0.12);
  --daw-controls-button-border: rgba(255, 255, 255, 0.1);
  --daw-controls-mute-color: #d08070; /* pressed Mute: solid fill and border */
  --daw-controls-solo-color: #63c75f; /* pressed Solo */
  --daw-controls-record-color: #d08070; /* Record during a take; default --daw-controls-mute-color */
  --daw-controls-pressed-text: #1a1a2e; /* the word on a pressed fill */
  --daw-controls-remove-color: #d08070; /* the remove glyph under the pointer */
  --daw-controls-slider-track: rgba(255, 255, 255, 0.36);
  --daw-controls-slider-thumb: #e0d4c8; /* default: --daw-controls-text */
  --daw-track-border: rgba(255, 255, 255, 0.05); /* the line under each track's row */
  --daw-selected-track-background: rgba(99, 199, 95, 0.08); /* the selected track's row */
  --daw-selected-track-indicator-color: #ad6020; /* its mark: a bar and two lines; default --daw-clip-boundary-color */
  --daw-selected-clip-indicator-color: #ad6020; /* the line around the selected clip; default --daw-selected-track-indicator-color */
  --daw-controls-width: 180px; /* Track-controls column width */
  --daw-clip-header-background: rgba(0, 0, 0, 0.4);
  --daw-clip-header-text: #e0d4c8;
  --daw-min-height: 200px; /* Min scroll-area height for empty editor / drop zone */
  --daw-placeholder-clip-opacity: 0.5; /* The body of a clip whose audio is still loading; its header is not dimmed */
  --daw-clip-failed-color: #e06c75; /* Outline and tint of a clip whose audio failed */
  --daw-spectrogram-background: #000;
  /* Annotation lane */
  --daw-annotation-lane-background: rgba(0, 0, 0, 0.15);
  --daw-annotation-lane-border: rgba(255, 255, 255, 0.08);
  --daw-annotation-box-background: rgba(196, 154, 108, 0.2);
  --daw-annotation-box-border: #c49a6c;
  --daw-annotation-text-color: #e0d4c8;
  --daw-annotation-playing-background: rgba(196, 154, 108, 0.32); /* the list's default is 0.12 */
  --daw-annotation-active-background: rgba(196, 154, 108, 0.45); /* the list's default is 0.25 */
}

daw-annotation-list {
  --daw-annotation-list-background: #16213e;
  --daw-annotation-list-max-height: 240px;
}
```

The grid's and the piano roll's properties are under [Timeline Grid](#timeline-grid) and [Piano-Roll Theming](#piano-roll-theming). Where to set them: no element declares one on itself; every property in the block is read with a fallback, so it may be set on `<daw-editor>` or on any ancestor (`:root`, a wrapper, `<body>`), and a value on the editor wins over an ancestor's. Every fallback of a theme colour is the editor's own default, from one table (`THEME_DEFAULTS`), so an element outside an editor looks as it does inside one. `<daw-transport>` has no shadow root and sets none: its buttons read `--daw-controls-background` / `--daw-controls-text` from whatever they inherit. `<daw-annotation-list>` also reads `--daw-annotation-text-color`, `--daw-annotation-box-border`, `--daw-annotation-playing-background` and `--daw-annotation-active-background`; a list outside the editor does not inherit the editor's values.

**Forced colours** (`forced-colors: active`): the canvases (`<daw-waveform>`, `<daw-piano-roll>`, `<daw-ruler>`) draw in `FORCED_SYSTEM_COLORS` from `@waveform-playlist/core` and redraw when forced colours turn on or off (`ForcedColorsController`); `<daw-playhead>`, `<daw-selection>`, `<daw-grid>`'s line elements and the clips' trim handles take `forced-color-adjust: none` and a system colour from the same object (`Highlight`; the selection a see-through fill with solid edges; the grid's lines `GrayText`, the minor ones dashed; a trim handle a `Highlight` line; the selected track's mark `Highlight`, its bar 6 px wide; a clip's fades a see-through `GrayText` fill and a `GrayText` line). The properties of those parts (`--daw-wave-color`, `--daw-selected-track-indicator-color`, `--daw-piano-roll-note-color`, `--daw-ruler-color`, `--daw-ruler-minor-tick-color`, `--daw-ruler-minor-label-color`, `--daw-grid-major-line`, `--daw-grid-minor-line`, `--daw-grid-highlight`, `--daw-playhead-color`, `--daw-selection-color`, `--daw-clip-boundary-color`, `--daw-fade-overlay-color`, `--daw-fade-curve-color`) are not read there; the ruler's labels are elements, whose colours the browser forces. React's editor uses the same colours.

### CSS Parts (External Styling)

```css
/* Style internal parts from outside */
/* Not implemented (#494): no element exposes the parts below. The parts that exist: part="button" on the
   transport buttons; part="control" on the track buttons and sliders, with "label" and "value" on a slider;
   part="name" on <daw-track-name>; on the editor, "controls-row" and the strip's parts forwarded as
   "track-controls-<part>" */
daw-editor::part(timescale) {
  font-family: 'Courier New';
}
daw-editor::part(track) {
  border-bottom: 1px solid #333;
}
daw-editor::part(cursor) {
  width: 2px;
}
daw-track::part(controls) {
  width: 200px;
}
daw-track::part(waveform) {
  background: #111;
}
daw-vu-meter::part(segment) {
  border-radius: 2px;
}
```

### Slots

> **Hybrid model (decision 2026-06-11, updated with #485 and #484):** the default is the `<daw-track-controls>` strip, rendered by the editor in the frozen controls column and made of the eight track elements (the four mix controls of #485 and the name, remove, grip and move elements of #484). The elements also work anywhere on the page, linked by id (next section). `slot="controls"` content inside a `<daw-track>` replaces that track's strip (#484, epic #457), and an element with no `for` and no `trackId` inside a `<daw-track>` links to it by nesting.

```html
<daw-editor>
  <!-- Tracks: assigned to slots by the editor -->
  <daw-track src="vocals.mp3" name="Vocals">
    <!-- Named slot: custom track controls -->
    <div slot="controls">
      <daw-volume-slider></daw-volume-slider>
      <daw-pan-slider></daw-pan-slider>
      <button>FX</button>
    </div>
  </daw-track>
</daw-editor>
```

- **The `<daw-track>`'s shadow root** holds one `<slot name="controls">` and nothing else: its children stay light-DOM children, and content other than `slot="controls"` is not drawn.
- **The editor's rows.** Every row of the controls column is a `.controls-row` (`part="controls-row"`: the track's height, a 1px bottom border, the controls background, `overflow: hidden`) holding the strip, or a slot the editor assigns the `<daw-track>` to (manual slot assignment, redone after each render; a `slot` attribute on a direct child of the editor is ignored). A row is custom while the track is live, its `<daw-track>` is a direct child of the editor (`assign()` slots only the host's own children) and it has `slot="controls"` content. The `<daw-track>` in a row is the size container, so page `@container` rules resolve against it. A row selects its track on a click and an `input` (both in the capture phase) and on focusin, and the reorder drag selects it and moves it.
- **Linking by nesting.** See the next section and the lifecycle table in "Element Lifecycle".
- **What the column does to the content:** it takes the wheel, clips (menus go in the top layer: `popover`, `<dialog>`), and moves focus to the same control of the next track when its track goes (#1115). Page-facing rules: `packages/dawcore/COMPONENTS.md`, `<daw-editor>` and `<daw-track>`.

### Custom Controls and Linking by Id

The four control elements (`<daw-mute-button>`, `<daw-solo-button>`, `<daw-volume-slider>`, `<daw-pan-slider>`, #485) link to a track by id, as `<label for>` links to its control, so they can sit anywhere on the page, also before the editor in the HTML:

```html
<section aria-label="Mixer">
  <daw-mute-button for="vox"></daw-mute-button>
  <daw-volume-slider for="vox"></daw-volume-slider>
  <daw-pan-slider for="vox">Balance</daw-pan-slider>
</section>

<daw-editor id="my-editor">
  <daw-track id="vox" src="vocals.mp3" name="Vocals"></daw-track>
</daw-editor>

<script type="module">
  // A track with no element: trackId + editor.
  const editor = document.getElementById('my-editor');
  const slider = document.createElement('daw-volume-slider');
  slider.trackId = await editor.addTrack({ name: 'Drums', src: 'drums.mp3' });
  slider.editor = editor;
  document.body.append(slider);
</script>
```

- **Linking.** In this order: `for` names a `<daw-track>`'s DOM id in the element's own tree, and the editor is the track's `closest('daw-editor')`; `trackId` + `editor` name a track with no element (`for` wins over them, one warning); with no `for` and no `trackId` (`''` and `undefined` count as not set), the nearest `<daw-track>` ancestor, walking up through shadow roots and stopping at a `<daw-editor>` (#484). Inside a `<daw-track>`, `trackId` without `editor` is unlinked with one warning, and `editor` without `trackId` links only when it is that track's editor (else unlinked, one warning naming both); both warnings come after the element's property batch, so `trackId` then `editor` set in one task never warns. The link is resolved again whenever it can change (connect, `moveBefore()`, a change of `for` / `trackId` / `editor`, for `for` an element added, removed or re-id'd in the tree, the definition of `<daw-editor>` / `<daw-track>`), never trusted past those: a `<daw-track>` replaced by one with the same id is followed, one moved to another editor is followed there.
- **Changing the mix.** A control calls `editor.updateTrack(trackId, partial, { gesture })` (a slider's gesture: one drag or key press is one undo step; mute and solo pass none). There is no event a control fires for the editor to act on: the `daw-track-control` event of the strip was removed with #485. An app's own control does the same: `editor.updateTrack(id, { muted: true })`, and follows the mix with `editor.arrangement.subscribe`.
- **Following.** The elements keep no copy of the mix: they draw what the editor reports from its arrangement (Undo and Redo included) and redraw when it changes, also while the editor is out of the page. A control linked by `for` remembers the track it last found and follows it through its editor while the track has no `<daw-track>` in the control's tree (an Undo of `removeTrack()`, a reparented editor).
- **No track.** Unavailable (`aria-disabled`), `:state(unlinked)`, no warning while waiting (one when `for` names a defined element that is not a `<daw-track>`, and the two nesting warnings above). A `<daw-track>` in no editor is drawn from its declaration, unavailable, for a `for` element and a nested one alike.
- **Words.** The element's own (text content, `label`, `formatValue`, `formatValueText`), then the editor's `trackControlStrings`, then English; the spoken name includes the track's name (`Mute, Vocals`). See `packages/dawcore/COMPONENTS.md`, "Track Control Elements".
- **Selection.** A control on the page does not select its track; the strip and a custom controls row do (a click, a focus or a slider's change anywhere in them), through the writable `editor.selectedTrackId`.

**Name, remove and move (#484).** `<daw-track-name>`, `<daw-remove-track-button>`, `<daw-move-track-button direction="up|down">` and `<daw-track-grip>` link the same way (one implementation, `TrackLinkedElement`). The buttons draw their content (a default slot; `×`, `▲` / `▼`, `⠿` otherwise) and are named by `label`, else `trackControlStrings` (`removeTrack`, `moveTrackUp`, `moveTrackDown`, `dragToReorder` of the track's name), never by their content. They call `editor.removeTrack` / `editor.reorderTrack`; a press on the grip starts the editor's reorder drag (past 3 px up or down, for a finger with `touch-optimized` after its hold), whose row follows the pointer's movement, so a grip anywhere on the page works, and a grip removed, moved or relinked mid-drag cancels it. The grip and the move buttons are unavailable while `track-reordering` is off and for a track waiting to enter, and the grip while its editor is out of the page; the editor's `trackReordering` setter redraws them and cancels a drag when it turns off. There is no request event: `daw-track-remove`, `daw-track-reorder` and `daw-track-reorder-grab` were removed with #484, so a page starts the library's drag only through a `<daw-track-grip>` (whose content can be any markup).

**Custom controls of other kinds** (an FX button) need no library contract: they call the editor's methods with the track's id (`trackEl.addEffect(…)`, `editor.removeTrack(trackEl.trackId)` for a delete button of your own), or dispatch their own bubbling, composed events for the app to handle.

---

## Drag & Drop

**Decision (shipped):** the original plan was `@dnd-kit/dom`. The implementation instead uses **native pointer events** — no drag library at all (`packages/dawcore/src/interactions/`):

- `PointerHandler` — timeline interactions: click-to-seek, drag-to-select, track selection.
- `ClipPointerHandler` — clip move and boundary trim via `setPointerCapture`, with a small `DRAG_THRESHOLD` to distinguish clicks from drags.

Both handlers talk to the engine through narrow contracts (`moveClip`, `trimClip`, `constrainTrimDelta`, `getClipBounds`) so collision and bounds logic stays engine-side, and a drag previews in the view and makes one `moveClip` / `trimClip` call on release, which is its one undo step; a cancel writes nothing (#848). Snapping uses `snapTickLine` / `snapTick` / `snapSample` from `@waveform-playlist/core` (through `src/interactions/snap-position.ts`) driven by the editor's `snapTo` value, at clip moves and trims, the selection and a seek click, in both scale modes.

Note for E2E tests: synthetic `dispatchEvent(new PointerEvent(...))` cannot drive these handlers — `setPointerCapture` throws for fabricated pointerIds. Use real input (`page.mouse.*`).

---

## Effects

Effects are **imperative only** — no `<daw-effect>` element. Effects are configuration (how audio sounds), not content (what's in the track). The same API surface is available on both `<daw-editor>` (master chain) and `<daw-track>` (per-track chain).

**Decision (shipped — epics #412/#413/#414):** the original plan was 20 built-in Tone.js effects. The implementation instead ships a small **native Web Audio registry** plus **open plugin standards** (WAM 2.0 and in-browser Faust compilation) for everything richer. No Tone.js dependency in the effects path.

### Effect State

```typescript
interface EffectState {
  id: string; // Generated unique ID
  kind: string; // 'native' | 'wam'
  type: string; // Registry key (e.g., 'native-delay') or 'wam'
  params: Record<string, number>; // Current parameter values
  bypassed: boolean;
  url?: string; // WAM plugin source URL (url-loaded plugins)
  source?: { faust: string }; // Faust entries: the DSP source they were compiled from
  label?: string; // Human-readable name (e.g. a WAM descriptor's name)
  error?: string; // Set when the entry is a non-functional placeholder
}
```

Chain state round-trips via `getEffectsState()` / `setEffectsState()` — native params, WAM plugin state, and Faust sources (recompiled on restore) are all serializable (#424).

### Built-in Effects (native Web Audio)

Built-ins use a `native-` prefix and plain Web Audio nodes:

| Type                   | Label           | Category | Params                                            |
| ---------------------- | --------------- | -------- | ------------------------------------------------- |
| `native-gain`          | Gain            | dynamics | `gain`                                            |
| `native-filter`        | Lowpass Filter  | filter   | `frequency`, `q`                                  |
| `native-highpass`      | Highpass Filter | filter   | `frequency`, `q`                                  |
| `native-bandpass`      | Bandpass Filter | filter   | `frequency`, `q`                                  |
| `native-notch`         | Notch Filter    | filter   | `frequency`, `q`                                  |
| `native-peaking`       | Peaking EQ      | filter   | `frequency`, `q`, `gain` (dB)                     |
| `native-lowshelf`      | Low Shelf       | filter   | `frequency`, `gain` (dB)                          |
| `native-highshelf`     | High Shelf      | filter   | `frequency`, `gain` (dB)                          |
| `native-compressor`    | Compressor      | dynamics | `threshold`, `knee`, `ratio`, `attack`, `release` |
| `native-stereo-panner` | Stereo Panner   | spatial  | `pan`                                             |
| `native-delay`         | Delay           | delay    | `delayTime`, `feedback`, `wet`                    |

As in Web Audio, `q` means two things: for `native-filter` (lowpass) and `native-highpass` it is the resonance peak at the cutoff in dB (about −3 is a flat Butterworth response, the `native-highpass` default); for bandpass, notch and peaking it is the linear quality factor.

Each biquad shape is its own type because effect params are numeric — a filter `type` param would not fit `Record<string, number>` or the generic parameter panel. Each type exposes only the params its shape uses (Web Audio ignores `Q` on shelves and `gain` on everything but peaking/shelves).

### WAM & Faust Plugins

Richer effects come from plugin standards rather than a large built-in set:

- `addWamPlugin(url, initialState?)` loads a [WAM 2.0](https://www.webaudiomodules.com/) plugin into the chain (optional `@dawcore/wam` peer). Plugin GUIs (`createGui`/`destroyGui`), generic parameter fallback panels, state persistence, and offline export through WAM chains are supported.
- `addFaustEffect(dspCode, { name? })` compiles Faust DSP source in the browser to a WAM (optional `@dawcore/faust` peer).

Chain operations never branch on entry kind — native and plugin entries support the same bypass/reorder/remove/params surface.

### Effect GUIs

Effect editor GUIs are **host-agnostic** — the consumer supplies the container element the panel mounts into. The same two methods are available on both `<daw-editor>` (master chain) and `<daw-track>` (per-track chain):

- `openEffectGui(effectId, container)` mounts the effect's GUI into `container` and resolves with the mounted element. WAM plugins render their own GUI (`createGui`); native effects — and WAM plugins that ship no custom GUI — get a generic parameter panel built from the registry param definitions. A panel edit routes through the same path as `setEffectParams`, so it applies the change AND dispatches `daw-effect-change`.
- `closeEffectGui(effectId)` detaches the panel but **caches** it — reopening remounts the same element, preserving GUI state. The GUI is destroyed only when the effect is removed from the chain. Calling `closeEffectGui` on a never-opened id warns but never throws; an error-placeholder entry refuses to open.

```javascript
// Open a WAM plugin's GUI into your own container element
const panel = document.getElementById('plugin-panel');
await track.openEffectGui(wamId, panel);

// Detach (cached — reopen is cheap and preserves state)
track.closeEffectGui(wamId);
```

### Per-Track Effects by ID (element-less tracks)

The `<daw-track>` element methods above require a `<daw-track>` DOM element. Tracks created **without** one — drag-dropped via `<daw-editor file-drop>`, or a track an Undo brought back after its element was removed — have a `trackId` but no element to call methods on. `<daw-editor>` exposes the same per-track surface addressed by `trackId` so those tracks can carry their own insert chain:

```typescript
editor.addTrackEffect(trackId: TrackId, type: string, params?: Record<string, number>): string
editor.addTrackWamPlugin(trackId: TrackId, url: string, initialState?: unknown): Promise<string>
editor.addTrackFaustEffect(trackId: TrackId, dspCode: string, options?: { name?: string }): Promise<string>
editor.removeTrackEffect(trackId: TrackId, effectId: string): void
editor.setTrackEffectParams(trackId: TrackId, effectId: string, params: Record<string, number>): void
editor.setTrackEffectBypassed(trackId: TrackId, effectId: string, bypassed: boolean): void
editor.moveTrackEffect(trackId: TrackId, effectId: string, newIndex: number): void
editor.trackEffects(trackId: TrackId): EffectState[]
editor.openTrackEffectGui(trackId: TrackId, effectId: string, container: HTMLElement): Promise<HTMLElement>
editor.closeTrackEffectGui(trackId: TrackId, effectId: string): void
editor.getTrackEffectsState(trackId: TrackId): Promise<SerializedEffectEntry[]>
editor.setTrackEffectsState(trackId: TrackId, entries: SerializedEffectEntry[]): Promise<void>
```

`daw-effect-*` events dispatch from the track's `<daw-track>` element when one exists (so they bubble identically to the element-method path), else from the editor for element-less tracks. The `<daw-track>` element methods are thin sugar over these — `track.addEffect(type)` is `editor.addTrackEffect(track.trackId, type)` — so both entry points hit the same chain and fire the same events.

```javascript
// A stem dropped onto <daw-editor file-drop> — no <daw-track> element exists.
editor.addEventListener('daw-track-ready', async (e) => {
  const { trackId } = e.detail;
  await editor.addTrackWamPlugin(trackId, 'https://example.com/plugin/index.js');
});
```

### Effect Registry

Custom native effects register alongside the built-ins:

```typescript
import { registerEffect, getEffectDefinitions } from '@waveform-playlist/core';

registerEffect('my-highpass', {
  label: 'Highpass Filter',
  category: 'filter',
  create: (audioContext, params) => {
    const node = new BiquadFilterNode(audioContext, {
      type: 'highpass',
      frequency: params.frequency,
    });
    return {
      input: node,
      output: node,
      applyParams: (p) => {
        if (p.frequency !== undefined) node.frequency.value = p.frequency;
      },
    };
  },
  defaults: { frequency: 200 },
  params: {
    frequency: { min: 20, max: 2000, step: 1, unit: 'Hz' },
  },
});

// Query available effects (built-in + registered)
const allEffects = getEffectDefinitions();
```

**Registration shapes** (see `packages/core/src/effects/registry.ts`):

```typescript
interface NativeEffectDefinition {
  label: string;
  category: string;
  defaults: Record<string, number>;
  params: Record<string, EffectParamDef>;
  wetParam?: string; // Name of the wet/dry param, when the effect has one
  // Optional async per-context setup (e.g. audioWorklet.addModule) — see below:
  prepare?: (audioContext: BaseAudioContext) => Promise<void>;
  // Must work on any BaseAudioContext so the same definitions serve offline rendering:
  create: (audioContext: BaseAudioContext, params: Record<string, number>) => NativeEffectInstance;
  /**
   * Set by a host library on the effects of its own catalogue (dawcore's
   * `native-*`), never by an app. A host lists its own catalogue plus what
   * the app registered: the React effect picker leaves these out. The effect
   * can still be added by id anywhere.
   */
  builtIn?: boolean;
}

interface NativeEffectInstance {
  input: AudioNode; // Chain attachment points (same node for single-node effects)
  output: AudioNode;
  applyParams: (params: Record<string, number>) => void; // In-place — chain never rebuilds for param changes
  dispose?: () => void;
}

interface EffectParamDef {
  min: number;
  max: number;
  step?: number;
  unit?: string; // 's', 'ms', 'Hz', 'dB', '%'
  label?: string; // Display name for a parameter panel; defaults to the parameter's key
}
```

The built-ins use this same shape internally — `registerEffect` adds to the same map. Calling `addEffect('unknown-type')` throws with a clear error listing available types.

**Async preparation (`prepare`, #657).** An `AudioWorkletNode`-backed effect needs `audioWorklet.addModule(url)` to have resolved on the same context before `create` runs — and `exportAudio()` renders on an `OfflineAudioContext` the consumer never sees. A definition's optional `prepare(audioContext)` hook runs once per context (memoized per type; a failed run is retried on the next call):

- `exportAudio()` awaits it on the offline context before the first `create` of that type.
- `setEffectsState()` awaits it on the live context (a failure becomes a placeholder, like any failed native restore).
- `addEffect()` / `addTrackEffect()` are synchronous and cannot — call `await editor.prepareEffect(type)` first (or `prepareEffect(type, audioContext)` from `@waveform-playlist/core`). Without it, the error thrown by `create` is rewrapped with that hint.

### Usage

```javascript
// Per-track effects
const track = document.querySelector('daw-track[name="Vocals"]');
const delayId = track.addEffect('native-delay', { delayTime: 0.25, feedback: 0.4 });
const filterId = track.addEffect('native-filter', { frequency: 800 });

// Master effects
const compId = editor.addEffect('native-compressor', { threshold: -24, ratio: 4 });

// WAM plugin (optional @dawcore/wam peer)
const wamId = await editor.addWamPlugin('https://example.com/plugin/index.js');

// Faust DSP compiled in the browser (optional @dawcore/faust peer)
const faustId = await editor.addFaustEffect(dspSource, { name: 'My Verb' });

// Real-time parameter updates (no chain rebuild)
track.setEffectParams(delayId, { delayTime: 0.5 });

// Bypass: effects with a wetParam store the original wet and set it to 0;
// effects without one are bypassed by disconnection.
track.setEffectBypassed(delayId, true);
track.setEffectBypassed(delayId, false);

// Reorder and remove
track.moveEffect(filterId, 0); // Move filter before delay
track.removeEffect(filterId);

// Read current state
console.log(track.effects); // EffectState[] (see Effect State above)
console.log(editor.effects); // Master chain, same shape
```

### Effect Events

Events are dispatched from the element that owns the chain. Per-track effect events bubble up to `<daw-editor>`, so you can listen on the editor for all effect changes.

```javascript
// Listen on a specific track
track.addEventListener('daw-effect-add', (e) => {
  console.log('Added', e.detail.type, 'at index', e.detail.index);
});

// Listen on editor to catch ALL effect changes (master + any track)
editor.addEventListener('daw-effect-bypass', (e) => {
  const track = e.target.closest('daw-track');
  if (track) {
    console.log('Track effect bypassed:', track.name, e.detail.effectId);
  } else {
    console.log('Master effect bypassed:', e.detail.effectId);
  }
});
```

### Offline Rendering / WAV Export

`editor.exportAudio()` renders offline through all effect chains (per-track + master) and the clips' fades, by the function both adapters play them with (core's `scheduleClipFades`). MIDI tracks are rendered by an adapter with `prepareMidiRender()` (the Tone.js adapter):

```typescript
interface ExportOptions {
  sampleRate?: number; // Default: audioContext.sampleRate
  startTime?: number; // Default: 0
  duration?: number; // Exact. Default: editor.duration minus startTime, on until the last MIDI note has faded out, and with effects on until their tail is quiet (at most 60 s)
  channels?: 1 | 2; // Default: 2 (stereo); any other value but null rejects
}
```

```javascript
// Basic export
const buffer = await editor.exportAudio();

// Export selection only
const { start, end } = editor.selection;
const buffer = await editor.exportAudio({
  startTime: start,
  duration: end - start,
});
```

The result is an `AudioBuffer`. `@dawcore/*` ships no WAV encoder: the page encodes the buffer itself (`examples/dawcore-wam/index.html` has a small one; `encodeWav()` in `@waveform-playlist/browser` is the React package's).

---

## Spectrogram & Piano-Roll

Spectrogram is a **render mode on `<daw-track>`**, not a standalone element: an audio track can display as waveform, spectrogram or split (spectrogram + waveform). A MIDI track (`kind="midi"`) is always drawn as a piano roll, and an audio track never is (#756).

### Render Modes

```html
<!-- Waveform (default) -->
<daw-track src="/audio/vocals.mp3" name="Vocals"></daw-track>

<!-- Spectrogram -->
<daw-track src="/audio/vocals.mp3" name="Vocals" render-mode="spectrogram"></daw-track>

<!-- Split: spectrogram on top, waveform on bottom -->
<daw-track src="/audio/vocals.mp3" name="Vocals" render-mode="split"></daw-track>

<!-- Piano roll: a MIDI track (kind="midi", set for tracks created by loadMidi) -->
<daw-track name="Piano" kind="midi"></daw-track>
```

`waveform` and `spectrogram` are shipped, and so is the piano roll of MIDI tracks. `split` is tracked in #491 — today it warns and draws the waveform (`both` reads back as set and draws the spectrogram, with one warning when an audio track enters with it or is set to it).

Switchable at runtime:

```js
track.renderMode = 'spectrogram';
// or
track.setAttribute('render-mode', 'spectrogram');
```

### Spectrogram Configuration

Complex object — JS property, not attributes. Global defaults on the editor, per-track overrides on individual tracks.

```typescript
interface SpectrogramConfig {
  readonly fftSize?: 256 | 512 | 1024 | 2048 | 4096 | 8192; // Default: 2048
  readonly hopSize?: number; // Default: fftSize / 4
  readonly windowFunction?:
    | 'hann'
    | 'hamming'
    | 'blackman'
    | 'rectangular'
    | 'bartlett'
    | 'blackman-harris';
  readonly frequencyScale?: 'linear' | 'logarithmic' | 'mel' | 'bark' | 'erb'; // Default: 'mel'
  readonly alpha?: number; // Window function parameter (0-1), used by some window functions
  readonly minFrequency?: number; // Default: 0
  readonly maxFrequency?: number; // Default: sampleRate / 2
  readonly gainDb?: number; // Default: 20
  readonly rangeDb?: number; // Default: 80
  readonly zeroPaddingFactor?: number; // FFT length = fftSize * zeroPaddingFactor. Default: 2
  readonly labels?: boolean; // Show frequency axis labels. Default: false
  readonly labelsColor?: string;
  readonly labelsBackground?: string;
}
```

The colour map is not a `SpectrogramConfig` field. `editor.spectrogramColorMap` sets it for every spectrogram track: `'viridis' | 'magma' | 'inferno' | 'grayscale' | 'igray' | 'roseus'`, or an array of `[r, g, b, a?]` entries. A colour map per track is not implemented.

```javascript
// Global defaults (all spectrogram/split tracks inherit)
editor.spectrogramConfig = {
  fftSize: 2048,
  frequencyScale: 'mel',
};
editor.spectrogramColorMap = 'viridis';

// Per-track override (merged with global)
track.spectrogramConfig = { fftSize: 4096, frequencyScale: 'logarithmic' };

// Reset to global defaults
track.spectrogramConfig = null;
```

**Worker pool:** Created lazily when the first track uses `'spectrogram'` or `'split'` mode. Disposed when no tracks use those modes. Internal — no consumer-facing pool API.

**Event:**

```typescript
'daw-spectrogram-ready'; // Visible viewport FFT complete: detail: {trackId, generation}
'daw-spectrogram-error'; // Visible viewport FFT failed: detail: {trackId, generation, error}
```

Useful for E2E tests and screenshot tooling.

### MIDI Loading

MIDI files are loaded imperatively via `editor.loadMidi()` because a `.mid` file can contain multiple tracks — the track count is unknowable at HTML authoring time.

```typescript
editor.loadMidi(source: string | File, options?: MidiLoadOptions): Promise<MidiLoadResult>

interface MidiLoadOptions {
  /** Timeline position in seconds applied to every created clip (default: 0) */
  startTime?: number;
  /** Cancels the fetch, the parse and the addTrack waits; the tracks added are taken out (no undo step) */
  signal?: AbortSignal;
  /** A URL: ms the fetch may go without receiving data (default 30000; Infinity: no limit); a stall rejects with a TimeoutError */
  stallTimeout?: number;
  /** Left out: one undo step for all the call's tracks, and one before it for tempos the song takes. false: no step, for content the page loads itself (#994) */
  undoable?: boolean;
}

interface MidiLoadResult {
  trackIds: TrackId[];                  // IDs of the tracks added (no <daw-track> element is created, #848)
  musicalTime: MusicalTime;             // Every tempo and time signature of the file, whether the song took them or not
  durationBeats: number;                // Where the last note ends, in quarter notes from the beginning of the file
  name: string;                         // Song name from header (empty if absent)
}
```

```javascript
// Load multi-track MIDI: one track per MIDI track, with no <daw-track> element (#848)
const { trackIds } = await editor.loadMidi('/midi/song.mid');
console.log('Created tracks:', trackIds);

// Position on timeline
await editor.loadMidi('/midi/bridge.mid', { startTime: 30.0 });
```

Created tracks are MIDI tracks (`kind="midi"`), drawn as piano rolls. Each track's clip carries `midiNotes` data for the piano-roll renderer. Track names are derived from the MIDI file (instrument name, channel, or GM program name).

**Tempos:** a song with no tracks takes the tempos and the time signatures of the file, each only if it has set none. `options.musicalTime`: `'replace'` takes both in any song, `'keep'` neither, `'ifUnset'` is the default. The notes follow the song's tempo, since they are in quarter notes. The tempos are an undo step of their own, before the one of the tracks.

**Cleanup-on-failure:** if any of the N track creations fails, `loadMidi` removes all successfully-created tracks, with no undo step, before rejecting — the editor returns to its pre-call state. An abort of `options.signal` (or a swap of `editor.arrangement`) in any phase does the same and rejects with the signal's reason (#848).

**Deferred to future versions:**

- `flatten` option (needs a "hidden audio-only track" primitive in dawcore)
- `name` override (ambiguous semantics with multi-track files)

For programmatic MIDI (no file), give the notes to `addTrack`, and change them with `updateClip`:

```javascript
const trackId = await editor.addTrack({
  name: 'Synth Lead',
  midi: {
    notes: [
      { midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 },
      { midi: 64, name: 'E4', startBeat: 1, durationBeats: 1, velocity: 0.7 },
    ],
  },
}); // a MIDI track (kind: 'midi'), with no element
// Later: replace the notes of its clip
const { clipId } = editor.tracks.find((t) => t.trackId === trackId).clips[0];
editor.updateClip(clipId, { midiNotes: otherNotes });
```

A MIDI clip the page declares as a `<daw-midi-clip>` takes its notes through the element: `clipEl.midiNotes = notes`.

### Piano-Roll Theming

CSS custom properties, consistent with the overall theme system:

```css
daw-editor {
  --daw-piano-roll-note-color: #ffc47a;
  --daw-piano-roll-background: #1a1a2e;
  --daw-piano-roll-selected-background: #202832; /* on the selected track; the notes keep their colour */
}
```

Velocity maps to opacity (0.3 → 1.0); in forced colours every note is `CanvasText`, solid. Pitch range auto-fits to actual note data. No JS configuration needed.

---

## Keyboard Shortcuts

Editor-level shortcuts are opt-in with `<daw-keyboard-shortcuts>`. The annotation keys need no opt-in: they act while focus is in an annotation lane or list.

### `<daw-keyboard-shortcuts>` Element

Render-less element placed inside `<daw-editor>`. Enables built-in shortcut presets via boolean attributes and supports custom shortcuts via JS property.

```html
<daw-editor id="my-editor">
  <daw-keyboard-shortcuts playback splitting></daw-keyboard-shortcuts>
  <daw-track src="/audio/vocals.mp3" name="Vocals"></daw-track>
</daw-editor>
```

**Attributes** (none reflects):

```
playback         Boolean   false    Space=play/pause, Escape=stop, 0=rewind
splitting        Boolean   false    S=split clip at playhead on selected track
undo             Boolean   false    Cmd/Ctrl+Z=undo, Cmd/Ctrl+Shift+Z=redo
```

**Properties (JS only):**

```typescript
shortcuts.customShortcuts: KeyboardShortcut[]          // The page's own shortcuts, matched before the presets and the annotation keys of the editor around the element
shortcuts.shortcuts: KeyboardShortcut[]                // Read-only. All active shortcuts (custom, then built-in)
shortcuts.playbackShortcuts: PlaybackShortcutMap | null   // Remap playback keys (null = defaults)
shortcuts.splittingShortcuts: SplittingShortcutMap | null  // Remap splitting keys (null = defaults)
shortcuts.undoShortcuts: UndoShortcutMap | null            // Remap undo/redo keys (null = defaults)
```

**Shortcut definition shape:**

```typescript
interface KeyboardShortcut {
  key: string; // 'Space', 's', 'Escape', 'ArrowUp', etc.
  action: () => void; // Callback
  description?: string; // Human-readable label
  ctrlKey?: boolean; // true: must be held; omitted or false: must not be (shiftKey omitted: either)
  shiftKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  preventDefault?: boolean; // Default: true
}

// from @waveform-playlist/core (dawcore no longer exports its own copy, #807)
interface KeyBinding {
  key: string;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}
```

**Built-in playback shortcuts:**

| Action          | Default Key | Description     |
| --------------- | ----------- | --------------- |
| `playPause`     | `Space`     | Play/Pause      |
| `stop`          | `Escape`    | Stop            |
| `rewindToStart` | `0`         | Rewind to start |

**Built-in splitting shortcuts:**

| Action            | Default Key | Description            |
| ----------------- | ----------- | ---------------------- |
| `splitAtPlayhead` | `S`         | Split clip at playhead |

**Remapping built-in shortcuts** (the map types are exported from `@waveform-playlist/core`; React's `<KeyboardShortcuts>` takes the same maps):

```typescript
interface PlaybackShortcutMap {
  playPause?: KeyBinding;
  stop?: KeyBinding;
  rewindToStart?: KeyBinding;
}

interface SplittingShortcutMap {
  splitAtPlayhead?: KeyBinding;
}
```

```javascript
const shortcuts = document.querySelector('daw-keyboard-shortcuts');

// Remap playback keys
shortcuts.playbackShortcuts = {
  playPause: { key: 'p' },
  stop: { key: 'q' },
};

// Add custom shortcuts
shortcuts.customShortcuts = [
  { key: 'c', action: () => editor.stop(), description: 'Clear all' },
  { key: 'Delete', action: () => editor.removeTrack(id), description: 'Delete track' },
];

// Reset to defaults
shortcuts.playbackShortcuts = null;
```

**Behaviors:**

- Ignores key repeat (no rapid toggling from held keys)
- Ignores events from `<input>`, `<textarea>`, and `contentEditable` elements
- Case-insensitive key matching
- First match wins
- An action that throws is caught and reported with `daw-error` (`{ operation: 'keyboard-shortcut', key, error }`)

**Priority rule:** `<daw-keyboard-shortcuts>`' custom shortcuts, and its Stop while the editor plays, come before the annotation keys of the `<daw-editor>` it is in (#1170). Otherwise, with focus in an annotation lane or list, a key that is an annotation action there is taken by the widget and does not reach `<daw-keyboard-shortcuts>`; any other key does. So `Escape` in a widget stops its own editor while that one plays, then (stopped) clears the selection, then (nothing selected) is Stop's; `Escape` anywhere else is Stop only.

### Annotation Keyboard Controls

Always on, and only while focus is in one of the track's two widgets (#723): its lane in the editor (`role="listbox"`, `aria-orientation="horizontal"`, each box `role="option"` with `aria-selected` and a name of its shown label and time range) or a `<daw-annotation-list>` of it (`role="grid"`, one `role="row"` per annotation holding one `role="gridcell"` with `aria-selected`). Both are named by the track's `name`, else `Annotations`. Each widget is one Tab stop (roving tabindex: the selected annotation, else the one last selected, else the first); a navigation key moves the selection and focus with it, in that widget only, and the other widget's Tab stop follows without focus. A press on a box or a click on a row focuses it. When the annotation that has focus in a widget is removed, focus moves in that widget to the next annotation that is still there (else the nearest one before it), and is remembered as the Tab stop, which it is while nothing is selected (a selection keeps the Tab stop); the selection does not move to it (a removed selected annotation leaves nothing selected). A renamed annotation whose old id is gone keeps focus under its new id; an id the track still holds after the change keeps focus (two annotations trading ids, a chain of renames, a framework reusing elements by index). With none left, focus is not moved. Enter on an annotation while another plays starts the play again at it (`EditorEngine.play()` while playing restarts). The edge handles are not focusable. In the list the text of an `editable` row is out of the Tab order: F2 on the cell moves focus into it (an edit), Enter commits and Escape cancels, both returning focus to the cell. Each track's widgets act on that track only.

```html
<daw-annotation-track id="lyrics" editable link-endpoints>
  <daw-annotation start="0.0" end="2.5">First line</daw-annotation>
  <daw-annotation start="2.5" end="5.1">Second line</daw-annotation>
</daw-annotation-track>
```

**Properties (JS only):**

```typescript
annotationTrack.activeAnnotationId: string | null              // Currently selected annotation
annotationTrack.annotationShortcuts: AnnotationShortcutMap | null  // Key remapping (null = defaults)
```

**Default key bindings:**

| Action             | Default Key                | Description                                                                            |
| ------------------ | -------------------------- | -------------------------------------------------------------------------------------- |
| `selectPrevious`   | `ArrowUp` / `ArrowLeft`    | Select previous (wraps)                                                                |
| `selectNext`       | `ArrowDown` / `ArrowRight` | Select next (wraps)                                                                    |
| `selectFirst`      | `Home`                     | Select first                                                                           |
| `selectLast`       | `End`                      | Select last                                                                            |
| `clearSelection`   | `Escape`                   | Deselect (while playing, with `<daw-keyboard-shortcuts playback>`: Stop takes the key) |
| `moveStartEarlier` | `[`                        | Start −10ms                                                                            |
| `moveStartLater`   | `]`                        | Start +10ms                                                                            |
| `moveEndEarlier`   | `{` (Shift+[)              | End −10ms                                                                              |
| `moveEndLater`     | `}` (Shift+])              | End +10ms                                                                              |
| `playActive`       | `Enter`                    | Select the focused annotation and play it                                              |

**Remapping:**

```typescript
interface AnnotationShortcutMap {
  selectPrevious?: KeyBinding;
  selectNext?: KeyBinding;
  selectFirst?: KeyBinding;
  selectLast?: KeyBinding;
  clearSelection?: KeyBinding;
  moveStartEarlier?: KeyBinding;
  moveStartLater?: KeyBinding;
  moveEndEarlier?: KeyBinding;
  moveEndLater?: KeyBinding;
  playActive?: KeyBinding;
}
```

```javascript
// Remap to vim-style keys (partial — only override what you want)
annotationTrack.annotationShortcuts = {
  selectPrevious: { key: 'k' },
  selectNext: { key: 'j' },
};
```

**Exposed methods** (for programmatic use outside keyboard shortcuts):

```typescript
annotationTrack.selectNext(): void
annotationTrack.selectPrevious(): void
annotationTrack.selectFirst(): void
annotationTrack.selectLast(): void
annotationTrack.clearSelection(): void
annotationTrack.playActive(): void
annotationTrack.moveStartBoundary(deltaMs: number): void
annotationTrack.moveEndBoundary(deltaMs: number): void
```

**Behaviors:**

- Auto-scrolls to center the active annotation on keyboard selection change
- Respects `link-endpoints` — a moved edge moves the touching edge of its neighbour, and stops where that neighbour reaches its minimum duration; without it (and for a neighbour that does not touch), a neighbour's edge is a hard stop. Annotations further along never move (#748)
- Boundary constraints: minimum 0.1s duration for seconds-based annotations, no end bound but the limit of an annotation's times (the timeline has none, #851; a seconds-based end stops at the last time below 2^22 s, #1141), so annotations may extend past the audio. In temporal mode (not beats mode) the timeline width also extends to cover the furthest annotation end, keeping such annotations reachable/scrollable. Tick-based annotations use a tick-space minimum duration instead: `max(1, round(ppqn / 32))` ticks (a 128th note, floored at 1 tick so it's never zero even at very low PPQN) — boundary math runs entirely in tick space (`ANNOTATION_LINK_THRESHOLD_TICKS` link threshold) so edits stay tempo-independent.
- With `snapTo` set to a snap value other than `'off'`, in either scale mode, dragging an annotation's boundary snaps the target position before applying boundary/link math — same snap behavior as clip drag: a seconds-based annotation's edge in seconds, a tick-based annotation's edge in ticks (a time value snaps the edge's time and converts it back; the boundary merge then rounds to a whole tick). Non-drag boundary edits (`moveStartBoundary`/`moveEndBoundary`) never snap; they move a tick-based edge by at least one tick (#1099).
- Navigation keys always work in a widget; boundary keys require the `editable` attribute and a selection
- `selectNext`/`selectPrevious` with no active selection jump to the first/last annotation respectively rather than a no-op (see [Navigation with no active selection](#daw-annotation-track-api))
- Several tracks: a key acts on the track whose lane or list has focus
- In `scale-mode="beats"` with variable tempo, annotation-box positions can drift from tick-positioned clips/grid (see [Beats-mode variable-tempo limitation](#daw-annotation-track-api))

---

## Element Lifecycle: Declaration and Live State (#848)

`<daw-track>` and the clip elements behave like native form elements. **The markup is the page's declaration; live state is read from properties.** The editor never writes an attribute and never moves an element. The one exception is an explicit request to remove: `editor.removeTrack()` / `removeClip()` remove the element, as `select.remove(i)` does. Everything a consumer can observe follows from that rule and from the native element each case is modelled on.

### Native precedents

| Native                                             | What it shows                                                                                   | Here                                                                                                       |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `<input value>` / `input.value`                    | The attribute is the default; the property is live, and setting it never writes the attribute   | `<daw-track volume>` / `trackEl.volume`, `<daw-audio-clip start>` / `clipEl.start`                         |
| `<option selected>` / `option.index`               | A property that reports position in the parent's list                                           | `trackEl.index`: the position in the arrangement, -1 when not there                                        |
| `<video>` with `<source>` children and `srcObject` | The children declare the content; `srcObject` replaces it while set, and the children are inert | `editor.arrangement = other` plays `other` alone; `null` goes back to the arrangement the children declare |
| `<track>` in `<video>`                             | Removing the element removes its text track; moving it moves it                                 | Removing a clip element removes its clip; moving it into another `<daw-track>` moves the clip              |
| Custom states (`ElementInternals.states`)          | Runtime state for CSS, never written to the DOM                                                 | `:state(detached)`                                                                                         |
| `<details open>` (counter-example)                 | Writes its own attribute back on user action                                                    | Not followed: a state change shows in a property or a custom state, never in the page's attribute          |

### The three states of an element

An element is linked to the arrangement by id (`trackEl.trackId`, `clipEl.clipId`).

| State        | When                                                                                                                                                                                                                                                                                                                                                                                                       | Properties read                                                                                                                                                                        | A property set / attribute change                                                                                                                                                                                                                       |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **pending**  | Outside an editor, or registered and not entered yet (waiting for `editor.adapter`)                                                                                                                                                                                                                                                                                                                        | The declaration                                                                                                                                                                        | Changes the declaration: it is the value the track enters with                                                                                                                                                                                          |
| **live**     | The arrangement played holds the id                                                                                                                                                                                                                                                                                                                                                                        | The arrangement (`name`, `volume`, `pan`, `muted`, `soloed`, `kind`; `start`, `duration`, `offset`, `gain`, `fadeIn`, `fadeOut`, `fadeInType`, `fadeOutType`, `name`, the MIDI fields) | A request to the arrangement, synchronous, one undo step (mix changes in one synchronous run are one step); the attribute keeps what the page wrote                                                                                                     |
| **detached** | The editor took it and the arrangement no longer holds its id (a removal made through the arrangement, or a Redo of one; a refusal; for a clip element, an Undo back to a state where its clip would overlap another clip of the track, which a Redo undoes: #994, D5), or a handed-in arrangement is set. An Undo never takes out a page element's arrival: what the page adds is not an undo step (#994) | The declaration                                                                                                                                                                        | Changes nothing in the arrangement and logs a warning; an attribute change still updates the declaration. The element carries `:state(detached)`; an Undo of the removal makes it live again (for a handed-in arrangement: `editor.arrangement = null`) |

`src`, `render-mode`, `spectrogramConfig` and `color` are declaration-only: the arrangement has no field for them, or, for a clip's `color`, the element's value is not carried into the clip (`editor.updateTrack()` changes what is drawn; read it from `editor.tracks`). Fades are live: their attributes and properties reach the clip's `fadeIn` / `fadeOut` `Fade` objects, one curve type per fade (#489); a request changes only the fades it names. A type set from code where that fade has no length is refused with a warning (always printed) and kept nowhere; a type attribute waits, and applies when the fade gets a length above 0. A waiting clip's `fadeInType` / `fadeOutType` (and its `editor.tracks` entry) read the declared type; after entry they read the arrangement. `kind` is live and cannot change after entry: a later change warns, and the attribute keeps what the page wrote. A clip element is linked to its clip by id wherever it sits, so after an Undo of a move it can sit in another track's element and still be live.

No element writes an attribute of its own (#976): a reflected property's default is not written onto the markup (Lit's `useDefault`), so removing the attribute goes back to it; a refused value (`kind="MIDI"`, `start="abc"`, `start-tick="abc"`) keeps the page's text (`<daw-annotation>` reflects nothing since #983: its attributes are the declaration, a set from code writes none, and a property set before the upgrade wins over the attribute); `<daw-annotation-track>` and `<daw-annotation>` hide their text with a shadow root that has no slot, not with a `style`. `<daw-editor time-format>` is the starting format only: `editor.timeFormat` (a pick in `<daw-time-format>` too) never writes it.

Number attributes (#980): the attribute keeps the page's text whatever it holds. A number that only changes how something is drawn (`wave-height`, `bar-width`, `bar-gap`, `clip-header-height`, `samples-per-pixel`, `ticks-per-pixel`, `<daw-annotation-track height>`) follows `<canvas height>`: an invalid value draws the default, the property reports it, and the text is read leniently (`"64px"` is 64). `<daw-player playback-rate>` falls back to 1 the same way and hands any finite number to the audio element, which decides which rates play (#1185). A number that places, mixes or shapes something (`<daw-annotation>` `start` / `end` / ticks, clip element `start` / `duration` / `offset` / `gain` / fades / MIDI, `<daw-track>` `volume` / `pan`, `<daw-editor>` `bpm` / `ppqn`) is refused with a warning and keeps its value, and takes only text that is all a number (`<input type=range>`), so a typo moves nothing; `undefined` set from code is refused too; a live element then sends nothing to the arrangement. `editor.addTrack` / `updateTrack` / `addClip` / `updateClip` check the same numbers and leave an invalid field out. Removing an attribute goes back to its default. The table: `packages/dawcore/COMPONENTS.md`, "Number Attributes".

### What the page does, and what follows

| The page…                                                                                                                                                  | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Undo / Redo                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| appends a `<daw-track>`                                                                                                                                    | It enters the arrangement at the next flush, in DOM position, its clip children read then                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | None, at page load or later (#994): no Undo takes it out, and the Redo steps are kept                                                                                                                                                                                                                                              |
| defines `<daw-editor>` in a later task than its children connected (#981)                                                                                  | The editor registers the `<daw-track>` and `<daw-annotation-track>` elements already inside it when it connects, as if each had just been appended                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | None, as for an appended `<daw-track>`                                                                                                                                                                                                                                                                                             |
| defines a clip element after its track entered (#981)                                                                                                      | The track's entry skipped the plain element; the clip enters when it is defined                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | None, as for an appended clip element (#994)                                                                                                                                                                                                                                                                                       |
| appends a clip element to a live track                                                                                                                     | A loading clip (a loaded one for MIDI) enters the track; one that would overlap a clip of the track is refused (`daw-clip-error`, #859)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | None (#994): the clip is written into every undo and redo state that holds the track, except one where it would overlap a clip of the track (an Undo of the edit that made room takes it out, a Redo brings it back)                                                                                                               |
| appends a clip element to a pending track                                                                                                                  | Read when the track enters                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | None: part of the track's entry                                                                                                                                                                                                                                                                                                    |
| appends a clip element to a detached track                                                                                                                 | Never enters, also when an Undo or a Redo brings the track back; warns; `:state(detached)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | None                                                                                                                                                                                                                                                                                                                               |
| moves a `<daw-track>` (`insertBefore`, `moveBefore()`)                                                                                                     | A reorder request: placed after the track of the `<daw-track>` before it, in the editor's own arrangement, also while a handed-in one is set                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | One step per observer batch; an Undo moves no element                                                                                                                                                                                                                                                                              |
| moves a clip element into another live track                                                                                                               | Its clip moves there as it is (times, audio)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | One step; an Undo moves no element: the element stays, linked by id                                                                                                                                                                                                                                                                |
| moves a clip element into a track of the other kind, or where it would overlap a clip of that track (#859)                                                 | Refused: nothing changes, `daw-clip-error`, a warning; the element stays where the page put it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | None                                                                                                                                                                                                                                                                                                                               |
| moves a clip element into a pending track                                                                                                                  | The clip moves when the track enters, as it is (times, audio); one of the other kind, or one that would overlap a clip of the track (#859), stays where it is, with `daw-clip-error`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | The track arrives with no step; the move (out of the other track, into this one) is one step, so no Undo shows the clip in both tracks                                                                                                                                                                                             |
| moves a clip element into a detached track                                                                                                                 | Refused: the clip stays in its track, `daw-clip-error`, a warning; the element shows `:state(detached)` and, once an Undo or a Redo brings the track back, is live, linked to its clip by id                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | None                                                                                                                                                                                                                                                                                                                               |
| removes a clip element                                                                                                                                     | Its clip leaves the track that holds it, for good                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | None (#994): taken out of the undo and redo states too, so no Undo or Redo brings it back. `editor.removeClip()` removes the element as one step                                                                                                                                                                                   |
| removes a `<daw-track>`                                                                                                                                    | The track leaves, for good, with every clip its children declared (also a clip another track holds, whose element sat inside it)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | None (#994): taken out of the undo and redo states too. `editor.removeTrack()` and `<daw-remove-track-button>` remove the element as one step                                                                                                                                                                                      |
| removes an element whose clip or track the arrangement does not hold (a removal made through the arrangement, a refusal)                                   | Gone for good: taken out of the undo and redo states too, so no Redo brings it back (and no Redo is lost)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | None                                                                                                                                                                                                                                                                                                                               |
| removes an element while a handed-in arrangement is set                                                                                                    | Gone for good from the editor's own arrangement (#966; a handed-in arrangement shares no id with it: one that does is refused when it is set). The editor's `removeTrack()` / `removeClip()` meanwhile act on the handed-in arrangement alone and refuse, with a warning, an id `editor.tracks` does not list (`removeTrack()` still removes for good a track with no element, from a drop, `loadFiles()`, `loadMidi()` or `addTrack(…, { undoable: true })`, that this arrangement's Undo took out, and refuses one of another arrangement)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | None there (#994)                                                                                                                                                                                                                                                                                                                  |
| moves the elements with `moveBefore()`                                                                                                                     | As the moves above; `connectedMoveCallback` keeps the elements' state and announces their new place                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | As above                                                                                                                                                                                                                                                                                                                           |
| puts a `<daw-editor>` inside another `<daw-editor>` (a descendant, or in a shadow root inside it; on a connect or a move, `moveBefore()` included) (#1226) | The nested editor is ignored, with a warning: it draws its empty shell (no rows, no lanes; it keeps its arrangement, as an editor out of the page), builds no engine (`ready()` rejects) and registers no child; the controls linked to its tracks are unlinked (`:state(unlinked)`, drawn unavailable), a `<daw-keyboard-shortcuts>` inside it runs only its `customShortcuts`, `eager-resume` listens for no gesture, `loadFiles()` fails at once, a click on its shell does nothing, a file dragged onto it with `file-drop` set is refused (it cancels the drag with `dropEffect` `none`, so the browser does not take the file; nothing loads, no event), and `removeTrack()` / `removeClip()` act at once, with no `daw-track-removed`. The other editor does not take its `<daw-track>` and `<daw-annotation-track>` children, and a child the page moves from the other editor into it leaves the other editor. Moved out again, it works: it registers its children and draws its rows, and builds an engine when an adapter is set (one that had built an engine let go of its adapter when it left its place) | None: a child moved from the other editor into the nested one leaves the other editor for good, with no undo step                                                                                                                                                                                                                  |
| calls `editor.addTrack()` / `editor.addClip()`                                                                                                             | The track or clip enters the arrangement played; no element is created                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | None, as for an appended element (#994); with `{ undoable: true }` (a user's "Add track" button) one step (for `addClip()`, on a track that has entered)                                                                                                                                                                           |
| calls `loadFiles()` / `loadMidi()`, or the user drops files on the editor                                                                                  | The call's tracks (no element) are queued together and enter together; the files load side by side                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | One step for all the call's tracks, or none with `{ undoable: false }` (content the page loads itself); a file that cannot be loaded, and an aborted call's tracks, are removed for good with no step; a file whose track an Undo or a removal takes out while it loads is listed in `failed` and stays in the undo history (#997) |

The editor reads its children again when it is put back in the page (a `<daw-track>` or clip element removed meanwhile goes as the observer would have done) and shows the link states then. A `<daw-track>` moved while the editor is out of the page is a reorder request like one moved in it, taken at once, one undo step (#992).

### The annotation elements (#983)

`<daw-annotation-track>` owns its annotations in a store; a `<daw-annotation>` child declares one. The elements are linked to an annotation by its id, and no attribute or text is ever written by the library.

| State        | When                                                                                                                                  | Properties read (`annotationId`, `start`, `end`, `startTick`, `endTick`, `toAnnotationData()`) | A property set / attribute change / text change                                                                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **pending**  | Not a direct child of a defined `<daw-annotation-track>`, or waiting to enter                                                         | The declaration                                                                                | Changes the declaration: what it enters with                                                                                                                                                            |
| **live**     | It entered its track's store                                                                                                          | The store                                                                                      | A request to the store: synchronous for the number attributes and properties, at the next flush for text and `id`; the attribute and text keep what the page wrote, and a refused value changes nothing |
| **detached** | A direct child of a track that refused it (another element holds its id, or it would break a rule of the list; at entry or on a move) | The declaration                                                                                | Changes the declaration only; one warning; `:state(detached)`                                                                                                                                           |

A detached element does not enter by itself when the id becomes free: remove it and add it again. An element's reads flush the track first, so the page sees its own changes in the same task; a refusal (of an entry, an id or a number set) is final at the end of the task, not before.

| The page…                                                                                                                                                                                                                        | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| parses or appends a `<daw-annotation>` inside a track                                                                                                                                                                            | It enters the store from its declaration, in time order; refused (detached, one warning) when another element of the track holds its id, or when it would break a rule of the list (another kind, an overlap, an end before its start)                                                                                                                                                                                                                                                                                                 |
| sets `start` / `end` / `startTick` / `endTick` on a live element, as an attribute or a property                                                                                                                                  | A request, judged with the task's other sets: a read lands those that fit, the rest wait until the end of the task; a property set writes no attribute. When the sets together break a rule, each element's are judged in document order (again after a pass that let one land), and those that still break it at the end of the task change nothing, with a warning. In an editor the seconds of a tick-based annotation are derived from its ticks, so a set of them is refused with a warning (judged with the element's tick sets) |
| changes a live element's text or `id`                                                                                                                                                                                            | A request: the text becomes the annotation's `lines`; an `id` change re-keys the annotation, and several re-keys of one task are judged together                                                                                                                                                                                                                                                                                                                                                                                       |
| removes a live element                                                                                                                                                                                                           | Its annotation leaves the store (a pending or detached element changes no store)                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| moves a live element within its track                                                                                                                                                                                            | Nothing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| moves a live element into another `<daw-annotation-track>`                                                                                                                                                                       | The annotation moves with the values its track holds; its waiting sets go along as sets, judged there (refused alone, or, when its times do not fit there and the sets make them fit at the end of the task, it enters with them); refused when the id is held there or the annotation, with its sets, would break a rule of that list: the annotation is dropped from the old track and the element is detached in the new one (a refused clip element move leaves the clip live)                                                     |
| removes an element and puts it back in a later task                                                                                                                                                                              | It enters from its declaration (a move inside one task keeps the edits)                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| removes or reparents the `<daw-annotation-track>`                                                                                                                                                                                | The track keeps its store and still sees its children change; its lane leaves and returns with it, at its place in the page's order (moved with `moveBefore()` it keeps its lane, and the focus in it)                                                                                                                                                                                                                                                                                                                                 |
| serialises the markup (`cloneNode`, `outerHTML`, `innerHTML`)                                                                                                                                                                    | The declaration, not the edits: save from `track.annotations`                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| drags an annotation edge, presses a boundary key, edits text in `<daw-annotation-list>`                                                                                                                                          | The store changes, one write each; no element is written                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| changes the `id` of the annotation being dragged, removes it or moves it out (another annotation: the drag goes on), or changes the tempo (`bpm` unless both tempo callbacks are set, `ppqn`, the callbacks) during an edge drag | The drag is cancelled, every touched edge put back (a rename applies first and the edges go back right after it; the end state is the same)                                                                                                                                                                                                                                                                                                                                                                                            |

A page that rendered the attributes from its own copy of the store has two owners: render the attributes once and read the live values from the track. `daw-annotation-update` fires for any change of an annotation's live values, once per synchronous run of the page's changes (a microtask dispatches it, so sets across an `await` give two events) and not on entry.

### The track control elements (#485)

`<daw-mute-button>`, `<daw-solo-button>`, `<daw-volume-slider>` and `<daw-pan-slider>` are linked to a track by id (`for`, or `trackId` + `editor`), not by their place, and keep no state of the track. Run in Chromium on 2026-11-29 (with these four; the four elements of #484, `<daw-track-name>`, `<daw-remove-track-button>`, `<daw-move-track-button>` and `<daw-track-grip>`, share the same linking code, `TrackLinkedElement`, and were not run through every row):

| Situation                                                                                                               | Behaviour                                                                                                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The element is connected before its `<daw-track>` exists, or upgraded before `<daw-editor>` / `<daw-track>` are defined | Unlinked (`:state(unlinked)`), no warning; links when the track appears or the elements are defined (with `<daw-track>` defined and `<daw-editor>` not yet: draws the track's declaration, unavailable, until then) |
| `for` names a defined element that is not a `<daw-track>`                                                               | Unlinked, one warning                                                                                                                                                                                               |
| `for` names a `<daw-track>` in no `<daw-editor>`                                                                        | Draws its declaration, unavailable; links when the track is put into an editor                                                                                                                                      |
| The `<daw-track>` is replaced by a new one with the same id, or moved to another editor                                 | Follows it                                                                                                                                                                                                          |
| The `id` of the linked `<daw-track>` changes                                                                            | Unlinked, or linked to the element that now has the id                                                                                                                                                              |
| The track waits for the adapter                                                                                         | Draws the declaration; a change goes to it (what the track enters with)                                                                                                                                             |
| The track is removed, taken away by an Undo, or missing from a swapped-in arrangement                                   | Unavailable, unlinked; available again with the restored mix when it is back. A `for` control follows the track it remembered when Undo brings it back with no element                                              |
| The `<daw-track>` moves within its editor, or the element moves (`moveBefore()`)                                        | Still linked; a slider keeps its gesture                                                                                                                                                                            |
| The editor is disconnected                                                                                              | Draws the kept arrangement's mix; a change through one element is drawn by another (a `for` control through the track it remembered)                                                                                |
| A take records onto the track                                                                                           | Mute unavailable and drawn pressed                                                                                                                                                                                  |
| A focused control becomes unavailable                                                                                   | It keeps focus (`aria-disabled`); a control in the editor's strip goes with the strip when its track is removed, and focus moves on (#1115)                                                                         |

### `slot="controls"` content and nested controls (#484)

A `<daw-track>`'s `slot="controls"` content is its row in the controls column while the track is live; the elements of #485 and #484 also link to the `<daw-track>` they are nested in. Run in Chromium by `e2e/dawcore-controls-slot.spec.ts` and `e2e/dawcore-controls-slot-moves.spec.ts` (the container query also in Firefox and WebKit, in a one-off run with a temporary config, 2026-11-30; the suite runs Chromium only); the warnings and the linking order by the unit tests `daw-track-nesting.test.ts` and `daw-editor-controls-rows.test.ts`.

| Situation                                                                                                   | Behaviour                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| The page adds a `slot="controls"` child to a live `<daw-track>` that is a direct child of the editor        | The row switches from the strip to the content; two or more such children are drawn in DOM order                                 |
| The page removes the last one, or its `slot` attribute                                                      | The row goes back to the strip                                                                                                   |
| The track waits to enter (no adapter yet)                                                                   | No row; the `<daw-track>` is in the editor's hidden slot and its content is not drawn until the track enters, then it is the row |
| A `<daw-track>` whose content is drawn on the page, moved with `moveBefore()` into an editor where it waits | Not drawn and not hit at its old place (e2e: dawcore-controls-slot-moves.spec.ts)                                                |
| The `<daw-track>` is detached (a removal made through the arrangement)                                      | No row; the `<daw-track>` is in the editor's hidden slot, its content not drawn                                                  |
| An arrangement handed in is played (it holds no page track's id: one that does is refused)                  | No row: every page track is detached, the `<daw-track>` is in the editor's hidden slot, its content not drawn                    |
| The `<daw-track>` with content is not a direct child of the editor (inside a page element in it)            | The strip; the wrapper, and so the content, is drawn below the rows; the editor warns once                                       |
| The `<daw-track>` is in no editor                                                                           | The content is drawn where the element sits; the controls in it draw the declaration, unavailable                                |
| The `<daw-track>` moves to another editor (`append`, `moveBefore()`), or the editor is reparented           | The row moves with it (comes back with the editor); nested controls act on it there                                              |
| The page removes the `<daw-track>`, then Undo                                                               | The track comes back with no element: a strip row                                                                                |
| `editor.removeTrack(id)` or a remove button in the content                                                  | The element and the row go                                                                                                       |
| The content is removed during a drag of its own grip                                                        | The drag is cancelled: rows go back, nothing reorders                                                                            |
| Content other than `slot="controls"` inside the `<daw-track>`                                               | Not drawn; a control there is linked by nesting and acts on the track                                                            |
| A `slot` attribute on a direct child of the editor                                                          | Ignored: the child is drawn below the rows (e2e: dawcore-controls-slot.spec.ts)                                                  |
| A comment among the editor's children                                                                       | Skipped by the assignment; nothing thrown                                                                                        |
| A focused element in a custom row when the row goes                                                         | Focus moves to the next track's (#1115; e2e: focus-after-removal.spec.ts)                                                        |
| A nested control with `for`, or `trackId` + `editor`                                                        | Those win; nesting is not tried                                                                                                  |
| A nested control with `trackId` `''` or `undefined`                                                         | Linked by nesting                                                                                                                |
| A nested control with `trackId` and no `editor`                                                             | Unlinked; one warning                                                                                                            |
| A nested control with `editor` and no `trackId`                                                             | Linked when `editor` is the track's editor; else unlinked, one warning naming both editors                                       |
| `trackId` set and then `editor`, in one task                                                                | Linked by `trackId` + `editor`; no warning                                                                                       |
| A nested control inside an app element's shadow root in the content                                         | Linked (the search crosses shadow roots; it stops at a `<daw-editor>`)                                                           |
| A `<daw-track-controls>` in the content, with no `trackId` and no `editor`                                  | Its eight elements link by nesting; the page gives it `height: 100%` and sets `reorderable`                                      |
| A nested control while an arrangement handed in is played                                                   | Unlinked, as a `for` control: the arrangement played holds no page track's id                                                    |
| A control moved out of its `<daw-track>`                                                                    | Unlinked (no `for`)                                                                                                              |

## Programmatic Track Mutation

Two consumer-facing ways to mutate tracks at runtime exist by design: **declarative DOM mutation** (append/remove/update `<daw-track>` and clip elements) and **imperative editor methods** (`editor.addTrack`, `editor.removeTrack`, `editor.loadFiles`). The engine API (`editor.engine.setTracks`, `editor.engine.addTrack`, …) is **internal plumbing**, not a consumer surface — the editor reads its arrangement, so a change made through `editor.arrangement` (or the engine) is drawn; see "Drive tracks through `editor.arrangement`, not `editor.engine`" below (#848).

### Engine Lifecycle

`<daw-editor>` owns an arrangement from the moment it is created and builds its `EditorEngine` on it as soon as it is connected with an `editor.adapter` (#848). Before that, `editor.engine` is `null` and `<daw-track>` elements wait to enter. `await editor.ready()` resolves with the engine (it rejects without an adapter).

```javascript
console.log(editor.engine); // null: no adapter yet
editor.adapter = new NativePlayoutAdapter(new AudioContext());
console.log(editor.engine); // EditorEngine
```

### Declarative DOM Mutation

Appending a `<daw-track>` element to a connected `<daw-editor>` is fully supported. The track element fires a `daw-track-connected` event on `connectedCallback` (deferred via `setTimeout(0)`); the editor reads the descriptor and enters the track into its arrangement at its DOM position, where its audio loads. The editor also registers the upgraded `<daw-track>` and `<daw-annotation-track>` elements already inside it when it connects (#981): an editor defined in a later task than its children missed their events, sent while it was a plain element. Both paths are idempotent, and a child whose own definition has not loaded yet announces itself when it upgrades.

```javascript
const t = document.createElement('daw-track');
t.setAttribute('src', '/audio/kick.opus');
t.setAttribute('name', 'Kick');
editor.appendChild(t); // → daw-track-ready event fires when loaded
```

Removal works via `element.remove()` — the editor's MutationObserver detects detached `<daw-track>` nodes and cleans up engine state, peaks, and clip buffers. The engine call is incremental (`adapter.removeTrack`) when the adapter supports it; otherwise it falls back to `setTracks()` and stops playback.

**Changing an attribute or property** (`name`, `volume`, `pan`, `pan-law`, `muted`, `soloed`, `timebase`) of a live `<daw-track>` is a request to the arrangement, made by the element's setter: synchronous, one undo step, and mix changes in one synchronous run are one step (#843, #848). `daw-track-update` follows as a notification (`changed` lists the property names of that update); the editor acts on it only for what the arrangement has no field for: `render-mode`, `spectrogramConfig` and `src`. Changing `src` of the `<daw-track src>` shorthand replaces its clip with a new loading clip, one undo step.

#### Late clip element mutation

A clip element dispatches `daw-clip-connected` (deferred via `setTimeout(0)` after a connect or a `moveBefore()` move) and `daw-clip-update` (when one of its properties changes after the initial render). The editor's MutationObserver detects clip removals on the `<daw-track>` subtree.

- Appending a clip element to a `<daw-track>` that has entered adds a loading clip to that track (a loaded one for MIDI), with no undo step (#994).
- Changing `start`, `offset`, `duration`, `gain`, `fade-in`, `fade-out`, `fade-in-type`, `fade-out-type`, `name` or a MIDI field of a live clip element, as an attribute or a property, is a request to the arrangement made by the element's setter: one undo step. `daw-clip-update` follows as a notification; the editor does not act on it. `color` is declaration-only.
- Removing a clip element from the DOM removes its clip for good (no undo step, #994) and cleans up per-clip caches.

Changing `src` on a `<daw-audio-clip>` that has entered is **not** supported: remove and re-add the clip instead.

A track's upgraded clip children are read when the track enters the arrangement (#848); their own deferred `daw-clip-connected` events after that are skipped. The same event from `connectedMoveCallback` is how a `moveBefore()` into another track is seen.

### Imperative Editor API

For consumers who can't or won't go through declarative DOM (Vue/Svelte/Angular templates, MIDI sources without a `src` URL, dynamic clip generation):

```typescript
editor.addTrack(config: TrackConfig, options?: EditorCallOptions): Promise<TrackId>
editor.removeTrack(trackId: TrackId): void
editor.updateTrack(trackId: TrackId, partial: Partial<TrackConfig>, options?: UpdateTrackOptions): void  // { gesture?: string }
editor.addClip(trackId: TrackId, config: ClipConfig, options?: EditorCallOptions): Promise<ClipId> // returns clipId
editor.removeClip(clipId: ClipId): void
editor.updateClip(clipId: ClipId, partial: Partial<ClipConfig>): void

interface TrackConfig {
  name?: string;
  volume?: number;     // 0..1, default 1
  pan?: number;        // -1..1, default 0
  panLaw?: PanLaw;     // 'mono' | 'stereo'; default: the first decoded audio decides (#684)
  timebase?: Timebase | null; // 'seconds' | 'ticks'; default: ticks for MIDI, for audio by scale-mode
  muted?: boolean;
  soloed?: boolean;
  kind?: TrackKind;    // 'audio' (default) | 'midi' (default when midi is given). Creation-only (#756)
  renderMode?: TrackRenderMode;  // how an audio track is drawn; ignored for a MIDI track
  spectrogramConfig?: SpectrogramConfig | null;
  clips?: ClipConfig[];  // omit for empty track
  midi?: { notes: readonly MidiNoteData[]; channel?: number; program?: number };  // a MIDI track with one clip of these notes. Creation-only
}

type ClipConfig = AudioClipConfig | MidiClipConfig; // the track's kind decides which; a field of the other kind is refused

interface BaseClipConfig {
  start?: number;          // seconds, default 0
  duration?: number;       // seconds, defaults to the rest of the source after offset
  offset?: number;         // seconds, default 0
  name?: string;
}

interface AudioClipConfig extends BaseClipConfig {
  src: string;             // URL — fetched + decoded
  peaksSrc?: string;       // URL for .dat/.json peaks
  gain?: number;           // 0..1+, default 1
  fadeIn?: number;
  fadeOut?: number;
  fadeInType?: FadeType | null;   // needs fadeIn > 0 (or a fade-in the clip has); null takes it off, any type is stored
  fadeOutType?: FadeType | null;  // needs fadeOut > 0 (or a fade-out the clip has)
}

interface MidiClipConfig extends BaseClipConfig {
  midiNotes?: readonly MidiNoteData[];
  midiChannel?: number;    // 0-indexed, 9 = percussion
  midiProgram?: number;    // 0-127
}
```

Behavior contract — all methods go through the same path as a declared `<daw-track>` (#848): the track enters the editor's arrangement, which loads its audio, so that:

1. `<daw-track-controls>` and any control element linked to the track show the correct name/volume/pan/mute/solo (read from the arrangement, #848).
2. The waveform renders (peaks generated and cached in `_peaksData` as each clip loads).
3. Drag/trim/split work once a clip has loaded.
4. `daw-track-ready` / `daw-track-error` fire as the audio loads or fails.

`addTrack` adds the track to the arrangement played and creates no element (#848); it resolves with its track id once the track has entered. Change it with the id-keyed editor methods or `editor.arrangement`.

```javascript
// Plain audio
const trackId = await editor.addTrack({
  name: 'Drums',
  clips: [{ src: '/audio/drums.opus', start: 0 }],
});
// resolves once the track has entered, before its audio loads (#848)

// MIDI (no src, parsed notes provided directly)
await editor.addTrack({
  name: 'Synth',
  kind: 'midi',
  clips: [{ midiNotes: parsedNotes, start: 0, duration: 16 }],
});
```

### Drive tracks through `editor.arrangement`, not `editor.engine`

Since #848 the editor draws and lists what its arrangement holds and keeps no copy of it, so an app or an agent changes tracks through `editor.arrangement` (its `addTrack`, `updateTrack`, `moveClip`, mixer setters, `undo`, …) or the editor's methods, which are calls on it. `editor.arrangement.setTracks(...)` (or `editor.engine.setTracks`) replaces every track and clears the undo history; the tracks are drawn with the default render mode and have no element. Handing in a whole arrangement is `editor.arrangement = createArrangement({ tracks })`. Treat `editor.engine` as read-only from consumer code (analyzers, master taps, effect insertions on `editor.adapter.masterOutputNode` are fine; the engine has no `masterOutputNode`).

### Backwards-compat surface

`editor.engine` remains exposed for power users who need to wire effects, taps, or analyzers (the master tap is `editor.adapter.masterOutputNode`, on the adapter, not on the engine). Mutation methods on the engine are out of scope for the documented Web Component API.

---

## File Drop

### Built-in Drop Zone

Enable with the `file-drop` attribute on `<daw-editor>`:

```html
<daw-editor file-drop>
  <daw-track src="/audio/drums.mp3" name="Drums"></daw-track>
</daw-editor>
```

Dropping audio files (`.mp3`, `.wav`, `.ogg`, `.flac`, etc.) creates one new track per file (not while the editor is inside another `<daw-editor>`).

**MIDI files in `loadFiles()` is planned, not yet implemented (#492).** Today, drop a `.mid` via the file zone and it will fail at `AudioContext.decodeAudioData()`. Use `editor.loadMidi(file)` directly for MIDI input. See [MIDI Loading](#midi-loading).

### Programmatic File Loading

For custom drop zones, file pickers, or other UIs:

```typescript
editor.loadFiles(files: File[] | FileList, options?: EditorCallOptions): Promise<LoadFilesResult>

interface LoadFilesResult {
  loaded: TrackId[];                                // Successfully-loaded track IDs (audio only today)
  failed: Array<{ file: File; error: unknown }>;    // Per-file failures
}
```

```javascript
// Custom file picker
const input = document.createElement('input');
input.type = 'file';
input.multiple = true;
input.accept = 'audio/*';
input.onchange = async () => {
  const { loaded, failed } = await editor.loadFiles(input.files);
  console.log('Loaded:', loaded, 'Failed:', failed);
};
input.click();

// MIDI files require a separate call today
const midiInput = document.createElement('input');
midiInput.type = 'file';
midiInput.accept = '.mid,.midi';
midiInput.onchange = async () => {
  const result = await editor.loadMidi(midiInput.files[0]);
  console.log('Loaded MIDI tracks:', result.trackIds);
};
```

**Planned (#492):** unify the two paths so a single `loadFiles()` call accepts mixed audio + MIDI input and routes by extension. Until that lands, callers branch on extension themselves.

### File Type Detection

`loadFiles()` skips a file whose MIME type is set and is not `audio/*` (reported with `daw-files-load-error`); a file with an empty type (`.opus` on some browsers) is passed to the decoder, and a file that does not decode is reported the same way, as is one whose track leaves the arrangement while it loads (an Undo, a removal; #997). The browser's decoder is the most reliable detector of valid audio. For MIDI files, route through `editor.loadMidi()` instead.

```typescript
'daw-files-load-error'; // detail: {file: File, error: unknown}
```

```javascript
editor.addEventListener('daw-files-load-error', (e) => {
  console.warn('Failed to load', e.detail.file.name, ':', e.detail.error);
});
```

---

## Accessibility

> Interactive track controls already expose ARIA labels and, where applicable, states or values. `<daw-time-display>` exposes a timer role, and `<daw-time-format>` has an accessible label. The editor and the player announce what happened ([Live Region Announcements](#live-region-announcements)). Epic #456 tracks the remaining work, including editor and track semantics and keyboard track navigation.

### ARIA Roles & Semantics

**`<daw-editor>`:**

- `role="group"` named `Audio editor`, by default semantics (`ElementInternals`): the page's `role`, `aria-label` or `aria-labelledby` wins (#481). Not a `region`: the timeline in it is one, and a second landmark around it lists every editor twice. No role description

**A track** (its `.controls-row` in the editor's shadow root; `<daw-track>` is a data element and draws nothing):

- `role="group"`, named with the track's shown name ("Vocals", `Untitled` for an empty one), with no role description
- Selection state: `aria-current="true"` on the selected track's group (not `aria-selected`, which WAI-ARIA does not allow on `role="group"`)

**Clips and what only draws:**

- With `interactive-clips` the clips are one list (#1113): `role="listbox"` named `Clips` (`clip-label`), a `group` per track and an `option` per clip, named after the clip and its times, with one Tab stop. The headers and the trim handles are `aria-hidden`: for the pointer only
- Without it a clip's name is text in its header, in the accessibility tree. A clip element is a data element and draws nothing
- The canvases (`<daw-waveform>`, `<daw-piano-roll>`, `<daw-spectrogram>`), the ruler, the grid and the fades are `aria-hidden` (#481); the playhead and the selection are elements with no content

**Transport buttons** (`<daw-play-pause-button>`, `<daw-stop-button>`, etc.):

- Render a native `<button>` in Shadow DOM, named by its slotted text ("Play" / "Pause", "Stop", "Record"; the page can supply its own words)
- `<daw-play-pause-button>` changes its label, not `aria-pressed` (#726). Toggle buttons (`<daw-record-button>`, `<daw-loop-button>`, `<daw-mute-button>`, `<daw-solo-button>`) — `aria-pressed` reflects toggle state
- Unavailable: `aria-disabled="true"` on the inner button, never `disabled` (it keeps focus; a press does nothing; Space and Enter go to the shortcuts), and `:state(unavailable)` on the host (#726)

**`<daw-mute-button>`, `<daw-solo-button>` (#485, #910):**

- Render a native `<button aria-pressed>` in Shadow DOM; the visible word is `M` / `S`
- Named with the track: `Mute, Vocals`, `Solo, Vocals`; `title` is the same string. When the app supplies the word (`{ mute: 'Stumm' }`), the name contains it (`Stumm, Vocals`, WCAG 2.5.3)

**`<daw-remove-track-button>`, `<daw-move-track-button>`, `<daw-track-grip>` (#484):**

- Render a native `<button>` in Shadow DOM; the page's content (an icon, a word) is drawn, else a symbol hidden from assistive technology (`×`, `▲` / `▼`, `⠿`)
- Named and titled with the track: `Remove track Vocals`, `Move track up Vocals`, `Move track down Vocals`, `Drag to reorder track Vocals` (`trackControlStrings`), or `label`; the content does not name it
- The grip acts on a pointerdown only; from the keyboard the move buttons reorder

**`<daw-track-name>` (#484):** text, not a control: no focus, no role of its own.

**`<daw-volume-slider>`, `<daw-pan-slider>`:**

- Render a native `<input type="range">` in Shadow DOM (`min`, `max`, `step` set; the browser exposes the value)
- `aria-label` names the control and the track: `Volume, Vocals`, `Pan, Vocals`
- `aria-valuetext` speaks the value in words: `100%`, `Centre` / `Left 30` / `Right 30` (the visible readout `C` / `L30` / `R30` would be read as letters)
- Every word can be supplied by the app (`editor.trackControlStrings`, or the element's own content and `label`)

**`<daw-time-display>`:**

- `role="timer"` — not live: not announced every frame; screen reader users query on demand (the React editor's `AudioPosition` is the same)
- `aria-label="Playback time"`

**`<daw-vu-meter>`:**

- `role="meter"` (ARIA 1.2)
- `aria-valuenow`, `aria-valuemin`, `aria-valuemax` reflect current level
- `aria-label` set automatically (e.g., "Vocals level", "Master level")

**`<daw-selection-start>`, `<daw-selection-end>`:**

- Render native `<input>` in Shadow DOM
- `aria-label="Selection start time"` / `aria-label="Selection end time"`

**`<daw-tempo>`, `<daw-time-signature>`, `<daw-time-format>`, `<daw-snap-to>`, `<daw-scale-mode>`:**

- Render native `<input>` or `<select>` in Shadow DOM
- `aria-label` set automatically ("Tempo", "Time signature", "Time format", "Snap to", "Scale mode")

**`<daw-ruler>`, `<daw-playhead>`:**

- `aria-hidden="true"` — visual-only elements, screen readers skip them

**`<daw-annotation-track>` / `<daw-annotation>`:**

- Lane: `role="listbox"` with `aria-orientation="horizontal"`, named by the track's `name` (else `Annotations`); boxes: `role="option"` with `aria-selected`, roving tabindex
- A box's `aria-label` is the label it shows (`box-label`) and its time range (core's `annotationBoxName`: `First line 0:00.000–0:02.500`; the range alone for an empty label)
- `<daw-annotation-list>`: `role="grid"`, one `role="row"` per annotation holding one `role="gridcell"` (the Tab stop, `aria-selected`); the text field leaves the Tab order until F2
- The edge handles have no role and no Tab stop: the boundary keys are their keyboard way
- A focused box or cell has an outline ring (forced colours: core's `FORCED_SYSTEM_COLORS.focusRing`)
- `aria-current="true"` on the lane box and on the `<daw-annotation-list>` row of the annotation the playhead is in while playing (the elements that carry the `playing` class); on pause it is on the annotation the cursor is in, removed on stop. The selection and the playing annotation are separate: playback never changes `activeAnnotationId`

### Keyboard Navigation

Arrow keys navigate between tracks when the editor has focus. Standard Tab order applies within track controls and transport.

| Key         | Action                                                           |
| ----------- | ---------------------------------------------------------------- |
| `ArrowUp`   | Focus previous track                                             |
| `ArrowDown` | Focus next track                                                 |
| `Tab`       | Move focus to next focusable element (controls, then next track) |
| `Shift+Tab` | Move focus backwards                                             |
| `Enter`     | Select focused track                                             |

**Note:** `Space` is reserved for play/pause (via `<daw-keyboard-shortcuts playback>`), not track selection. ArrowUp/Down for track navigation would not apply while focus is in an annotation lane or list: there the arrows are annotation keys (#723).

**Focus order within a track:**

1. Track itself (group)
2. Track controls slot (volume, pan, mute, solo — standard Tab order)
3. Next track

**Transport focus:** `<daw-transport>` children are standard buttons and inputs — native Tab order applies.

**Focus visibility:** All focusable elements render a visible focus indicator via `:focus-visible` in Shadow DOM, customizable via `::part(focus-ring)`:

```css
daw-track::part(focus-ring) {
  outline: 2px solid #63c75f;
  outline-offset: 2px;
}
```

### Live Region Announcements

`<daw-editor>` holds two visually hidden live regions in its shadow DOM, polite and assertive (failures only), and says the same as the React providers: core's `AnnouncementText` is the one table (`editor.announcementText` replaces a message, `''` silences it; `editor.announce(message, { assertive? })` says one of the page's own). The guide [Screen Reader Announcements](../../website/docs/react/guides/screen-readers.md) lists every message. `<daw-player>` has the same regions, `announcementText` and `announce()`, and says of its one track what `MediaElementProvider` does: the audio loaded or could not be loaded, Pause, Stop, the end of playback.

| Event                                                      | Announcement                                              |
| ---------------------------------------------------------- | --------------------------------------------------------- |
| Pause, Stop                                                | "Paused at 12.34 seconds", "Stopped at 4 seconds"         |
| A play came to the end it was given                        | "Playback ended, cursor at 2 seconds"                     |
| Clip moved, trimmed, split, added, removed                 | "Kick moved to 4.5 seconds"                               |
| A key, a button or a typed time can take a clip no further | "Kick cannot be moved further"                            |
| Track added, removed, moved (each an undo step)            | "Track Bass moved to position 2 of 4"                     |
| Undo, redo                                                 | "Undone: move clip Kick"                                  |
| Everything has loaded; a source could not be loaded        | "4 tracks loaded", "Bass could not be loaded"             |
| `exportAudio()` finished or failed                         | "Export finished", "Export failed: ..."                   |
| A take ended; a recording failed                           | "Recorded 8.2 seconds on Vocals", "Recording failed: ..." |

**Not announced:** the start of playback (it is heard); mute, solo, volume, pan, loop, zoom and a selected track (the control that made the change says it; the undo of a mix change is announced); a track or clip the page adds or removes as an element (no undo step); the position; the start of a take (the open microphone would record it; `recordingStarted` can be given a text).

### Scope & Deferred Work

Clips are moved, trimmed and removed with the keys of a focused clip and with `<daw-clip-controls>` as well as by a drag (#1113; [Move and trim clips without a drag](../../packages/dawcore/COMPONENTS.md#move-and-trim-clips-without-a-drag)). A seek to a place on the timeline and a selection of a range still need the pointer in the editor itself; the page can offer them through `seekTo()` and `setSelection()`. `<daw-selection-start>` and `<daw-selection-end>` (#463) are to be the fields for a range.

---

## Undo/Redo

### Scope

Edits to the track/clip document model and to the mix are undoable when the user makes them; what the page adds or removes is not (#994, maintainer, 2026-12-01):

| Undoable                                                                                                                                      | Not Undoable                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clip move (drop)                                                                                                                              | Selection changes                                                                                                                                                           |
| Clip trim                                                                                                                                     | Zoom                                                                                                                                                                        |
| Clip split                                                                                                                                    | Loop region                                                                                                                                                                 |
| A user's add: a file drop, `loadFiles()`, `loadMidi()` (one step per call, #994); `editor.addTrack()` / `addClip()` with `{ undoable: true }` | Playback transport (play/pause/stop/seek)                                                                                                                                   |
| `editor.removeTrack()` / `removeClip()`, `<daw-remove-track-button>`                                                                          | A take's mute on its track                                                                                                                                                  |
| Volume, pan, mute, solo (#843)                                                                                                                | What the page adds: `<daw-track>`, `<daw-audio-clip>`, `<daw-midi-clip>`, `editor.addTrack()` / `addClip()`, `loadFiles()` / `loadMidi()` with `{ undoable: false }` (#994) |
| A page move of a `<daw-track>` or clip element                                                                                                | What the page removes: a `<daw-track>` or clip element (gone for good, #994)                                                                                                |

A mixer move is one step per gesture: one slider drag or key press on a `<daw-volume-slider>` / `<daw-pan-slider>` (in the strip or on the page), one Mute or Solo click, one `<daw-track>` attribute update, one `editor.updateTrack()` call (engine calls with one `{ gesture }` id are one step; `{ undoable: false }` is none). A take mutes the track it records onto without a step and without changing its stored mute (this is not the `record-armed` record-arm described above). Selection and zoom are navigation, not edits.

### Snapshot-Based Stack

Each undo step stores a frozen copy of `tracks[]` and the mix (by track id) before the operation. Undo restores the previous snapshot; redo re-applies the undone snapshot. No per-operation inverse logic — eliminates a class of bugs from incorrect reverse operations.

The stack limit defaults to **100 steps** and is set when the arrangement is created, via `createArrangement({ undoLimit })`. Read the limit as `arrangement.undoLimit`, `engine.undoLimit`, or `editor.arrangement.undoLimit`. When the limit is reached, the oldest entry is dropped.

Any new structural edit clears the redo stack (standard behavior — you can't redo after making a new change). `clearHistory()` is called automatically when tracks are fully replaced via `setTracks()`, since old snapshots reference a different track set. `<daw-editor>` no longer calls `setTracks()` when a track loads (#848): loading never clears the history. Since #994 it does not clear it after the page's tracks enter either: what the page adds is no step (the arrangement writes it into every undo and redo state, so the Redo steps are kept).

### Transactions

`beginTransaction()` / `commitTransaction()` on the arrangement group several changes into one undo step. The state at `beginTransaction()` is kept as the base; changes made while the transaction is open push no step of their own, and `commitTransaction()` pushes the base as one step (none when nothing changed, or when the state is back where it began).

```javascript
// Split a clip and remove the left half: one undo step.
// A split keeps the clip's id on the left half; the right half gets a new id.
const arrangement = editor.arrangement;
arrangement.beginTransaction();
arrangement.splitClip(clipId, at); // seconds
arrangement.removeClip(clipId);
arrangement.commitTransaction();
```

**Cancellation:** `abortTransaction()` restores the base, mix included, and pushes nothing. `undo()` and `redo()` with a transaction open abort it first.

**One transaction at a time:** `arrangement.inTransaction` is true while one is open. `beginTransaction()` over an open transaction replaces it (with a warning), so code that may run inside another caller's transaction checks `inTransaction` and joins it; the editor's own groupings do.

**Drags need none.** A clip move or trim previews in the view and makes one `moveClip` / `trimClip` call on release, which is its one undo step; a cancelled drag (Escape) writes nothing (see [Drag & Drop](#drag--drop)). A slider drag is one step through its gesture id (`updateTrack(id, partial, { gesture })`). There are no drag events to pair a transaction with.

### Engine API

```typescript
engine.undo(): void               // Restore previous snapshot
engine.redo(): void               // Re-apply undone snapshot
engine.canUndo: boolean            // Has undo history
engine.canRedo: boolean            // Has redo history
engine.undoLimit: number           // Max stack size (default 100)
engine.clearHistory(): void        // Reset both stacks
engine.beginTransaction(): void    // Start grouping — snapshot captured
engine.commitTransaction(): void   // End grouping — push one step
engine.abortTransaction(): void    // Cancel — restore pre-transaction state
```

### Web Components API

`<daw-editor>` delegates undo and redo to the engine. The undo limit belongs to the arrangement.

```typescript
// Properties (read-only)
editor.canUndo: boolean
editor.canRedo: boolean
editor.arrangement.undoLimit: number

// Methods
editor.undo(): void
editor.redo(): void
editor.clearHistory(): void // not implemented (#466)
```

**Transport elements** (tracked in #466, alongside `daw-undo-state`, `clearHistory()`, and the decision about a direct `editor.undoLimit` getter):

`<daw-undo-button>` and `<daw-redo-button>` auto-wire to the editor via `<daw-transport for="...">`. They are unavailable (`aria-disabled`) while `canUndo`/`canRedo` is false.

```html
<daw-transport for="my-editor">
  <daw-undo-button></daw-undo-button>
  <daw-redo-button></daw-redo-button>
  <daw-play-pause-button></daw-play-pause-button>
  <daw-stop-button></daw-stop-button>
</daw-transport>
```

**Keyboard shortcut preset:**

```html
<daw-editor>
  <daw-keyboard-shortcuts playback splitting undo></daw-keyboard-shortcuts>
</daw-editor>
```

Default bindings:

- **Cmd/Ctrl+Z** — Undo
- **Cmd/Ctrl+Shift+Z** — Redo

Remappable via the `undoShortcuts` property:

```typescript
interface UndoShortcutMap {
  undo?: KeyBinding;
  redo?: KeyBinding;
}
```

### Events

- **`daw-tracks-change`** is not implemented (#468): today `editor.arrangement.subscribe(listener)` runs after every change, undo and redo included
- **`daw-undo-state`** (not implemented, #466; today read `editor.canUndo` / `editor.canRedo`) is to fire when `canUndo` or `canRedo` changes:

```typescript
'daw-undo-state'; // detail: {canUndo: boolean, canRedo: boolean}
```

```javascript
editor.addEventListener('daw-undo-state', (e) => {
  undoBtn.disabled = !e.detail.canUndo;
  redoBtn.disabled = !e.detail.canRedo;
});
```

Note: `<daw-undo-button>` and `<daw-redo-button>` (also #466) are to handle this automatically — the event is for custom UI.

---

## Framework Usage

All frameworks just need `import '@dawcore/components'` to register the custom elements. No wrapper packages needed.

The samples show the design: on `<daw-editor>`, `daw-tracks-change` is not implemented yet (#468), nor is the `record-armed` attribute of `<daw-track>` (#469).

### Vanilla JS

```html
<script type="module">
  import '@dawcore/components';

  const editor = document.querySelector('daw-editor');
  editor.addEventListener('daw-ready', () => console.log('loaded'));
  editor.addEventListener('daw-recording-start', (e) => {
    console.log('recording', e.detail.trackId);
  });

  document.querySelector('#play').addEventListener('click', () => {
    editor.play();
  });
</script>

<button id="play">Play</button>
<daw-editor id="my-editor" samples-per-pixel="1024" wave-height="128" timescale>
  <daw-track src="/audio/vocals.mp3" name="Vocals"></daw-track>
  <daw-track src="/audio/guitar.mp3" name="Guitar" record-armed></daw-track>
</daw-editor>
```

### React 19+

React 19+ has native Custom Elements interop — properties are set directly (not stringified to attributes) and a custom event is heard through a prop named `on` followed by the event's type exactly as it is dispatched: `ondaw-ready` for `daw-ready`. A camel-case prop does not work: `onDawReady` listens for an event typed `DawReady`, which no element dispatches (run under jsdom with React 19.2.7). No wrapper package needed. React 18 is not supported.

```tsx
import '@dawcore/components';

function App() {
  const editorRef = useRef<DawEditorElement>(null);

  return (
    <>
      <button onClick={() => editorRef.current?.play()}>Play</button>
      <daw-editor
        ref={editorRef}
        samplesPerPixel={1024}
        waveHeight={128}
        timescale
        ondaw-ready={() => console.log('loaded')}
        ondaw-track-select={(e) => console.log('selected', e.detail.trackId)}
        ondaw-recording-start={(e) => console.log('recording', e.detail.trackId)}
      >
        <daw-track src="/audio/vocals.mp3" name="Vocals" />
        <daw-track src="/audio/guitar.mp3" name="Guitar" recordArmed />
      </daw-editor>
    </>
  );
}
```

**JSX type declarations** (not implemented, #486 in epic #458) are to ship inside `@dawcore/components` so TypeScript knows the valid attributes:

```typescript
// @dawcore/components/jsx.d.ts
declare namespace JSX {
  interface IntrinsicElements {
    'daw-editor': DawEditorAttributes & React.HTMLAttributes<DawEditorElement>;
    'daw-track': DawTrackAttributes & React.HTMLAttributes<DawTrackElement>;
    'daw-transport': DawTransportAttributes & React.HTMLAttributes<HTMLElement>;
    // ... all elements
  }
}
```

### Vue 3

```vue
<template>
  <button @click="play">Play</button>
  <daw-editor
    ref="editorRef"
    :samples-per-pixel="1024"
    :wave-height="128"
    timescale
    @daw-ready="onReady"
    @daw-tracks-change="onTracksChange"
    @daw-recording-start="onRecord"
  >
    <daw-track src="/audio/vocals.mp3" name="Vocals" />
    <daw-track src="/audio/guitar.mp3" name="Guitar" record-armed />
  </daw-editor>
</template>

<script setup>
import '@dawcore/components';
import { ref } from 'vue';

const editorRef = ref(null);
function play() {
  editorRef.value?.play();
}
function onReady() {
  console.log('loaded');
}
function onTracksChange(e) {
  console.log(e.detail.tracks);
}
function onRecord(e) {
  console.log('recording', e.detail.trackId);
}
</script>
```

One config line tells the Vue compiler which tags are custom elements:

```typescript
// vite.config.ts
vue({ template: { compilerOptions: { isCustomElement: (tag) => tag.startsWith('daw-') } } });
```

### Svelte

```svelte
<script>
  import '@dawcore/components';

  let editorEl;
</script>

<button on:click={() => editorEl?.play()}>Play</button>
<daw-editor
  bind:this={editorEl}
  samplesPerPixel={1024}
  waveHeight={128}
  timescale
  on:daw-ready={() => console.log('loaded')}
  on:daw-tracks-change={(e) => console.log(e.detail.tracks)}
  on:daw-recording-start={(e) => console.log('recording', e.detail.trackId)}
>
  <daw-track src="/audio/vocals.mp3" name="Vocals" />
  <daw-track src="/audio/guitar.mp3" name="Guitar" record-armed />
</daw-editor>
```

No configuration needed — Svelte treats unknown tags as custom elements automatically.

### Angular

```typescript
// app.module.ts
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';

@NgModule({
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class AppModule {}
```

```html
<!-- app.component.html -->
<button (click)="play()">Play</button>
<daw-editor
  #editor
  [attr.samples-per-pixel]="1024"
  [attr.wave-height]="128"
  timescale
  (daw-ready)="onReady()"
  (daw-tracks-change)="onTracksChange($event)"
  (daw-recording-start)="onRecord($event)"
>
  <daw-track src="/audio/vocals.mp3" name="Vocals"></daw-track>
  <daw-track src="/audio/guitar.mp3" name="Guitar" record-armed></daw-track>
</daw-editor>
```

### Framework Compatibility

| Framework  | Properties       | Custom Events        | Config Needed            | Extra Types                    |
| ---------- | ---------------- | -------------------- | ------------------------ | ------------------------------ |
| Vanilla JS | `.property =`    | `addEventListener()` | None                     | None                           |
| React 19+  | Native           | `ondaw-ready`        | None                     | JSX `IntrinsicElements` (#486) |
| Vue 3      | `:prop` binding  | `@event`             | `isCustomElement`        | Optional Volar types           |
| Svelte     | `prop={value}`   | `on:event`           | None                     | None                           |
| Angular    | `[prop]` binding | `(event)`            | `CUSTOM_ELEMENTS_SCHEMA` | None                           |

---

## Migration Phases

Checklists updated against the 2026-06-11 code audit. Open items link to their tracking issues.

### Phase 1: Foundation

Create `@dawcore/components` package with core elements:

- [x] `<daw-editor>` — engine lifecycle, track management (adapter-pluggable, #378)
- [x] `<daw-track>` — track declaration via attributes
- [x] `<daw-audio-clip>`, `<daw-midi-clip>` — clip elements with src/peaks-src, positioning, and fades carried into the arrangement (#489)
- [x] Resource dedup — audio once per source by the arrangement, peaks by the editor's `peaks-src` cache
- [x] `<daw-waveform>` — chunked canvas waveform rendering with virtual scrolling
- [x] `<daw-playhead>` — animated playhead
- [x] `<daw-ruler>` — time ruler (virtual scrolling pending — #490)
- [x] CSS custom properties theme system
- [x] Playback: play/pause/stop/seek via element methods
- [x] Recording core: start/stop via editor methods, worklet capture, live waveform preview (arming surface — epic #453)
- [x] Custom events for state changes (recording/track/clip/effect events; `daw-timeupdate` — #459; `daw-ready` on the editor — #1203; not yet: `daw-tracks-change` on the editor — #468, `daw-record-arm` — #469)
- [x] Live region announcements (core's `AnnouncementText`, `editor.announcementText`, `editor.announce()`)
- [ ] Accessibility — ARIA roles/labels, keyboard track navigation, focus indicators → **epic #456**
- [x] `<daw-player>` — lightweight single-track HTMLMediaElement player → core done (#473); follow-ups: effects (#475), `<daw-playback-rate>` (#476), transport-compat tests (#474), annotations (#477)
- [ ] `<daw-playback-rate>` — playback speed transport element → #476

### Phase 2: Interactions

- [x] Clip drag — native pointer handlers (decision: no @dnd-kit/dom; see Drag & Drop)
- [x] Clip trimming (boundary drag)
- [x] Moving, trimming and removing a clip without a drag: the keys of the list of clips, `<daw-clip-controls>` (#1113)
- [x] Clip splitting (keyboard shortcut)
- [x] Selection (click + drag on timeline)
- [x] Track selection
- [x] `<daw-transport>` with play/pause/stop/record buttons (remaining button elements — **epic #452**)
- [x] `<daw-keyboard-shortcuts>` — playback/splitting/undo presets, custom shortcuts, key remapping
- [x] File drop — `file-drop` attribute, `loadFiles()` method (MIDI routing — #492)
- [x] Undo/redo — snapshot stack, transactions, keyboard preset (`<daw-undo-button>` / `<daw-redo-button>` + `daw-undo-state` — #466)

### Phase 3: Track Controls

- [x] Track mixing — the `<daw-track-controls>` strip, made of the eight track elements
- [x] `<daw-track-name>` / `<daw-remove-track-button>` / `<daw-move-track-button>` / `<daw-track-grip>` anywhere on the page, linked by id; the strip's request events removed (#484 PR 1)
- [x] `<daw-volume-slider>` / `<daw-pan-slider>` / `<daw-mute-button>` / `<daw-solo-button>` anywhere on the page, linked by id, every word translatable (#485, #910)
- [x] `slot="controls"` on `<daw-track>`; nested controls link to it (#484)
- [x] theming vars: the track controls' colours are custom properties, the slider word and readout 4.5:1 (#493)
- [ ] `<daw-vu-meter>` → #472
- [ ] `<daw-rewind-button>` / `<daw-fast-forward-button>` → #460
- [ ] `<daw-loop-button>` + editor loop API → #461
- [ ] `<daw-zoom-in>` / `<daw-zoom-out>` → #462
- [x] `<daw-time-display>` / `<daw-time-format>` → #459
- [ ] `<daw-selection-start>` / `<daw-selection-end>` → #463
- [ ] `<daw-tempo>` / `<daw-time-signature>` → #464
- [ ] `<daw-snap-to>` / `<daw-scale-mode>` → #465
- [ ] Master `<daw-volume-slider>` + `setMasterVolume()` → #467
- [x] Effects — imperative API on `<daw-editor>` (master) and `<daw-track>` (per-track)
- [x] Effect registry — native built-ins + `registerEffect()` + WAM/Faust plugins (decision: replaces the `tonejs-*` plan; epics #412–#414)
- [x] Effect bypass, reorder, real-time parameter updates, state persistence
- [x] `exportAudio()` — offline rendering through all effect chains (incl. WAM)

### Phase 4: Optional Features

- [x] `<daw-annotation-track>`, `<daw-annotation>`, `<daw-annotation-list>` → **epic #455**
- [x] Annotation keyboard controls → #480
- [x] Spectrogram render mode (`split` → #491)
- [x] Spectrogram config — editor global + track override, lazy worker pool
- [x] `editor.loadMidi()` — multi-track MIDI loading with cleanup-on-failure
- [x] Piano-roll rendering — MIDI tracks (`kind="midi"`), `clip.midiNotes`
- [x] Piano-roll theming via CSS custom properties
- [ ] Loop region UI → #461

### Phase 5: React 19+ & JSX Types → **epic #458**

- [ ] JSX `IntrinsicElements` type declarations + `HTMLElementTagNameMap` → #486
- [ ] Custom Elements Manifest generation → #487
- [ ] React 19+ example app verifying native Custom Elements interop → #488
- ~~Storybook stories~~ — dropped (decision 2026-06-11): the examples apps and website demos serve the catalog role

### Phase 6: Documentation & Migration Guide

- [x] Getting-started page (`website/docs/web-components/getting-started.md`) + `examples/dawcore-native`, `examples/dawcore-tone`, `examples/dawcore-wam` apps
- [ ] Full Web Components docs (API reference per element, React ↔ WC guide) — carried by the docs IA-restructure plan (Phase 4, "WC integration")
- [ ] Website at dawcore.com — deferred with the repo transfer (see Open Questions)
- ~~Storybook for component catalog~~ — dropped (see Phase 5)

---

## Build & Tooling

| Concern         | Approach                                                                                |
| --------------- | --------------------------------------------------------------------------------------- |
| **Build**       | tsup (same as current packages)                                                         |
| **Types**       | TypeScript; Custom Elements Manifest planned (#487)                                     |
| **CSS**         | CSS custom properties + `::part()` (part exposure tracked in #494)                      |
| **Testing**     | Vitest + happy-dom                                                                      |
| **Drag & Drop** | Native pointer events (`PointerHandler` / `ClipPointerHandler`) — @dnd-kit/dom not used |
| **Docs**        | Docusaurus (existing website)                                                           |

Storybook was dropped from the plan (decision 2026-06-11).

---

## React ↔ Web Components API Map

The React packages are **not** being replaced — both surfaces coexist (see Package Landscape). This table maps React APIs to their Web Components equivalents for consumers moving between them:

| React (`@waveform-playlist/*`)                                        | Web Components (`@dawcore/*`)                                                                                                       |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `@waveform-playlist/browser` (React)                                  | `@dawcore/components` (Web Components)                                                                                              |
| `@waveform-playlist/ui-components` (React)                            | Merged into `@dawcore/components`                                                                                                   |
| `WebAudioProvider` (React context)                                    | `<daw-editor>` element                                                                                                              |
| `usePlaybackControls()`, `useEditorControls()`                        | `element.play()`, `element.stop()`, etc.                                                                                            |
| `useIsPlaying()`                                                      | `element.isPlaying`                                                                                                                 |
| `useSelection()`                                                      | `element.selection`                                                                                                                 |
| `useCurrentTime()`                                                    | `element.currentTime`                                                                                                               |
| `useTimeline()`                                                       | `element.tracks`, `element.duration`, etc.                                                                                          |
| `usePlaybackRefs()` (frame callbacks)                                 | `daw-timeupdate` event                                                                                                              |
| `arrangement.subscribe()` / `useArrangementTracks()`                  | `editor.arrangement.subscribe()`                                                                                                    |
| styled-components theme                                               | CSS custom properties                                                                                                               |
| `@dnd-kit/react`                                                      | native pointer events (no `@dnd-kit/dom`, see Drag & Drop)                                                                          |
| `useDynamicEffects()` / `useTrackDynamicEffects()`                    | `editor.addEffect()` / `track.addEffect()` (imperative)                                                                             |
| `SpectrogramProvider` (React context)                                 | `render-mode="spectrogram"` attribute + `spectrogramConfig` property                                                                |
| `loadMidiTracks()` function                                           | `editor.loadMidi()` method                                                                                                          |
| `<KeyboardShortcuts>` (React component)                               | `<daw-keyboard-shortcuts>` element                                                                                                  |
| `useAnnotationKeyboardControls()` hook                                | the lane and `<daw-annotation-list>` handle their own keys                                                                          |
| `arrangement.addTrack(audioTrack({ src: file }), { undoable: true })` | `editor.loadFiles()` method + `file-drop` attribute                                                                                 |
| `useUndoRedo()` hook                                                  | `editor.undo()` / `editor.redo()`, `editor.canUndo` / `canRedo` + `<daw-undo-button>` / `<daw-redo-button>` (not implemented, #466) |
| `MediaElementProvider` (React context)                                | `<daw-player>` element                                                                                                              |
| `usePlaybackControls()` under that provider                           | `player.play()`, `player.pause()`, etc.                                                                                             |

React 19+ users consume `@dawcore/components` directly in JSX — no wrapper package needed. React 18 is not supported.

---

## Open Questions

1. **Lit or vanilla?** — Decided: **Lit**. Adds ~6KB but provides reactive properties, efficient re-rendering, and `@property` decorators. Reduces boilerplate significantly compared to vanilla `HTMLElement` subclasses. Well-maintained by Google, widely adopted, and has first-class Storybook support.
2. **Custom Elements Manifest** — Decided: **yes**. Generate with `@custom-elements-manifest/analyzer` from Lit source. Provides IDE autocomplete (VS Code suggests attributes in HTML) and machine-readable API docs. No manual maintenance — reads `@property()` decorators and JSDoc automatically. Implementation tracked in #487.
3. **Development strategy** — Superseded: the long-lived `feat/dawcore` branch was never used. Development happens via short-lived feature branches merged to `dev`, the default branch; each merge that carries a changeset publishes the packages it names, and their dependents, to npm under `next`, and a stable release moves `main` forward, while the React surface continues uninterrupted.
4. **Repo migration** — Deferred. Develop and publish `@dawcore/*` packages from the existing `naomiaro/waveform-playlist` repo for now. Transfer to `dawcore` org later if desired — GitHub's transfer ownership preserves stars, watchers, forks, issues, PRs, and redirects old URLs.
