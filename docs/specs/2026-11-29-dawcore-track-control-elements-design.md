# dawcore track-control elements: design

Issues: #485 (individual control elements, part of epic #457), #910 (the strip's
controls have no accessible names), #808 (every string can be supplied by the
app). Supersedes PR #952, whose tests and e2e changes this work takes over.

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
- Mute and Solo expose their state (`aria-pressed`); sliders speak their
  readout (`aria-valuetext`).
- One public way to change the mix: `editor.updateTrack`.

## Non-goals

- `slot="controls"` on `<daw-track>` (#484): placing elements inside the
  editor's controls column stays the strip's job.
- A library-wide string catalogue (#808 decides its name and owner).
- The master volume slider (#467), `<daw-vu-meter>` (#472).
- Theming the strip's colours (#493).

## Anti-goals

- A second way to change the mix beside `updateTrack`, or a copy of the mix
  kept by an element.
- The library writing a page's attribute (`aria-label` moved off a host, a
  reflected value).
- A visible word an app cannot replace.

## Owner table

| State | Stored where (every place) | Who writes each place | Owner | How others change it |
| --- | --- | --- | --- | --- |
| A track's mix (volume, pan, muted, soloed) | the arrangement's mixer; for a track still waiting for the adapter, its declaration (`_pending` / the `<daw-track>` element) | `editor.updateTrack` (and the arrangement's own setters, undo, redo) | the arrangement (the declaration while pending, as today) | Elements call `editor.updateTrack`; they draw what `editor`'s existing read (`mixOf`) returns and keep no copy |
| Which track a take records onto | `arrangement.recordingTrackIds` | the editor's recording controller | the arrangement | Read only; the mute button is disabled while its track is in the set |
| A slider's gesture id | the element (one `createMixerGesture()` per slider) | the element | the element | Passed to `updateTrack({ gesture })` |
| The selected track | the engine's state when an engine exists (`_onEngineState` writes `editor._selectedTrackId` from it); `editor._selectedTrackId` alone without one | the editor's internal `_setSelectedTrackId` + `engine.selectTrack` (the timeline; today also `_onTrackControl`) | the engine (the editor without one) | The strip asks the editor through an internal host method; an app sets `editor.selectedTrackId` (new setter); the elements never write it |
| The strip's words | `editor.trackControlStrings` (the app's object) | the app | the app | The strip reads it at render and hands each word to its element |
| An element's visible word | the element's text content | the page (or the strip) | the page | — |
| An element's spoken name override | the element's `label` attribute / property | the page (or the strip) | the page | — |
| Which track an element controls | `for` attribute (a `<daw-track>` DOM id) or `trackId` + `editor` properties | the page (the strip sets the properties on its own elements) | the page | — |

No row has two places. The only new copy would be an element caching the mix:
it must not.

## Approaches considered (each chosen by the maintainer, 2026-11-29)

| Question | Chosen | Rejected, and why |
| --- | --- | --- |
| Order of work | Elements first; #910 is fixed inside them | Land #952's names first: a second change to the strip's markup soon after |
| Where elements can be used | Anywhere on the page | Strip-only parts: page use would wait for the `slot="controls"` layout design |
| How an element changes the mix | Calls `editor.updateTrack(trackId, partial, { gesture })` | Dispatching `daw-track-control` on the editor: a second public way to change the mix |
| Selection | The panel selects (the strip, on click or focus anywhere in it); elements do not; `editor.selectedTrackId` becomes writable so an app's own panel can select | Every element selects: a fader on a separate mixer panel would move the recording target. No setter: a page panel could not select at all |
| Linking | `for` = a `<daw-track>`'s DOM id; `trackId` + `editor` properties for a track without an element | `track-id` only: a page needs JavaScript even for tracks it declared |
| The built-in strip's words | A strings object on `<daw-editor>`; an element's own content overrides | Strip stays English until `slot="controls"` |
| Styling the inner pieces | CSS parts (`label`, `value`, `control`), forwarded by the strip and the editor | Custom properties: one variable per kind of styling |
| `daw-track-control` event | Removed | Kept as a notice: partial (misses Undo and API calls) and invisible to the editor from page controls |
| Spoken-name override | A `label` attribute / property | Forwarding the host's `aria-label`: the element would rewrite the page's attribute |
| Capitals | None on screen; an app adds them through `::part` | — |

Formatter on the editor (PR #952's `formatTrackControlLabel`) was rejected:
it reaches only the spoken names, so a translated app speaks one language and
shows another (Label in Name fails), and it covers four of the strip's words.

## The design

### The elements

| Element | Inner control | Visible word (content), English default | Readout |
| --- | --- | --- | --- |
| `<daw-mute-button>` | `<button aria-pressed>` | `M` | — |
| `<daw-solo-button>` | `<button aria-pressed>` | `S` | — |
| `<daw-volume-slider>` | `<input type="range" min="0" max="1" step="0.01">` | `Volume` | `formatValue(volume)`, default `${Math.round(volume * 100)}%` |
| `<daw-pan-slider>` | `<input type="range" min="-1" max="1" step="0.01">` | `Pan` | `formatValue(pan)`, default `C` / `L30` / `R30` |

- **Visible word:** the element's text content, slotted. Empty content draws
  the English default.
- **Spoken name:** the `label` attribute / property when set. Otherwise,
  with no content: the element's English name and the track name (`Volume,
  Kick`, `Mute, Kick`), so an empty page `<daw-mute-button>` is not "M, Kick";
  with content: `${content}, ${trackName}` (`Muet, Kick`). The word alone
  when the track has no name. (My call, after the builder check: the visible
  default "M" is not a name.) Built as a string and set as `aria-label` on the inner control:
  the track name is not text the element draws, so `aria-labelledby` cannot
  reach it (an element on the page and its track's name are in different
  trees). Because it is a string, a capital `text-transform` an app adds
  through `::part` does not reach the spoken name.
- **Readout:** a `formatValue` property (a function); its result is both the
  visible readout and the slider's `aria-valuetext`.
- **Toggle state:** `aria-pressed` on Mute and Solo follows the arrangement.
- **Mute during a take:** the mute button is disabled while
  `recordingTrackIds` holds its track (as the strip is today).
- **No track:** an element that resolves no track draws its controls disabled
  and shows `:state(unlinked)`. It does not warn while it waits: a mixer panel
  placed before the editor in the HTML connects before its `<daw-track>` is
  parsed. It warns once only when `for` names an element that exists and is
  not a `<daw-track>`. A `for` naming a `<daw-track>` that is in no
  `<daw-editor>` draws the track's declaration, disabled (nowhere to send a
  change). (My calls.)
- **Reserved markup:** an element with no `for` and no `trackId` inside a
  `<daw-track>` is left for `slot="controls"` (#484), where it will link to
  that track; outside any `<daw-track>`, a `<daw-volume-slider>` is left for
  the master slider (#467). Both are the unlinked state in this work. (My
  call: it keeps both future meanings open without building either.)
- **Parts:** `part="control"` (the inner `<button>` / `<input>`),
  `part="label"` (the slider's word; a button's word is its control's
  content), `part="value"` (the slider's readout).

### Linking

- `for="vox"` names `<daw-track id="vox">`. The element finds it with
  `getRootNode().getElementById(for)` (the same tree, as `<label for>`), and the
  editor from it (`closest('daw-editor')`). A `for` change re-links.
- For a track with no element: `trackId` and `editor` properties, set from
  JavaScript (`slider.trackId = await editor.addTrack(…)`;
  `slider.editor = editor`). When both `for` and `trackId` are set, `for`
  wins (one warning).
- The strip sets `trackId` and `editor` on its own elements.
- An element linked to a `<daw-track>` follows it by the element's `trackId`
  (a random UUID made with the element), so a move of the `<daw-track>` does
  not unlink it.

### Changing the mix

- `editor.updateTrack(trackId, partial, options?)` gains `options`:
  `{ gesture?: string }`. With `gesture`, the mixer fields of the calls that
  share it are one undo step (the arrangement's `MixerChangeOptions.gesture`,
  #843). A rename in the same call stays its own step. On a track still
  waiting for the adapter, the option changes nothing (a pending change is not
  an undo step).
- Each slider keeps one `createMixerGesture()` (core), attached to its range
  input while connected, exactly as the strip does today (#843: a pointer drag
  or one key press, a held key included, is one step; it ends on `change`,
  the key's `keyup` or `blur`).
- Mute and Solo call `updateTrack` without a gesture: each click is a step.

### Following the state

An element draws the mix the editor reads for its track (the arrangement's
mixer, or the declaration while pending), and redraws on:

- every arrangement change (Undo and Redo included);
- `editor.arrangement` being swapped (a handed-in arrangement, `null`);
- its track entering, leaving, or coming back with an Undo;
- `recordingTrackIds` changing;
- its track's name changing (the spoken name);
- a waiting track's declaration changing (an `updateTrack` from another
  element, which writes `_pending` or the `<daw-track>`'s properties, or the
  page changing a `<daw-track>` attribute before the adapter arrives): these
  do not reach `arrangement.subscribe`, so the internal channel carries them
  too. (My call.)

How the element subscribes is left to the builder (see below); the editor
has no public change event and this work adds none.

### The strip

- `<daw-track-controls>` renders the four elements, setting `trackId`,
  `editor`, their words and `label`s from `editor.trackControlStrings`.
- It selects its track on `pointerdown` and `focusin` anywhere inside it,
  through an internal host method on the editor that does what
  `_onTrackControl` does today (`_setSelectedTrackId`, `engine.selectTrack`,
  one `daw-track-select` from the editor).
- Its own buttons stay its own: remove, the reorder grip, move up, move down,
  and the track name.
- Layout: the two slider rows share one label column sized to the longer
  word, from 50px up to a 96px cap, the word cut with an ellipsis past it (the
  probe of 2026-11-29: English "Volume" gives a 71px column and 91px sliders,
  German "Lautstärke / Panorama" 94px). The labels lose `text-transform:
  uppercase`.
- `@container` compact modes keep hiding the pan slider, then the volume
  slider, at the same heights.
- `exportparts`: the strip forwards each element's parts with a control
  prefix (`volume-label`, `volume-value`, `volume-control`, `pan-…`,
  `mute-control`, `solo-control`), and the editor forwards the strip's with
  `track-controls-` before each (`daw-editor::part(track-controls-volume-label)`).

### The strings object

`editor.trackControlStrings` (a JS property, `Partial<DawTrackControlStrings>`;
English for every key left out). A new object is a new value: assigning a
changed object re-renders every strip; mutating it in place does not.

| Key | Type | English default |
| --- | --- | --- |
| `volume`, `pan` | `string` | `Volume`, `Pan` |
| `mute`, `solo` | `string` | `M`, `S` |
| `muteLabel`, `soloLabel` | `(trackName: string) => string` | `Mute, ${trackName}`, `Solo, ${trackName}` (the word alone without a name) |
| `volumeLabel`, `panLabel` | `(trackName: string) => string`, optional | none: the element builds `${word}, ${trackName}` |
| `formatVolume`, `formatPan` | `(value: number) => string` | `100%`; `C` / `L30` / `R30` |
| `untitled` | `string` | `Untitled` |
| `removeTrack`, `moveTrackUp`, `moveTrackDown`, `dragToReorder` | `(trackName: string) => string` | `Remove track ${trackName}` and so on |

The four strip buttons get the track name in their names too (two "Remove
track" buttons in one strip column are the 4.1.2 case the accessibility guide
names). Each button's `title` (its tooltip) is the same string as its name.

### Selecting a track from the page

`editor.selectedTrackId` becomes writable, as `select.selectedIndex` is:

- Setting an id that `editor.tracks` lists selects it the way the strip
  does: the editor's `_setSelectedTrackId`, `engine.selectTrack` when an
  engine exists, one `daw-track-select`.
- The id already selected: nothing, no event.
- `null`: clears the selection and fires no event (`DawTrackSelectDetail`
  has `trackId: string`; widening it would change what every listener
  receives). (My call.)
- An id `editor.tracks` does not list: refused, one warning, nothing changes.
- Not an undo step (selection is navigation, as in the spec's undo section).
- The getter keeps reading what the engine holds.

### Removed

- The `daw-track-control` event, `DawTrackControlDetail`, the editor's
  `_onTrackControl` listener, and the strip's per-control event dispatch. It
  is on `main` (dawcore 0.0.38): the changeset and the dawcore docs say what
  replaces it (`updateTrack` to change the mix; `editor.arrangement`'s
  `subscribe` to follow it).

## Element checklist (`packages/dawcore/CLAUDE.md`, "As close to the native DOM as possible")

For each element:

1. **Attributes hold:** `for` (declaration), `label` (declaration). Nothing
   else is an attribute.
2. **Properties return:** `trackId`, `editor`, `label`, `formatValue` as set.
   The drawn value is the track's live mix (entered), its declaration
   (pending), and the disabled state (no track, or the track left).
3. **Written back:** never. The element writes no attribute of its own host.
4. **Events:** none of its own. A change is a synchronous `updateTrack` call;
   the editor's existing events follow from it.
5. **Before connecting:** a property set before upgrade is replayed through
   the setters (Lit). Linking happens on connect.

## Lifecycle (each row to be run in Chromium before it is written as a doc claim)

| Situation | Behaviour |
| --- | --- |
| Element connected before its `<daw-track>` exists | Unlinked, no warning; links when the track appears (it watches for the id; the builder picks how) |
| `for` names an id that is not a `<daw-track>` | Unlinked, one warning |
| `for` names a `<daw-track>` in no `<daw-editor>` | Draws its declaration, disabled |
| Track not yet entered (no adapter) | Draws the declaration; a change goes to `updateTrack`, which changes what the track enters with |
| Track removed (page or `removeTrack`) | Disabled |
| Undo brings the track back | Enabled again, drawing the restored mix |
| `editor.arrangement` swapped to one without the track | Disabled; enabled again when swapped back |
| The `<daw-track>` moved (`moveBefore`, append) | Still linked (by `trackId`) |
| The element moved (`moveBefore`) | Re-resolves `for` in its new tree; the slider's gesture stays attached (`connectedMoveCallback`) |
| Editor disconnected (reparented) | Draws the kept arrangement's mix (the editor keeps it, #848); changes still go to `updateTrack` |
| Two elements for one track | Both follow; both write through `updateTrack`, also while the track waits for the adapter |
| A take records onto the track | Mute disabled, drawn muted (as today) |

## Doc surface (decided here, before the first review)

- `packages/dawcore/COMPONENTS.md`: a section per element; the editor's
  `trackControlStrings`, the writable `selectedTrackId` and `updateTrack`'s options; the strip's section (parts,
  selection, strings); the events table without `daw-track-control`.
- `packages/dawcore/README.md`: the elements, the strings, the removed event.
- `packages/dawcore/CLAUDE.md` and `notes/elements.md` ("Track Controls").
- `docs/specs/web-components-migration.md`: "Custom Controls & Event
  Bubbling" rewritten for linking by id and `updateTrack`; the element tables;
  the Phase 3 checklist; the `daw-track-control` mentions.
- `website/docs/llm-reference.md` and `website/static/llms.txt` (both mention
  `daw-track-control`).
- An example: a page mixer in `examples/dawcore-native` (the root README
  lists it).
- The changeset (`@dawcore/components`, patch; `@waveform-playlist/engine` if
  its types change).
- Issues: #485's body (done), #457 and #484 (what is left), #808 (a comment
  listing the strings, per the skill `translatable-strings`).

## Tests

- Unit (happy-dom): each element's linking, drawing, spoken name, override,
  `aria-pressed`, `aria-valuetext`, disabled states; `updateTrack`'s gesture
  (one step per drag, a rename its own step, a pending track unchanged); the
  `selectedTrackId` setter (select, the same id, `null`, an unknown id, with
  and without an engine); the strip's strings and selection; the removed event no longer fires.
- E2E (Chromium, the dawcore-native example): controls found by role and
  name on two tracks; a page-placed slider's drag is one undo step; the strip
  translated; keyboard focus (`dawcore-keyboard-focus.spec.ts`) and the
  mixer-undo spec, both taken from PR #952; `moveBefore` of an element.
- Each new regression test is mutation-checked (skill `mutation-testing`).

## Left to the builder

- How an element subscribes to the editor (an internal link host like
  `<daw-track>`'s `element-links.ts`, or another internal channel), as long as
  it covers every row of "Following the state" and adds no public event.
- How an element watches for a `for` target that appears later.
- File layout (one file per element, a shared base for the two sliders and
  the two buttons).
- Whether the shared label column is a CSS subgrid through the slider hosts,
  provided it holds in Chromium, Firefox and WebKit; otherwise another way
  that keeps both rows aligned.

## Credit

PR #952 by Ray W. (`@rayw-lab`) found the names, the e2e switch to
`getByRole` and the tests this work starts from; the squash commit carries a
`Co-authored-by` line for them.
