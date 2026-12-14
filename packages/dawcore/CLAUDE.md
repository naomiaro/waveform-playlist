# dawcore Package (`@dawcore/components`)

**Purpose:** Framework-agnostic Web Components for multi-track audio editing. Wraps `EditorEngine` in Lit elements so any framework (or vanilla HTML) can render waveforms and control playback. The page sets the `PlayoutAdapter` (`NativePlayoutAdapter` from `@dawcore/transport`, or the Tone adapter from `@waveform-playlist/playout`); the package imports neither and has no Tone.js dependency.

**Architecture:** Data elements (`<daw-track>`, `<daw-clip>`) keep their children in the light DOM (`<daw-clip>` has no shadow root; `<daw-track>` has one that draws only `<slot name="controls">`, the track's own row in the controls column); visual elements (`<daw-waveform>`, `<daw-playhead>`, `<daw-ruler>`) use Shadow DOM with chunked canvas rendering. `<daw-editor>` orchestrates everything. Transport elements find their target via `for` attribute.

**Build:** Uses tsup — `pnpm typecheck && tsup`. Outputs ESM + CJS + DTS. `sideEffects: true` because element imports register custom elements globally.

**Testing:** vitest with happy-dom in `src/__tests__/`. Run with `cd packages/dawcore && npx vitest run`.

**Dev page:** `pnpm example:dawcore-native` starts Vite at `http://localhost:5173/` (config in `examples/dawcore-native/vite.config.ts`). Uses `website/static/` as publicDir for audio files.

## Notes by topic

The notes of this package are in `notes/`, one file per topic. Read the file for the part you are about to change, before changing it; a section that another document cites by its title is listed under the file that holds it. A new note goes into the topic file it belongs to (a new file for a new topic, with a row here), and into this file only when it applies to the whole package.

### The elements: `notes/elements.md`

Read before adding or changing an element, its attributes or properties, the track controls, the empty state or the spectrogram.

- Element Types
- Track Controls
- Empty State
- Spectrogram
- `<daw-keyboard-shortcuts>` Must Be Inside `<daw-editor>`
- Canvas Sizes: The Exact Pixel Ratio, Rounded (the ratio followed; whole-pixel incremental redraw)

### Recording: `notes/recording.md`

Read before changing recording, the stop handshake, pause / resume or the recording controller.

- Recording
- Recording Stop Handshake Test Patterns
- Stop Button Must Await `stopRecording` Before `editor.stop()`
- Pause/Resume Event Bus for Multi-Source State Sync
- `editor.togglePauseRecording()` Is the Unified Pause Toggle

### The effects chain: `notes/effects.md`

Read before changing the effects chain, WAM or Faust hosting from the editor.

- Effects Chain (core)

### Pointer interactions: `notes/interactions.md`

Read before changing `PointerHandler`, `ClipPointerHandler`, seek, selection, clip move or trim.

- Interaction Patterns
- Clip Interactions

### Tracks, loading and peaks: `notes/tracks-and-loading.md`

Read before changing `addTrack` / `removeTrack`, the file loader, track loading order, the peak worker or virtual scrolling.

- Programmatic Track + Clip API
- Web Worker Peak Generation
- Virtual Scrolling
- File Loader Extraction
- Read `clip.audioBuffer` Directly

### Beats and bars, tempo, MIDI: `notes/tempo-and-midi.md`

Read before changing the timeline grid, beats-and-bars mode, tempo handling or MIDI tracks.

- Beats & Bars Grid Mode
- The Timeline Grid (`grid`)
- Variable Tempo
- MIDI (Tone Adapter Path)

### Unit tests of this package: `notes/testing.md`

Read before writing or changing a test in `src/__tests__` (after the skill `unit-testing`).

- Unit tests of this package (the file's one heading; its list is "Testing gotchas")

## What the Package Exports (maintainer, 2026-11-30)

`src/index.ts` exports the elements, the types of their public properties, methods and events (`RecordingOptions` for `startRecording`, `ExportOptions` for `exportAudio`), and what was made for use outside the editor (`AudioResumeController`, for a page's own Lit elements). The test is the one the React packages pass (root `CLAUDE.md`, "Declarative Over Imperative"): a part is exported when a consumer can use it by passing only public values; it stays internal when the caller would have to supply the component's private wiring.

- A handler, controller or helper the editor builds for itself, and the host or engine type it is built with, stay internal: using one means rebuilding the editor's private wiring (`splitAtPlayhead`, `ClipPointerHandler`, `PlaybackAnimationController`, `RecordingController`, `SpectrogramController` and their host and contract types).
- A helper, constant or class that no doc names for consumers is internal, also when it passes the test (`DawTransportButton`, the `transport-capability` helpers, the time-display helpers, `isDomClip`).
- A type of a public property, method or event stays exported, documented or not (`ClipDescriptor` for `editor.tracks`, `WaveformSegment` for `<daw-waveform>.segments`).
- A new export says in its PR which consumer it is for; check the built `dist/index.d.ts` after changing the list.
- After making a name internal, count its readers in `src` outside its own file and tests (`git grep -l -w <name> -- packages/<pkg>/src | grep -v __tests__`): one with none left is unused code, removed in the same PR.
- `/** @internal */` strips nothing here (no `stripInternal`): a public getter typed with an internal class keeps the class's declaration in `dist/index.d.ts`, unexported.

## Dev Page Dependencies

- **`pnpm example:dawcore-native` resolves peer packages from source** — `examples/dawcore-native/vite.config.ts` has `resolve.alias` for core, engine, transport, and `@dawcore/components` pointing to `src/index.ts`. Changes are picked up immediately without rebuilding.
- **Incremental track removal** — `engine.removeTrack(trackId)` uses `adapter.removeTrack()` when available (disposes single track, preserves playback). Falls back to `adapter.setTracks()` (full rebuild, stops Transport).
- **Beat-map fixtures (gitignored)** — `website/static/media/audio/beat-demos/` has two RHCP MP3s + matching Beat This! `.beats` files in `beats/`. Served at `/media/audio/beat-demos/...`. Drive `beat-map-grid.html` in Playwright via the `#audio-input` / `#beats-input` file inputs (no drag-drop needed); assert through `editor.adapter.transport` and `editor.engine.getState()`.

## Embedding Gotchas

- **`:host { display: flex; flex-direction: column }`** on `<daw-editor>` is load-bearing — it stacks the ruler band (`.header-row`) over the body row (`.controls-viewport` + `.scroll-area`). Overriding `display` externally breaks the frozen-panes layout.
- **Frozen-panes layout** — `.scroll-area` owns BOTH scroll axes. The ruler (`.ruler-content`) and controls column (`.controls-column`) live in clipped viewports synced via `translate3d` transforms by `ScrollSyncController` on every scroll event. Track rows (`.track-row`) and controls rows (`.controls-row`, the wrapper that holds the strip or a custom row) are both `box-sizing: border-box` with identical 1px bottom borders so their heights match exactly (the editor's strip is `height: 100%; border-bottom: 0` inside its row) — never reintroduce a content-box row or a `+1` height compensation (the grid's height is the plain sum of `trackHeight`s).
- **`daw-track-controls` requires an explicit height** — its `:host` uses `container-type: size` for compact modes (the `<daw-pan-slider>` hidden at container height ≤76px, the `<daw-volume-slider>` also hidden ≤60px; thresholds measure the content box, so an editor row of 89px hides pan and one of 73px or less hides both; run by hand in Chromium, WebKit and Firefox, no e2e test asserts it). Without an explicit height (the editor always sets one), size containment collapses the element to zero height.
- **Manual slot assignment** — `<daw-editor>`'s shadow root is `slotAssignment: 'manual'` (`static shadowRootOptions`). After every render `_assignSlots()` (first thing in `updated()`) calls `assignEditorSlots` (`interactions/controls-rows.ts`): each custom row's `<slot data-track-id>` gets its `<daw-track>`; a `<daw-track>` with controls content and no custom row (waiting, detached, handed in) goes to the hidden slot (`<slot class="hidden-tracks">`, `display: none`; assigned to no slot, a `<daw-track>` drawn on the page and moved with `moveBefore()` into an editor where it waits keeps its old box in Chromium and is hit by `elementFromPoint`: the e2e test in `dawcore-controls-slot-moves.spec.ts`); every other Element and Text child goes to the trailing `<slot class="trailing">` (Comments are skipped: browsers throw for them). The two are found by class. A `slot` attribute on a direct child is ignored. Nothing is stored: the assignment is derived from the DOM each time. `assign()` slots only the host's own children, so a custom row needs its `<daw-track>` directly inside the editor (`_hasCustomRow` keeps the strip and warns once otherwise; no warning for an element no longer inside the editor, removed or moved out in the task of a render).
- **`<daw-track>` has a shadow root** — one `<slot name="controls">`, nothing else, so a `<daw-track>`'s other content is not drawn. Its `slotchange` (bubbles, not composed: it never leaves the track's shadow root) calls `linkHostOf(this)?._controlsContentChanged()`, which requests a render; the editor reads `hasControlsContent(trackEl)` at render. A row is custom only while `_trackLinkState(id) === 'live'` (`_hasCustomRow`). The row CSS `.controls-row ::slotted(daw-track) { display: block; height: 100%; container-type: size }` makes the track the size container (a container inside the shadow tree does not match a page `@container` rule in WebKit: run by hand in WebKit 27.2, not in the test suite); not a `:host` rule on `<daw-track>`, which would make every track in the trailing slot a flex item of the editor.
- **What the column does to custom content** — it takes the wheel (`ScrollSyncController` listens on `.controls-viewport` with `passive: false` and calls `preventDefault` when the editor scrolled); it clips (`overflow: hidden` on `.controls-row` and `.controls-viewport`, a transformed `.controls-column`), so a menu in a row must use the top layer (`popover`, `<dialog>`); and focus inside a custom row drops to `<body>` when the row goes. Documented for pages in `COMPONENTS.md`, `<daw-editor>`.
- **`theme.ts` `:host` rules block ancestor inheritance** for `--daw-*` custom properties. Consumers must set overrides directly on the host element (`<daw-editor>` / `<daw-transport>`), not on a wrapper above. Documented in `theme.ts` comments but the constraint is subtle — flag in any future Lit migration.
- **The track controls have unthemed hardcoded values** that break on light page backgrounds: `rgba(255,255,255,0.06-0.12)` for the buttons and slider tracks of `<daw-mute-button>`, `<daw-solo-button>`, `<daw-volume-slider>`, `<daw-pan-slider>` and `<daw-move-track-button>` (`track-button-element.ts`, `track-slider-element.ts`, `daw-move-track-button.ts`; not exposed as CSS vars) and `opacity: 0.6` on a slider's `.label-cell` (the word and readout). The elements are used on the page too, so a light page shows the problem outside the editor as well (`examples/dawcore-native/mixer.html` on white: borders and slider tracks nearly vanish). Tracked in #493.

## Cross-Context Worklet Support

- **`RecordingHost` bridge methods** — `addWorkletModule`, `createAudioWorkletNode`, `createMediaStreamSource` on the host interface. `<daw-editor>` implements these by delegating to the adapter when it has matching methods, falling back to native `AudioContext` APIs.
- **Why:** `new AudioWorkletNode(stdCtx, ...)` fails with standardized-audio-context ("parameter 1 is not of type BaseAudioContext"). Tone.js wraps standardized-audio-context, so `TonePlayoutAdapter.audioContext` (which returns `rawContext`) is not a native `BaseAudioContext`. The bridge methods use `context.createAudioWorkletNode()` (Tone.js wrapper) which handles both context types.
- **`NativePlayoutAdapter` needs no bridge methods** — Its `audioContext` is a real native `AudioContext`, so the fallback path in `RecordingController` works directly.

## As close to the native DOM as possible

**The full lifecycle table** (states, operations, native precedents) is `docs/specs/web-components-migration.md`, "Element Lifecycle: Declaration and Live State (#848)": change it with any change to what an element does.

**The rule (maintainer, 2026-11-25):** the elements behave like native form controls. The markup is the starting declaration; live state is read from properties. The editor never writes an attribute and never moves a child; the one exception is an explicit request to remove (`editor.removeTrack` / `removeClip` remove the element, as `select.remove(i)` does). An element's place is part of the page's declaration, like its attributes: a page move is a request; an Undo, a Redo or a refusal shows in the live state, never in the DOM (maintainer): no put-back of a moved element, and no element that follows an Undo. So a `<daw-clip>` is linked to its clip by id wherever it sits (`_clipHolderId`): after an Undo of a move it stays in the other track's element and is live.

**Precedents to copy, not to invent:**

- `<input>`: the `value` attribute is `defaultValue`, the declaration; `input.value` is live and setting it never writes the attribute. `<daw-track volume>` / `trackEl.volume`, `<daw-clip start>` / `clipEl.start`.
- `<option>`: `selected` (attribute) against `option.selected`, and `option.index`, the position in its select. `trackEl.index`, -1 when not in the arrangement.
- `<details open>` is the counter-example: a native element that writes its own attribute back when the user toggles it. This library does not follow it; a state change shows in a property or a custom state, never in the page's attribute.
- `<video>` with `<source>` children and `srcObject`: the children declare the content, `srcObject` replaces it while set and the children are inert, `null` goes back. `editor.arrangement`.
- `<track>` in `<video>`: removing the element removes its text track; the list follows the children. A `<daw-clip>` or `<daw-track>` the page removes is gone for good, live or detached: `removeClip` / `removeTrack` with `{ undoable: false }` take it out of the undo and redo states, with no undo step (maintainer's choice; it holds for every page removal, also of an element whose track or clip an Undo had taken out, where the `<source>` precedent would leave it playing). `editor.removeTrack()` / `removeClip()` remove the element as one undo step (the edit marks: a `<daw-track>` in `_editRemovals`, a `<daw-clip>` by id in `_editRemovedClipIds`; `notes/tracks-and-loading.md`). A child ADDED to a detached track is a change to a detached element: it never enters, warns and shows `:state(detached)`.
- A `<daw-clip>` moved into another `<daw-track>` (`appendChild` or `moveBefore()`) moves its clip, one undo step (`interactions/clip-rehome.ts`; maintainer's choice). It checks the entry first with the engine's `assertClipsOfTrackKind` and `assertNoOverlappingClips`, so a refusal changes nothing, also inside an app's open transaction, which it joins; then it removes the clip from the old track and adds it to the new one, so the clip id is never on two tracks (the arrangement refuses that, #1034); an adapter that throws after an update was made does not stop the move (logged with `console.error`). A track of the other kind refuses it: nothing changes, no undo step, `daw-clip-error`; the element stays where the page put it, linked to its clip. Into a waiting track the clip moves when it enters (`_takeOverMovedClips` in `_enterTrack`: the track arrives without it, no undo step, then the move is one step; an adapter that throws there does not stop it either, `updateTrackPastAdapter`); into a detached track the move is refused (maintainer's choice). `connectedMoveCallback` on both data elements announces the element again (`_announceConnected`): the editor adds on connected events and removes through its MutationObserver, so with an empty hook a real `moveBefore()` into another track, or back into the editor, is invisible (only in a browser: happy-dom has no `moveBefore`). The e2e tests in `dawcore-arrangement.spec.ts` move with the real API.
- `<daw-annotation>`: the track owns the annotations in a store, the attributes and text are the declaration, `annEl.start` and the others are live, and `track.annotationStore` is the read-only view (`notes/elements.md`, "The track owns its annotations"). Removing a `<daw-annotation>` removes its annotation, as removing a `<track>` removes its text track; a move into another `<daw-annotation-track>` moves it. A refused move drops the annotation, where a refused `<daw-clip>` move leaves the clip live.
- Custom states (`ElementInternals.states`, `:state(detached)`) for runtime flags, never a synthetic attribute (the modern-web-guidance guide `custom-elements`). happy-dom 21 has no `attachInternals`: elements call it guarded and unit tests stub it.

**Checklist for a new attribute or property** (write the answers in the design, before the first review):

1. What does the attribute hold? The page's declaration only.
2. What does the property return pending (before the track enters, or outside an editor), live (the arrangement holds the id) and detached? Live values come from the arrangement (`interactions/element-links.ts`), the others from the declaration.
3. Does the editor write it back? Never. If the arrangement has no field for it, it is a declaration-only property (`render-mode`; fades and a clip's `color` too, which the clip has a field for but whose element values are not carried into it, #489 for fades) or an editor extra (`_extras`).
4. Which event fires? A set is a synchronous request (one undo step; the same value is none); `daw-track-update` / `daw-clip-update` still fire as outbound notifications, the editor does not act on them for live fields.
5. What happens before the element connects? A property set then is the value it enters with (Lit replays pre-upgrade own properties through the setters).
6. Does it reflect, with a default? Lit writes a reflected property's initial value onto the markup at the first update, a getter-backed one too (`performUpdate` reflects a wrapped accessor's value), and over a page's invalid text when the setter refused it. Give it `useDefault: true` (Lit 3.3): the default stays off the markup until a set, and removing the attribute goes back to it (`<daw-annotation-track height>`; every reflected property whose default would be written has it). Not for a `null` default: Lit records the default as `initializeValue ?? oldValue ?? this[name]`, so the first non-null value becomes it and removing the attribute goes back to that value; for such a property drop `reflect`: a set from code writes no attribute. The `_fromAttribute` flag `<daw-track>` and `<daw-clip>` have does not write anything: it tells a set that came from the attribute (the declaration) from a set from code (a request to the arrangement). `<daw-annotation>` has no `@property` at all: it hand-writes `observedAttributes` and keeps the page's text as its declaration. Reflect only when a page's own set should write the attribute: a value the user changes through a control (`<daw-editor time-format>` from `<daw-time-format>`) does not reflect.
7. Does the editor draw it from a data element? The editor does not observe a data element's attributes: the element asks for the redraw from `updated()` (`<daw-annotation-track>`'s `height`, `name`, `box-label`, `editable`); without that a change shows only at the next render for another reason. Test it on an editor that is not rendering for anything else.
8. Is it a number? The attribute keeps the page's text whatever it holds. A number that only changes how something is DRAWN follows the native rule (maintainer, 2026-11-30): the element draws the default, the property reports it, and the text is read leniently as the native element reads it (HTML's integer rules for whole pixels, `<meter>`'s float rules otherwise). A number that PLACES, MIXES or SHAPES something (a time, a gain, a fade, the mix, the tempo, `ppqn`, a tick, a MIDI value) is refused with a warning and keeps the previous value, so a typo moves nothing, and takes only text that is all a number, as `<input type=range>` does; `undefined` set from code is refused too, `null` is removal (maintainer: a fallback would move a clip to 0, and `bpm="12o"` read leniently is a tempo of 12). Both go through `utils/html-numbers.ts` (`drawnNumber`, `requestedNumber`, a pass-through `ATTRIBUTE_TEXT` converter so the setter sees `"abc"`, not `NaN`); a track's and a clip's rules are in `utils/number-specs.ts`, and every method that takes the same number (`addTrack`, `updateTrack`, `addClip`, `updateClip`) checks it with `withValidNumbers`; the table for consumers is `COMPONENTS.md`, "Number Attributes". Recipe and the Chromium tables: skill `web-component-design`, "Attributes".

## Key Patterns

- **Reparenting `<daw-editor>` keeps its arrangement** — `disconnectedCallback` cancels drags, disposes effects and the engine (which disposes the consumer's adapter; `_disposeEngine` stops an engine that was playing or paused first and sends one `daw-stop`, so `isPlaying` and `isPaused` are false after a move, as after the arrangement swap, which disposes an engine too) and sets `editor.adapter` to `null`, terminates the peak worker and the spectrogram controller. It keeps `_arrangement`, `_extras`, `_pending`, `_trackElements` and the peak data (`_peaksData`, `_clipBuffers`, the preview caches; the `.dat` fetch cache `_peaksCache` is cleared and its fetches are aborted), so the detached editor still draws its tracks, as a moved `<input>` keeps its value. The editor's connect finds its children's tracks (`_registerTrackElement`, from `_registerPresentChildren` and again from each child's event: pending, extras or entered) and enters nothing again; a `<daw-track>` the page removed while the editor was detached (the observer was off) has its track removed in `connectedCallback`, as the observer would have done. A fresh `editor.adapter` builds a new engine on the kept arrangement (one `adapter.setTracks`; a loaded source is not fetched again, a load in flight at the disconnect was aborted and starts again) and re-registers spectrogram audio. Work at a reconnect that needs the adapter's context (the `.dat` previews, checked against its rate) goes where the engine is built (the `adapter` setter's build branch, and `connectedCallback` for an adapter set while detached), not in `connectedCallback` alone: after a disconnect that disposed an engine the editor has no adapter until the page sets one.
- **The editor keeps no copy of the tracks** — rows, `editor.tracks`, the controls' mix and an export read `arrangement.getTracks()`, `getMixer()` and `recordingTrackIds` (`interactions/arrangement-view.ts`: `loadedTrack`, memoised per track object and mix; `mixOf`; `clipSeconds`). `_extras` holds only what the arrangement has no field for (kind, render mode, spectrogram config, the `src` shorthand, each taken clip's `peaks-src`); `_pending` holds a track's declaration until it enters (a `<daw-track>` is read at entry). A track an undo restores has no extras and takes the defaults (render mode from its kind); its effects chain does NOT survive (disposed at removal).
- **Event-driven track registration** — `<daw-track>` dispatches `daw-track-connected` (bubbling, composed); `<daw-editor>` registers it and queues it to enter the arrangement (`notes/tracks-and-loading.md`, "The arrangement loads the tracks"). Track removal uses MutationObserver (events from `disconnectedCallback` can't bubble since element is already detached). After each batch every registered `<daw-track>` the editor no longer contains leaves as well: the observer reads a removed node's descendants only when its callback runs, so a track taken out of a removed wrapper is in no record. Registration therefore takes only a `<daw-track>` the editor `contains()` (its light DOM): one in a shadow root inside the editor, or slotted into it, reaches it through the composed event and is refused with a warning, since `contains()` and the observer cannot see it. `<daw-annotation-track>` follows the same rules: `_onAnnotationTrackConnected` refuses one the editor does not contain, and `AnnotationController`'s removal observer also drops, after each batch, a registered annotation track the editor no longer contains. **The editor also registers the children already inside it when it connects** (`_registerPresentChildren`): an editor defined in a later task than its `<daw-track>` / `<daw-annotation-track>` children misses their events, sent while it was a plain element (`e2e/dawcore-editor-defined-late.spec.ts`). When the package entry runs after the markup is parsed (a module script; it defines `<daw-clip>` and `<daw-track>` before `<daw-editor>`), this is the path that registers the tracks, and their events find them registered. The same rule holds one level down: a track's entry reads only upgraded `<daw-clip>` children (`isUpgradedClip`, `interactions/element-links.ts`), and one not defined yet enters from its own event when it upgrades (read earlier, a plain clip would be taken for a MIDI clip with no source), with no undo step, like any clip the page appends. **What the page adds is not an undo step (maintainer, 2026-12-01):** a `<daw-track>` (at load or later), a `<daw-clip>` the page appends and `editor.addTrack()` / `addClip()` go in through the arrangement's `addTrack` / `addClip` with no step, so the editor keeps no mark of which arrivals were the page's and never clears the history; what the page removes is gone for good; a drop, `loadFiles()` and `loadMidi()` are one step per call (`_entryGroups`; `notes/tracks-and-loading.md`, "The history rule"). Only upgraded children are read: with markup set by `innerHTML`, Chromium connects the editor before its children upgrade, and they announce themselves when they do; both paths are idempotent.
- **A plain `<daw-editor>` is no editor** — a child or control that calls into its editor finds it with `hostEditorOf(el, method)` (`utils/host-editor.ts`), duck-typed on the method that call needs, so a call before the editor is defined behaves as with none (the "not defined yet" wording from `editorNotDefinedYet` / `missingEditorText`); an element that holds its editor (`<daw-keyboard-shortcuts>`, `<daw-annotation-list time-display="bars">`) waits with `whenEditorDefined`, as the track controls do. Never `closest('daw-editor') as X` followed by an unchecked method call. A property the editor needs before it is defined (`arrangement`, a plain accessor) is replayed in `connectedCallback` (`_replayPresetArrangement`), and a value its setter refuses is reported with `reportError()` (maintainer): replayed by Lit in the first update instead, a throw stops every later update.
- **Eager audio decode** — the arrangement fetches and decodes a track's audio as soon as it has entered (`adapter.audioContext.decodeAudioData`, which works while the context is suspended, before a gesture). Waveforms render without waiting for play.
- **The arrangement is made with the editor; the engine is built when the adapter arrives** — `_arrangement` (`createArrangement()`) exists from construction and survives a disconnect. `_buildEngine()` is synchronous and runs as soon as the editor is connected with an adapter (the adapter setter, or `connectedCallback`): `new EditorEngine({ adapter, arrangement: this._arrangement, sampleRate: adapter.audioContext.sampleRate, … })`, which attaches the adapter's context for decoding. A failure there is reported with `daw-error` (`operation: 'engine'`), not thrown from the setter. `sampleRate` is the adapter context's rate. `engine.init()` is deferred to the first `play()` (resumes the AudioContext, needs a user gesture).
- **A disconnect lets go of the adapter** — `disconnectedCallback` disposes the engine, which disposes the consumer's adapter, and sets `editor.adapter` to `null`: some adapters (NativePlayoutAdapter) leave the AudioContext open, and building on a disposed one wires tracks into a dead transport graph.
- **Immutable state updates** — All `@state()` Maps are replaced with `new Map(old).set(...)`, never mutated in place.
- **A method that forwards one call to the arrangement lets the arrangement check its arguments, first** — `reorderTrack(trackId, toIndex)` hands `toIndex` to `this._arrangement.reorderTrack` as given, and warns only after the call for an id that had not entered, so `editor.reorderTrack` and `editor.arrangement.reorderTrack` throw for the same calls. The editor has no rule of its own beside the arrangement's (no trunc, no clamp, no warning for an index). The fields of a config (`addTrack`, `updateClip`; COMPONENTS.md, "Number Attributes") are the other shape: a refused field is left out with a warning so the rest apply.
- **Plain JS element properties (non-`@property`) that feed a cache must be accessor pairs** that invalidate it on set, plus the standard upgrade-property dance in `connectedCallback` (a value assigned before element definition creates an own property that permanently shadows the accessors). Precedent: `<daw-keyboard-shortcuts>` remap properties. A writable accessor can instead be declared `@property({ attribute: false, noAccessor: true })` on its getter: Lit removes a value set before definition and sends it through the setter at the first update (`editor.selectedTrackId`, `trackControlStrings`).
- **Derived width, not stored state** — `_totalWidth` is a getter derived from `_duration`, `effectiveSampleRate`, and `samplesPerPixel`. Not a `@state()` property — avoids Lit update loops from setting state in `updated()`.
- **Never set a reactive `@state`/property synchronously inside `updated()`** — it schedules a second render and fires Lit's "scheduled an update after an update completed" warning. This is dev-mode-only and NOT caught by vitest/typecheck/lint — it surfaces only in a real-browser smoke. Fix: derive in `willUpdate()`, skip the reassignment when the value is unchanged, or gate the trigger to only inputs that change the derived value (e.g. `<daw-player>` recomputes peaks on `mono` but not `wave-height`, which only affects display height that render() reads directly).
- **Engine-derived render inputs need `requestUpdate()` on engine events** — values read off a non-reactive engine during `render()` (e.g. `<daw-player>`'s `_engine.duration` → ruler) freeze at their last-rendered value when only an engine event changes them. Peaks usually resolve before `loadedmetadata`, so without it the ruler renders `duration 0` forever. Any engine event handler whose data feeds `render()` must call `this.requestUpdate()`.
- **Error events** — `daw-clip-error` per clip and `daw-track-error` (`{ trackId, error }`) when every clip of a track failed, read from the arrangement's `sources` by `LoadAnnouncer` (and `daw-clip-error` for a clip the arrangement removed on arrival, from the change's `removedClips` entries with `cause: 'noAudioLeft'`, by `_reportRemovedClips`; a loading tail the editor's own take dropped is reported by `addRecordedClip` itself, and an app's own requested removal by nobody); the track stays, and `retryTrack(trackId)` loads it again. `daw-error` (`{ operation, error }`) for playback failures and an engine that could not be built (`operation: 'engine'`).
- **Playhead latency compensation lives in the engine** — `_startPlayhead()` animates from `engine.getAudibleTime()` (raw − `outputLatency` − `lookAhead` while playing, held at play-start during the pre-roll window; Safari reports ~15ms outputLatency vs Chrome's ~3ms, Tone adapters add 0.1s lookAhead).
- **`_stopPlayhead()` displays raw time, storage stays raw** — Resting playhead shows `_currentTime` exactly (compensation is a playing-time concept; a seeked/stopped/paused cursor displays the commanded position). `_currentTime` is never display-adjusted, so the next `play()` resumes from the correct scheduling position.
- **`@waveform-playlist/engine` is imported normally** — it is a required peer, and a lazy import would only keep it out of the editor's first chunk while leaving the editor with no owner for its tracks until the first decode. A framework-free helper both editors need still goes in core (`createMixerGesture`).
- **A Lit property set to the value it already holds fires no update** — an API that works by writing an element's property (`editor.updateTrack` for a track with a `<daw-track>`) drops a request once the engine's state has moved away from the element (after an Undo). Write the engine too (`_writeMixFields`).
- **Web worker peak generation** — `PeakPipeline` (in `workers/peakPipeline.ts`) generates `WaveformData` via inline Blob worker at the current `samplesPerPixel`, caches per `AudioBuffer` (WeakMap), extracts `PeakData` via `resample()`. Resampling only works to coarser (larger) scales — the cached base scale determines the finest renderable zoom. Per-channel peaks when `mono=false`; weighted-average mono merge when `mono=true`.

## CSS Theming

Custom properties on `<daw-editor>` or any ancestor, inherited through Shadow DOM:

- `--daw-wave-color` (default: `#c49a6c`)
- `--daw-playhead-color` (default: `#d08070`)
- `--daw-background` (default: `#1a1a2e`)
- `--daw-track-background` (default: `#16213e`)
- `--daw-ruler-color` / `--daw-ruler-background`; `--daw-ruler-minor-tick-color` (default: the ruler colour at 60 % opacity) and `--daw-ruler-minor-label-color` (default: the ruler colour at 75 %) for the minor ticks and labels
- `--daw-grid-highlight`, `--daw-grid-major-line`, `--daw-grid-minor-line` — `<daw-grid>`'s beat stripes and lines (drawn with `<daw-editor grid>`)
- `--daw-grid-selected-row-background` (default `rgba(99, 199, 95, 0.08)`, in the rule's `var()` fallback) — a selected (or reorder-dragged) row while the grid is drawn; `transparent` leaves the clips' tint only
- `--daw-controls-background` / `--daw-controls-text`
- `--daw-selection-color`, `--daw-clip-header-background`, `--daw-clip-header-text`
- `--daw-placeholder-clip-opacity` (default `0.5`) — the body of a clip whose audio is still loading (`.placeholder-body`, below the header, which keeps full opacity), drawn where its length is known (a box tinted with `--daw-wave-color`, its `.dat` peaks when they came); `--daw-clip-failed-color` (default `#e06c75`) — the dashed outline and tint of a clip whose audio failed
- `--daw-controls-width` (default `180px`) — track-controls column width
- `--daw-min-height` (default `200px`) — scroll-area min height for empty editor / drop zone

## Reactive Controllers

- `AnimationController` — Start/stop RAF loops, auto-cleanup on `hostDisconnected`. Used by `PlaybackAnimationController`.
- `ViewportController` — Scroll-aware visible range with overscan buffer (1.5x, core's `VIEWPORT_OVERSCAN`), core's `initialVisibleRange()` until the scroll area is measured (`attached` says when it is). Attached to `.scroll-area` via `scrollSelector`. See `notes/tracks-and-loading.md`, "Virtual Scrolling".
- `AudioResumeController` — One-shot AudioContext resume on first user gesture (`pointerdown`/`keydown`). Configurable target: host element (default), `'document'`, or CSS selector. Used by `<daw-editor eager-resume>`. Exported for standalone use.
- `ForcedColorsController` — follows core's `FORCED_COLORS_QUERY`; `active` is read in a draw, and a change calls `requestUpdate('forcedColors', previous)`, so an element that redraws on named changes lists `'forcedColors'` (`<daw-waveform>`'s `LAYOUT_PROPS`). `<daw-waveform>`, `<daw-piano-roll>` and `<daw-ruler>` draw their canvases in core's `FORCED_SYSTEM_COLORS` while it is active; `<daw-playhead>`, `<daw-selection>` and `<daw-grid>` (whose lines are elements) need no controller, an `@media ${unsafeCSS(FORCED_COLORS_QUERY)}` rule with `forced-color-adjust: none` gives their elements the system colour (the grid's minor lines a dashed border).
- `ScrollSyncController` — frozen-panes transform sync (`.ruler-content` x, `.controls-column` y) plus wheel forwarding from `.controls-viewport` and `.ruler-viewport` (both axes, deltaMode-aware, preventDefault only when the container actually moved). Re-queries targets per scroll event because conditional templates recreate them; `sync()` is called from the editor's `updated()`.

## Adapter Pluggability

- **`editor.adapter` required** — Set a `PlayoutAdapter` before use. No default adapter created. Without one, the `audioContext` getter and the engine build throw `noAdapterError()`, whose text gives the install command, the import and the `editor.adapter = …` line for each of the two adapters; `play()` catches it, warns and fires `daw-error` (`operation: 'play'`).
- **AudioContext from adapter** — `editor.audioContext` reads `adapter.audioContext`. No setter, no owned context. Adapter owns the AudioContext lifecycle.
- **No `transport` getter** — Consumers access transport-specific APIs on their own adapter reference (e.g., `adapter.transport.setMetronomeEnabled(true)` for `NativePlayoutAdapter`).
- **No `sample-rate` attribute** — Sample rate determined by adapter's AudioContext. `sampleRate` is a derived getter.
- **`editor.bpm` setter forwards to engine** — Calls `engine.setTempo(value)` when engine exists, UNLESS both tick callbacks are set (then display-only). `_buildEngine` calls `adapter.setTempo?.(this._bpm)` before creating the engine (same callback guard) so initial `setTracks()` enrichment uses the correct BPM.
- **`adapter.ppqn` drives engine** — `_buildEngine` copies a valid `adapter.ppqn` (core's `isValidPpqn`: a number, whole, from 1 to 2^53 - 1; not the attribute's text rule, which would take the string `"960"`) into the editor's `ppqn`, or warns and keeps its own, then passes `ppqn: this._ppqn` with the adapter; the engine uses a valid `adapter.ppqn` before its option, so editor and engine agree at build time. They keep agreeing: an engine cannot change its ppqn, so while one exists the `ppqn` setter refuses a value other than the engine's with a warning, and the editor keeps it (maintainer, 2026-12-07: the adapter's ppqn decides, no engine rebuild; `setPpqn?` is called only before the build). The property then reads the engine's ppqn and the attribute keeps the page's text, as for any refused data number. The meter gives way first (`_takeAdapterPpqn`): a `meterEntries` list the adapter's ppqn cannot use is cleared and a `timeSignature` becomes 4/4, each with a warning, so `_acceptPpqn` (the setter's checks, without marking the value as the page's) accepts the value. `_ppqnSetByPage` is the editor's one record that its ppqn is a value the page set: an accepted page set marks it, an accepted attribute removal clears it, a refused set changes nothing. A build that replaces that value with a different valid adapter ppqn warns and clears it (maintainer, 2026-12-07); a build that keeps it (an equal adapter ppqn, a `setPpqn` that takes it, an invalid adapter ppqn) leaves it, so a later build that replaces it warns. No translation layer.

## Ported Utilities

- The bar math of `<daw-waveform>` is core's `peakBars.ts` (`barStep`, `aggregatePeaks`, `scalePeakByGain`, `calculateBarRects`, `addBarToPath`), shared with ui-components' `Channel`; nothing of it is copied here. Every draw path (full, changed peaks, segments) takes its step from `barStep` (rounded up, at least 1), and `<daw-piano-roll>` draws its notes through `addBarToPath` (square corners where the canvas has no `roundRect`)
- `<daw-waveform>` rounded bars batch into one path per region draw (`_drawBarRects` with radius hoisted out of the loop) — don't reintroduce per-bar `beginPath`/`fill` in the 60fps dirty-redraw path
- The rulers are core's (`computeTimeTicks`, `computeMusicalTicks`), as in the React editor; nothing of them is copied here. `musical-tick-cache.ts` keeps the last `computeMusicalTicks` result, which `<daw-ruler>` and `<daw-grid>` share; `ruler-label-width.ts` is the label character width both pass (0.625 × the 0.7rem label font at the root font size), and both follow a change of that size with `RootFontSizeController` (over core's `observeRootFontSize`); core's `beatStripeRanges` computes `<daw-grid>`'s beat stripes for a range

## Typed Events

- **`DawEventMap`** in `src/events.ts` — all custom events with typed details. Use `new CustomEvent<DetailType>(...)` at dispatch sites.
- **`daw-track-removed`** (detail `{ trackId }`) — outbound removal notification, symmetric with `daw-track-ready`. Dispatched from `_onTrackRemoved` ONLY when `existed && this.isConnected`: capture `existed` (pending, extras or entered) at the TOP (the cleanup removes all three before the dispatch), and gate on `isConnected`, because an event from a detached editor cannot reach ancestors (reachable on a detached editor via `removeTrack`'s element-less branch). The MutationObserver calls `_onTrackRemoved` even for a `<daw-track>` removed before its deferred `daw-track-connected` ran (never registered) — exactly what the `existed` gate filters.
- **`daw-track-update`** (detail `DawTrackUpdateDetail`: `{ trackId, changed }`) — dispatched by `<daw-track>` after a property changes; `changed` names the properties of that Lit update. An outbound notification only: the live properties (mix, name) ask the editor directly from their setters; `_onTrackUpdate` reads only `renderMode`, `spectrogramConfig` and `src` (a `kind` change after entry is refused by the element).
- **No `daw-track-control` event.** The mix controls call `editor.updateTrack(trackId, partial, { gesture })` (the slider's `createMixerGesture()` id; mute and solo pass none) and follow the editor through an internal channel (`interactions/track-control-host.ts`), not an event. An app changes the mix with `updateTrack` and follows it with `editor.arrangement.subscribe`.
- **`LoadFilesResult`** — named return type for `loadFiles()`, exported from index.
- **No `daw-track-remove`, `daw-track-reorder` or `daw-track-reorder-grab` event.** `<daw-remove-track-button>`, `<daw-move-track-button>` and `<daw-track-grip>` (the strip's and the page's alike) are on the same internal channel as the mix controls: they call `editor.removeTrack` / `editor.reorderTrack`, and the grip hands its pointerdown to the editor's `_beginTrackReorder` (refused while the editor is disconnected or `trackReordering` is off), which calls `TrackReorderHandler.onGrab()` (refused for a row that measures no height). A grip that leaves or is relinked mid-drag calls `_cancelTrackReorderFrom(this)`. Nothing is dispatched for the editor to act on.
- **`PointerEngineContract`** in `interactions/pointer-handler.ts` — narrow engine interface (5 methods). `PointerHandlerHost._engine` uses this, not `EditorEngine` directly.
- Always dispatch `daw-track-select` event on both engine and no-engine paths.

## Sample Rate

- `sampleRate` is a derived getter: the adapter's `audioContext.sampleRate`; without an adapter (after a disconnect) the rate of an audio buffer a clip in the arrangement holds, else 48000 (decoded audio is at the context's rate, so the two agree).
- **Always use `effectiveSampleRate`** in internal calculations (it is `sampleRate`; kept as the one name the helpers read).
- `PointerHandlerHost` uses `effectiveSampleRate`, not `sampleRate`.

## File Drop

- **Always revoke blob URLs** — `URL.revokeObjectURL(blobUrl)` after decode succeeds or in the catch block.
- `_getOrderedTracks()` draws the rows in the arrangement's order; a dropped file enters at the end, so drops keep their drop order.

## Lit/TypeScript Requirements

General Lit mechanics (updates, controllers, moves and readiness, `closest()` across a shadow root, decorator placement, frame-driven tests) are in the project skill `web-component-design`, file `lit.md`. This section lists this package's own setup. One of them matters for any new controller that reads host state: `hostConnected()` runs before the first `willUpdate()` and render, so a controller that reads a value the host sets in `willUpdate()`, or its shadow DOM, defers with `requestAnimationFrame` (`lit.md`, "Controllers").

- `experimentalDecorators: true` and `useDefineForClassFields: false` in tsconfig — required for Lit's `@property` and `@customElement` decorators
- Light DOM elements override `createRenderRoot()` to return `this` (`<daw-clip>`, `<daw-transport>`, `<daw-keyboard-shortcuts>`). `<daw-annotation-track>` and `<daw-annotation>` do not: a shadow root with no slot and `:host { display: none }` keeps their text from drawing, where `this.style.display = 'none'` would write a `style` attribute onto the page's markup. Neither does `<daw-track>`: it renders `<slot name="controls">` in an open shadow root, and its children stay light-DOM children (`querySelectorAll('daw-clip')`, `closest('daw-track')` unchanged)
- `<daw-track>` defers `daw-track-connected` dispatch via `setTimeout(, 0)` so the editor's `connectedCallback` (which registers listeners) has time to run; an editor defined in a LATER task than that does not catch the event, and finds the track when it connects instead
