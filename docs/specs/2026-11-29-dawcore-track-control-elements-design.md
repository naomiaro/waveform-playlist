# dawcore track-control elements: design

Issues: #485 (individual control elements, part of epic #457), #910 (the strip's
controls have no accessible names), #808 (every string can be supplied by the
app). Supersedes PR #952, whose tests and e2e changes this work takes over.

Revised 2026-11-29 after a review (3 high, 9 medium, 12 low findings) and three
more decisions by the maintainer: the editor owns the selected track; a
nameless track keeps the stored name "Untitled"; page elements fall back to the
editor's strings before English.

## Intent

A screen-reader user cannot tell one track's volume slider from another's: the
sliders have no names, Mute and Solo are announced as "M" and "S" (#910). An app
cannot translate a word the strip draws (#808). And the spec's individual
control elements (#485) were never built, so a page cannot place a track's
controls where it wants them.

This work builds the four individual elements, makes the built-in strip out of
them, and gives every word the strip draws or speaks a way in from the app.

## Goals

- `<daw-mute-button>`, `<daw-solo-button>`, `<daw-volume-slider>`,
  `<daw-pan-slider>`: usable anywhere on the page, linked to a track by id.
- Every control has a spoken name that includes its track's name and contains
  the visible word (WCAG 2.5.3 Label in Name, 4.1.2 Name, Role, Value).
- Every word the built-in strip draws or speaks can be supplied by the app.
- Mute and Solo expose their state (`aria-pressed`); sliders speak their value
  in words (`aria-valuetext`).
- One public way to change the mix: `editor.updateTrack`.

## Non-goals

- `slot="controls"` on `<daw-track>` (#484): placing elements inside the
  editor's controls column stays the strip's job.
- A library-wide string catalogue (#808 decides its name and owner).
- The master volume slider (#467), `<daw-vu-meter>` (#472).
- Theming the strip's colours and a light-page palette (#493).
- Translating the stored default track name "Untitled" (an app names its
  tracks; see "Approaches").

## Anti-goals

- A second way to change the mix beside `updateTrack`, or a copy of the mix
  kept by an element.
- The library writing a page's attribute (`aria-label` moved off a host, a
  reflected value).
- A word the library draws or speaks that an app cannot replace.

## Owner table

| State | Stored where (every place) | Who writes each place | Owner | How others change it |
| --- | --- | --- | --- | --- |
| A track's mix (volume, pan, muted, soloed) | the arrangement's mixer; for a track still waiting for the adapter, its declaration (`_pending` / the `<daw-track>` element) | `editor.updateTrack` (and the arrangement's own setters, undo, redo) | the arrangement (the declaration while pending, as today) | Elements call `editor.updateTrack`; they draw what the editor's read (`_mixOf`) returns and keep no copy. The range input's own value is redrawn from it with Lit's `live()`, so a refused change does not stay on screen |
| Which track a take records onto | `arrangement.recordingTrackIds` | the editor's recording controller | the arrangement | Read only; Mute is disabled while its track is in the set |
| A slider's gesture id | the element (one `createMixerGesture()` per slider) | the element | the element | Passed to `updateTrack(…, { gesture })` |
| The selected track | `editor._selectedTrackId`; the engine's copy while an engine exists | the editor: the timeline, the strip (through the setter), the new setter; the editor hands it to each engine (`engine.selectTrack`) | **the editor** (maintainer, 2026-11-29) | `editor.selectedTrackId = id`. The engine holds what it was given, as the adapter does; a new engine is given the editor's id once the build has entered the waiting tracks. `_onEngineState` no longer copies the engine's value back. The editor clears the id by the engine's own rule, engine or not: when an arrangement delivery of type `remove`, `restore` or `update` leaves the id unlisted, and when a waiting track is removed; never on `setTracks` (maintainer, 2026-11-29, keeping the engine's exception at `EditorEngine.ts:683-688` and React's in `useSelectedTrack.ts`). Readers: the row highlight and a take's target read the editor (`daw-editor.ts:4796`, `recording-controller.ts:206`); split reads the engine's copy (`split-handler.ts:74`), which the hand-over keeps equal |
| The words | `editor.trackControlStrings` (the app's object); each element's own content, `label`, `formatValue`, `formatValueText` | the app / the page | the app / the page | The strip and every linked element read them at render; nothing writes them |
| Which track an element controls | `for` (a `<daw-track>` DOM id) or `trackId` + `editor` | the page (the strip sets the properties on its own elements) | the page | The element re-resolves its link from these (see "Linking"); a resolved (track, editor) pair is not trusted past the events that can change it |

The selected track had two owners before this work (the engine's state
overwrote the editor's on every build: a selection made before the adapter
arrived, or before a reparent, was lost without an event). It now has one.

## Approaches considered (each chosen by the maintainer, 2026-11-29)

| Question | Chosen | Rejected, and why |
| --- | --- | --- |
| Order of work | Elements first; #910 is fixed inside them | Land #952's names first: a second change to the strip's markup soon after |
| Where elements can be used | Anywhere on the page | Strip-only parts: page use would wait for the `slot="controls"` layout design |
| How an element changes the mix | Calls `editor.updateTrack(trackId, partial, { gesture })` | Dispatching `daw-track-control` on the editor: a second public way to change the mix |
| Selection | The panel selects (the strip, on click or focus anywhere in it, through the public setter); elements do not; `editor.selectedTrackId` becomes writable | Every element selects: a fader on a separate mixer panel would move the recording target. No setter: a page panel could not select at all |
| Who owns the selected track | The editor, handing it to each engine | The engine: a page could not preselect before the adapter, and a reparent loses it |
| Linking | `for` = a `<daw-track>`'s DOM id; `trackId` + `editor` properties for a track without an element | `track-id` only: a page needs JavaScript even for tracks it declared |
| The built-in strip's words | A strings object on `<daw-editor>` | Strip stays English until `slot="controls"` |
| A page element's words | Its own content / `label` / format functions, then its editor's `trackControlStrings`, then English (#808's order) | English after its own content: a translated app would set every element by hand |
| A nameless track | Keeps the stored name "Untitled" (as on `main`, and as React's `audioTrack()`); no `untitled` key | Storing `''`: `editor.tracks` and `trackEl.name` would change for stable users, and dawcore would differ from React |
| Styling the inner pieces | CSS parts (`label`, `value`, `control`), forwarded by the strip and the editor | Custom properties: one variable per kind of styling |
| `daw-track-control` event | Removed | Kept as a notice: partial (misses Undo and API calls) and invisible to the editor from page controls |
| Spoken-name override | A `label` attribute / property | Forwarding the host's `aria-label`: the element would rewrite the page's attribute |
| Capitals | None on screen; an app adds them through `::part` | — |

Formatter on the editor (PR #952's `formatTrackControlLabel`) was rejected:
it reaches only the spoken names, so a translated app speaks one language and
shows another (Label in Name fails), and it covers four of the strip's words.

## The design

### The elements

| Element | Inner control | Visible word, English default | Readout (visible) | Spoken value (`aria-valuetext`) |
| --- | --- | --- | --- | --- |
| `<daw-mute-button>` | `<button aria-pressed>` | `M` | — | — |
| `<daw-solo-button>` | `<button aria-pressed>` | `S` | — | — |
| `<daw-volume-slider>` | `<input type="range" min="0" max="1" step="0.01">` | `Volume` | `${Math.round(v * 100)}%` | the same |
| `<daw-pan-slider>` | `<input type="range" min="-1" max="1" step="0.01">` | `Pan` | `C` / `L30` / `R30` | `Centre` / `Left 30` / `Right 30` |

**Where each word comes from, in order** (#808's order: the control's own,
then the app's catalogue, then English):

1. the element's own: its text content (the visible word), `label` (the
   spoken name), `formatValue` (the readout), `formatValueText` (the spoken
   value);
2. its editor's `trackControlStrings` (the matching key, below);
3. English.

- **Visible word:** the element's text content, trimmed; content that is only
   whitespace counts as none (the element draws the word itself rather than
   relying on the slot's fallback, which whitespace nodes suppress). The
   element follows later changes to its content, a text node's data included
   (a `MutationObserver` on the host for `childList`, `characterData`,
   `subtree`): a framework that switches language by rewriting a text node
   fires no `slotchange`.
- **Spoken name**, set as `aria-label` on the inner control:
  1. `label`, when set;
  2. else, when the element has content: `${content}, ${trackName}`;
  3. else the editor's `muteLabel` / `soloLabel` / `volumeLabel` /
     `panLabel` (a function of the track name), when the app supplied it (one
     that throws is warned once and the order goes on to step 4);
  4. else, when the app supplied the visible word (`mute`, `volume`, …) in
     `trackControlStrings`: `${thatWord}, ${trackName}`, so `{ mute: 'Stumm' }`
     alone speaks "Stumm, Kick", never "Mute, Kick";
  5. else English: `Mute, Kick`, `Solo, Kick`, `Volume, Kick`, `Pan, Kick`
     (an empty page `<daw-mute-button>` is not "M, Kick").

  With an empty track name (a `<daw-track>` in no editor, with no `name`),
  each form is the word alone. Built as a string: the track name is not text
  the element draws, so `aria-labelledby` cannot reach it (an element on the
  page and its track's name are in different trees). Because it is a string,
  a `text-transform` an app adds through `::part` does not reach it. A
  `label` is a static string: a page that sets one rewrites it when the track
  is renamed (documented).
- **Tooltip:** Mute's and Solo's inner `<button>` has `title` equal to its
  spoken name (the single letter needs one for sighted users). Whether Chrome
  then also exposes it as the description is checked in Chromium (the PR #952
  probe saw `desc` equal to `name`); if it does, keep it and say so in the
  docs.
- **Readout and spoken value:** `formatValue(value)` is the visible readout;
  `formatValueText(value)` is `aria-valuetext`. Each is resolved by the order
  above, with one rule tying them: at the level where a readout formatter is
  supplied (the element's `formatValue`, or the editor's `formatVolume` /
  `formatPan`) and its text formatter is not, the spoken value is that
  readout, so an app's "-6 dB" is never spoken as "50%". Only English pairs
  the pan abbreviation with words (`L30` shown, `Left 30` spoken: an
  abbreviation is read as letters).
- **Toggle state:** `aria-pressed` on Mute and Solo follows the arrangement.
  The host carries the custom state `pressed` (`:state(pressed)`), so a page
  can style a pressed button (`::part(control)` cannot be combined with an
  attribute selector).
- **Mute during a take:** Mute is disabled while `recordingTrackIds` holds its
  track (as the strip is today).
- **No track:** an element that resolves no track draws its controls disabled
  and carries `:state(unlinked)`. It does not warn while it waits: a mixer
  panel placed before the editor in the HTML connects before its `<daw-track>`
  is parsed, and before `<daw-editor>` / `<daw-track>` are defined. It warns
  once only when `for` names an element that exists, is defined, and is not a
  `<daw-track>`. A `for` naming a `<daw-track>` that is in no `<daw-editor>`
  draws the track's declaration, disabled, and links when the track is put
  into an editor. A linked element also listens for `daw-track-update` on its
  `<daw-track>`, so a declaration change redraws it with or without an editor
  (also on a detached editor, whose own listeners are aborted).
- **Reserved markup:** an element with no `for` and no `trackId` inside a
  `<daw-track>` is left for `slot="controls"` (#484), where it will link to
  that track; outside any `<daw-track>`, a `<daw-volume-slider>` is left for
  the master slider (#467). Both are the unlinked state in this work.
- **Parts:** `part="control"` (the inner `<button>` / `<input>`),
  `part="label"` (the slider's word; a button's word is its control's
  content), `part="value"` (the slider's readout).
- **Focus:** the shadow root uses `delegatesFocus: true` (maintainer,
  2026-11-29), so `host.focus()` focuses the inner control, and a click on any
  part of the element that is not itself focusable (the word, the readout,
  padding) focuses it too, as a click on a native `<label>` focuses its
  control. A focused slider keeps every key (`COMPONENTS.md`, "Focused
  controls keep their keys"): after a click on the word, Space and Undo go to the slider
  until focus moves. Today a click on the strip's "Vol" focuses nothing.
- **Colours:** the elements use the strip's `--daw-controls-*` variables with
  the strip's current fallbacks. The strip's hard-coded `rgba(255,255,255,…)`
  tracks and the label contrast (1.97:1, `packages/dawcore/CLAUDE.md`) are
  #493's; on a light page the elements inherit that problem, and the docs say
  so.

### Linking

- `for="vox"` names `<daw-track id="vox">`, found in the element's own tree
  (`getRootNode()`; a detached subtree's root has no `getElementById`, and a
  `for` set while disconnected waits for the connect). The editor is the
  track's `closest('daw-editor')`.
- For a track with no element: `trackId` and `editor` properties, set from
  JavaScript (`slider.trackId = await editor.addTrack(…)`;
  `slider.editor = editor`). When both `for` and `trackId` are set, `for`
  wins (one warning).
- The strip sets `trackId` and `editor` on its own elements.
- **The link is re-resolved, not stored.** The element resolves again on:
  connect and `connectedMoveCallback`; a change of `for`, `trackId` or
  `editor`; an element with that id added to or removed from its tree, or an
  `id` attribute changing there; `customElements.whenDefined('daw-editor')`
  and `('daw-track')` when either was found not yet upgraded (the
  benefit-of-the-doubt rule of `notes/elements.md`, "Transport capability
  detection": no warning, no conclusion); its linked `<daw-track>` being
  moved into, out of or between editors. So a `<daw-track>` replaced by a new
  one with the same id (a framework re-render) is followed, as `<label for>`
  follows it.
- A linked `<daw-track>` that only moves within its editor keeps its
  `trackId` (a random UUID made with the element), so the link holds.

### Changing the mix

- `editor.updateTrack(trackId, partial, options?)` gains `options`:
  `{ gesture?: string }`. With `gesture`, the mixer fields of the calls that
  share it are one undo step (the arrangement's `MixerChangeOptions.gesture`,
  #843). A rename in the same call stays its own step, written after the mix
  (one Undo takes back the rename first). On a track still waiting for the
  adapter, the option changes nothing (a pending change is not an undo step).
- Each slider keeps one `createMixerGesture()` (core), attached to its range
  input while connected, as the strip does today (#843: a pointer drag or one
  key press, a held key included, is one step; it ends on `change`, the key's
  `keyup` or `blur`).
- Mute and Solo call `updateTrack` without a gesture: each click is a step.
- A change on a track waiting for the adapter now reaches its declaration
  (today the strip's change is dropped there: `_onTrackControl` is gated on
  `_isEntered`).

### Following the state

The editor notifies its linked elements from the owners, not from its own
render (on a detached editor there is no engine, and the editor does not
re-render on an arrangement change: `daw-editor.ts:598-604`):

- every `arrangement.subscribe` delivery (mix, Undo, Redo, entry, removal,
  rename, `recordingTrackIds`);
- `editor.arrangement` being swapped (a handed-in arrangement, `null`);
- a waiting track's declaration changing (`_updatePendingTrack`, and a
  `<daw-track>`'s declared properties or attributes before the adapter
  arrives), which no arrangement delivery carries;
- a new `trackControlStrings` object being assigned.

How the editor carries this to the elements is left to the builder; the
editor has no public change event and this work adds none. An element
subscribes while connected and linked, and unsubscribes on disconnect and on
every re-link (one subscription at a time: a test counts them).

### The strip

- `<daw-track-controls>` renders the four elements, setting `trackId` and
  `editor`, and passes no content to any of them: their words come from the
  editor's strings like any linked element's (Mute shows `mute`, default `M`,
  and speaks by the spoken-name order: `muteLabel`, else `Mute, Kick`).
- It selects its track on `pointerdown` and `focusin` anywhere inside it,
  through `editor.selectedTrackId = trackId` (one `daw-track-select`, fired by
  the editor; nothing when already selected). This now also happens on the
  remove, grip and move buttons and on Tab, where today only a mix change
  selected (listed in the changeset).
- Its own buttons stay its own: remove, the reorder grip, move up, move down,
  and the track name. Their symbols (`×`, `⠿`, `▲`, `▼`) are icons, each
  wrapped in a `<span aria-hidden="true">`, not words; the buttons' names and tooltips come from the
  strings. The name span shows the track's stored name.
- Layout: the strip is a grid of two columns, `minmax(50px, max-content)` and
  `minmax(0, 1fr)`. Each slider's shadow tree has two cells: the label cell
  (word and readout, as `.slider-label` today) and the input. A slider host is
  `display: flex` by default (on a page); the strip's own stylesheet makes its
  two slider hosts `display: grid; grid-template-columns: subgrid;
  grid-column: 1 / -1`, so both rows share the label column. The label cell
  is capped at 96px with an ellipsis on the word. Measured on 2026-11-29 with
  a prototype: English "Volume" gives a 71px column and 91px sliders, German
  "Lautstärke / Panorama" 94px. The labels lose `text-transform: uppercase`.
- `@container` compact modes keep hiding the pan slider, then the volume
  slider, at the same heights.
- `exportparts`: the strip forwards each element's parts with a control
  prefix (`volume-label`, `volume-value`, `volume-control`, `pan-…`,
  `mute-control`, `solo-control`), and the editor forwards the strip's with
  `track-controls-` before each (`daw-editor::part(track-controls-volume-label)`).
- Props removed from the strip: `volume`, `pan`, `muted`, `soloed`,
  `recording` (it no longer draws the mix itself). A strip used on its own
  with those props (`daw-track-controls.ts:197-199` acknowledges that use)
  stops working; listed in the changeset.

### The strings object

`editor.trackControlStrings` (a JS property, `Partial<DawTrackControlStrings>`;
English for every key left out). A new object is a new value: assigning one
redraws every strip and linked element; mutating it in place does not. A
function that throws falls back to its English default with one warning.

| Key | Type | English default |
| --- | --- | --- |
| `volume`, `pan` | `string` | `Volume`, `Pan` |
| `mute`, `solo` | `string` | `M`, `S` |
| `muteLabel`, `soloLabel`, `volumeLabel`, `panLabel` | `(trackName: string) => string`, optional | none: the spoken-name order above |
| `formatVolume`, `formatPan` | `(value: number) => string` | `100%`; `C` / `L30` / `R30` |
| `formatVolumeText`, `formatPanText` | `(value: number) => string` | `100%`; `Centre` / `Left 30` / `Right 30` |
| `removeTrack`, `moveTrackUp`, `moveTrackDown`, `dragToReorder` | `(trackName: string) => string` | `Remove track ${trackName}`, `Move track up ${trackName}`, `Move track down ${trackName}`, `Drag to reorder track ${trackName}` |

The four strip buttons get the track name in their names (two "Remove track"
buttons in one strip column are the 4.1.2 case the accessibility guide
names). Each button's `title` is the same string as its name.

### Selecting a track

`editor.selectedTrackId` becomes writable, as `select.selectedIndex` is, and
the editor owns the value:

- Setting an id that `editor.tracks` lists: the editor stores it, gives it to
  the engine when there is one (`engine.selectTrack`), and fires one
  `daw-track-select`.
- The id already selected: nothing, no event.
- `null`: clears it and fires no event (`DawTrackSelectDetail` has
  `trackId: string`; widening it would change what every listener receives).
- An id `editor.tracks` does not list: refused, one warning, nothing changes.
- Not an undo step (selection is navigation, as in the spec's undo section).
- A new engine (an adapter set, a reparent, an arrangement swap) is given the
  editor's id after the build has entered the waiting tracks
  (`_flushTrackEntries`, the last step of `_buildEngine`), when `editor.tracks`
  lists it; otherwise the editor clears it. A waiting track selected while an
  engine exists is handed to the engine again when it enters (the engine's
  copy can be cleared by a delivery before then, and split reads that copy). `_onEngineState` stops writing `_selectedTrackId`. The
  timeline's own selection (`pointer-handler.ts:405`, "will be lost when
  engine builds") goes through the same path.
- The editor clears the id by the engine's rule, with or without an engine:
  after an arrangement delivery of type `remove`, `restore` or `update` that
  leaves the id unlisted (a removal; an Undo, Redo or abort that takes the
  track away; a new id), and in `_onTrackRemoved` for a waiting track (which
  no delivery reports). Not on `setTracks` (maintainer, 2026-11-29): a host
  may empty the tracks and add them again, as the engine's comment says
  (`EditorEngine.ts:683-688`) and React's `useSelectedTrack` does. An id kept
  across `setTracks` is drawn selected again once the list has its track.
  An `editor.arrangement` swap clears an id the newly played arrangement does
  not list, in the swap itself, with or without an engine (so
  after a swap `selectedTrackId` names no track the new arrangement lacks). No
  event fires for the clear.

### Removed

- The `daw-track-control` event, `DawTrackControlDetail`, the editor's
  `_onTrackControl` listener, and the strip's per-control event dispatch. It
  is on `main` (dawcore 0.0.38, without `gesture`): the new changeset says
  what replaces it (`updateTrack` to change the mix; `editor.arrangement`'s
  `subscribe` to follow it). The pending changeset
  `.changeset/mixer-undo-dawcore.md` (lines 10-11: the event's `gesture` field
  and the strip's `recording` property) is corrected, since both were added on
  `dev` and are now removed (root `CLAUDE.md`: API on `dev` only is a
  correction of its pending changeset).

## Element checklist (`packages/dawcore/CLAUDE.md`, "As close to the native DOM as possible")

For each element:

1. **Attributes hold:** `for` (declaration), `label` (declaration). Nothing
   else is an attribute.
2. **Properties return:** `trackId`, `editor`, `label`, `formatValue`,
   `formatValueText` as set. The drawn value is the track's live mix
   (entered), its declaration (pending, or a track in no editor), and the
   disabled, `unlinked` state (no track, or the track left).
3. **Written back:** never. The element writes no attribute of its own host.
4. **Events:** none of its own. A change is a synchronous `updateTrack` call;
   the editor's events follow from it. The inner control's composed `input`
   and `click` reach the page retargeted to the host; `change` (not composed)
   does not. The host has no `value` or `pressed` property; a page reads the
   mix from `editor.tracks` or the arrangement.
5. **Before connecting:** a property set before upgrade is replayed through
   the setters (Lit). Linking happens on connect; a property set while
   disconnected does not throw.

## Lifecycle (each row run in Chromium before it is written as a doc claim)

Run on 2026-11-29 in Chromium (Playwright, the dawcore-native example server, MIDI tracks): every row behaved as written; the last two are what was observed.

| Situation | Behaviour |
| --- | --- |
| Element connected before its `<daw-track>` exists | Unlinked, no warning; links when the track appears |
| Element upgraded before `<daw-editor>` / `<daw-track>` are defined | No conclusion, no warning; links after `whenDefined` |
| `for` names a defined element that is not a `<daw-track>` | Unlinked, one warning |
| `for` names a `<daw-track>` in no `<daw-editor>` | Draws its declaration, disabled; links when the track is put into an editor |
| The `<daw-track>` replaced by a new one with the same id | Follows the new one |
| The `<daw-track>` moved to another editor | Follows it there |
| The `id` of the linked `<daw-track>` changed | Unlinked (or linked to the element that now has the id) |
| `editor` property set to a `<daw-editor>` not yet upgraded | Links after `whenDefined` |
| Track not yet entered (no adapter) | Draws the declaration; a change goes to `updateTrack`, which changes what the track enters with |
| Track removed (page or `removeTrack`) | Disabled, `unlinked` |
| Undo brings the track back | Enabled again, drawing the restored mix |
| `editor.arrangement` swapped to one without the track | Disabled; enabled again when swapped back |
| The `<daw-track>` moved within its editor (`moveBefore`, append) | Still linked |
| The element moved (`moveBefore`) | Re-resolves `for` in its new tree; the slider's gesture stays attached |
| Editor disconnected (reparented) | Draws the kept arrangement's mix; a change through one element is drawn by another |
| Two elements for one track | Both follow; both write through `updateTrack`, also while the track waits for the adapter |
| A take records onto the track | Mute disabled, drawn muted (as today) |
| A focused control becomes disabled (Undo removes its track) | Focus leaves it: `document.activeElement` is `<body>` (Chromium) |
| `pointerdown` on a disabled Mute inside the strip | The strip still selects its track: the pointerdown reaches the strip (Chromium, a real click) |

## Doc surface (decided here, before the first review)

- `packages/dawcore/COMPONENTS.md`: a section per element; the editor's
  `trackControlStrings`, the writable `selectedTrackId` and `updateTrack`'s
  options; the strip's section (parts, selection, strings, removed props);
  the events table without `daw-track-control`.
- `packages/dawcore/README.md`: the elements, the strings, the removed event.
- `packages/dawcore/CLAUDE.md` (the Typed Events bullet; lines 85 and 87,
  which name `.slider-label-name` and the compact thresholds) and
  `notes/elements.md` ("Track Controls"; its `_mixOf` sentence is stale: it
  reads the arrangement).
- `docs/specs/web-components-migration.md`: "Custom Controls & Event
  Bubbling" rewritten for linking by id and `updateTrack`; "Element
  Lifecycle" (the new elements' rows); the Accessibility section (its "Track
  Vocals volume" and `aria-valuenow` lines); the master-slider mentions
  inside `<daw-transport>` (around lines 721 and 744); the element tables; the
  Phase 3 checklist; every `daw-track-control` mention.
- `PROJECT_STRUCTURE.md` (the four elements and their files; edited by hand).
- `website/docs/llm-reference.md` and `website/static/llms.txt`.
- An example: `examples/dawcore-native/mixer.html`, linked from that
  example's `index.html` and listed in the root README.
- The new changeset and the corrected `.changeset/mixer-undo-dawcore.md`.
- Issues, asked first: #485's body, #457 and #484 (what is left), #808 (a
  comment listing the strings, per the skill `translatable-strings`).

## Consumer-visible changes the changeset lists

New: the four elements; `trackControlStrings`; the writable `selectedTrackId`;
`updateTrack`'s `options`. Changed: the strip's words (`Vol` → `Volume`, no
capitals), its wider label column and narrower sliders; spoken names (`M` →
`Mute, <name>`, `S` → `Solo, <name>`, unnamed sliders → `Volume, <name>`,
`Remove track` → `Remove track <name>` and the other strip buttons); the
`title` of Mute and Solo (`Mute` → `Mute, <name>`); `daw-track-select` on
pointerdown or focus anywhere in a strip; a click on a control's word or
readout focuses the control (Space and Undo then go to it); a selection made before the adapter
or before a reparent is kept; a strip change on a track waiting for the
adapter now reaches its declaration (it was dropped). Removed: `daw-track-control`,
`DawTrackControlDetail`, the strip's `volume` / `pan` / `muted` / `soloed` /
`recording` props.

## Tests

- Unit (happy-dom): each element's linking (every resolution trigger), drawing,
  word order (own → editor → English), spoken name (each step of the order),
  `aria-pressed`, `:state(pressed)`, `aria-valuetext`, disabled states, a
  content text change, whitespace content, one subscription at a time and none
  after disconnect; the channel on a detached editor (a change through one
  element drawn by another); `updateTrack`'s gesture (one step per drag; a
  rename its own step, undone first; a pending track unchanged); the
  `selectedTrackId` setter (select, the same id, `null`, an unknown id, with
  and without an engine, kept across a new engine, cleared when its track
  leaves without an engine); the strip's strings and selection; the removed
  event no longer fires.
- E2E (Chromium, the dawcore-native example): controls found by role and
  name on two tracks; a page-placed slider's drag is one undo step; the strip
  translated and a page element following the editor's strings; keyboard
  focus and the mixer-undo spec, both taken from PR #952; `moveBefore` of an
  element; the panel placed before the editor in the HTML;
  `daw-editor::part(track-controls-volume-label)` styling applied.
- The layout in Chromium, WebKit, and Firefox when Playwright's Firefox
  launches here (skill `e2e-playwright`: it needs `@playwright/test` >= 1.65;
  the repository has `^1.65.0`). Playwright's WebKit loads no tracks from
  audio files on `<daw-editor>` pages (same skill): the WebKit check uses
  tracks from `addTrack({ midi })`.
- The whole e2e suite (`pnpm test`) before the PR.
- Each new regression test is mutation-checked (skill `mutation-testing`).

## Left to the builder

- How the editor carries notifications to its elements (an internal link host
  like `element-links.ts`, a listener set), as long as it covers every source
  in "Following the state" and adds no public event.
- How elements watch their tree for a `for` target (one shared observer per
  root is preferred to one per element).
- File layout (one file per element, a shared base for the two sliders and
  the two buttons).
- If subgrid does not hold in a browser, another way that keeps both rows
  aligned.

## Credit

PR #952 by Ray W. (`@rayw-lab`) found the names, the e2e switch to
`getByRole` and the tests this work starts from; the squash commit carries a
`Co-authored-by` line for them.
