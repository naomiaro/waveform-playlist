# Custom track-controls rows: the strip's last parts as elements, and `slot="controls"` on `<daw-track>` (#484)

Status: maintainer's answers in (2026-11-29). Issue #484, epic #457.

## Maintainer's decisions (2026-11-29)

1. **hidden**: a `<daw-track>` with controls content and no row (waiting, detached, an editor with no adapter) is assigned to no slot: not drawn, not focusable.
2. **remove**: `daw-track-remove`, `daw-track-reorder` and `daw-track-reorder-grab` are removed (types in `events.ts`, the editor's listeners, the docs), with an upgrade note: call `editor.removeTrack` / `editor.reorderTrack`, or use the new elements.
3. **string**: a new optional `untitledTrack` word in `DawTrackControlStrings` (default `'Untitled'`, guarded like the other words) is what every element draws and speaks for an empty name, the strip included (replaces `daw-track-controls.ts:259`'s literal and the editor's `?? 'Untitled'` at the strip binding). The stored `'Untitled'` name of a track declared without one stays (non-goal).
4. **cross**: nesting finds the nearest `<daw-track>` walking up through shadow roots (`parentNode`, and a `ShadowRoot`'s `host`), stopping at a `<daw-editor>` (the strip's elements, in the editor's shadow tree, link by `trackId` anyway).
5. **disabled**: with `track-reordering` off, `<daw-track-grip>` and `<daw-move-track-button>` are drawn and disabled. The strip still does not render them then.

## Intent

A page can replace a track's whole row in `<daw-editor>`'s frozen controls column with its own markup, written inside the `<daw-track>`:

```html
<daw-editor id="ed" track-reordering>
  <daw-track id="vox" src="vocals.mp3" name="Vocals">
    <div slot="controls" class="my-row">
      <daw-track-grip></daw-track-grip>
      <daw-track-name></daw-track-name>
      <daw-mute-button></daw-mute-button>
      <daw-volume-slider></daw-volume-slider>
      <button class="fx">FX</button>
    </div>
  </daw-track>
</daw-editor>
```

The maintainer wants a **full replacement** of the row (name, remove, reorder included), and chose (2026-11-29) to keep `<daw-track-controls>` as the default and turn its remaining parts into elements, so a custom row is built from the same parts as the default one.

Native precedents: `<video controls>` (a default UI, and a custom one built from the same API), the customizable `<select>` (a default picker, a supplied button), `<label>` (a control nested in it is associated with it; `for` wins), `<summary>` in `<details>` (one child put in a place of the parent's own rendering).

## Goals

1. Four new elements, the strip's remaining parts: `<daw-track-name>`, `<daw-remove-track-button>`, `<daw-move-track-button direction="up|down">`, `<daw-track-grip>`. They link like the four mix elements of #966 (`for`, `trackId` + `editor`, and in PR 2 nesting), work anywhere on the page, and take their words from `editor.trackControlStrings`.
2. `<daw-track-controls>` is made of the eight elements and nothing else (plus layout and the selection listener it has today). What it draws and does is unchanged.
3. `slot="controls"` content in a `<daw-track>` replaces that track's strip in the controls column. A track with no such content keeps the strip. Element-less tracks (`addTrack`, a file drop) always have the strip.
4. A control element with no `for` and no `trackId` inside a `<daw-track>` links to that track (#966 reserved this case).
5. A custom row behaves like a strip row in the editor: its height is the track's height, it selects its track on pointerdown or focus, and it shifts during another track's reorder drag.

## Non-goals

- Theming the strip on light pages (#493).
- Custom rows for element-less tracks (there is no element to hold the markup; the app can use `for`/`trackId` elements anywhere on the page instead).
- Editable track names. `<daw-track-name>` draws the name; renaming stays `trackEl.name = …` / `editor.updateTrack(id, { name })`.
- The `'Untitled'` STORED as the name of a track declared without one (`daw-editor.ts` 1620, 3036, 3823, 3992): data in the arrangement. The word the strip DRAWS for an empty name (`daw-track-controls.ts:259`, `daw-editor.ts:5049`) is in scope: decision 3.

## Anti-goals

- The library writes no attribute on a page element and moves no page element (#848). That rules out moving the `slot="controls"` content into the editor, and writing a `slot=` attribute on the `<daw-track>`.
- No second copy of anything a control draws: the name, the index and the reorder flag are read from the editor at render, as the mix is (#966).

## Owner table

| State | Stored where | Who writes it | Owner | How others change it |
| --- | --- | --- | --- | --- |
| Track name | arrangement track `name` | `updateTrack`, `trackEl.name` setter, Undo/Redo | arrangement | `editor.updateTrack(id, { name })` |
| Track order / index | arrangement order | `reorderTrack`, Undo/Redo | arrangement | `editor.reorderTrack(id, index)` |
| Reordering allowed | `<daw-editor track-reordering>` (`trackReordering`) | the page | the page's attribute | the page sets it |
| Whether a track has a custom row | the page's DOM (`slot="controls"` children of a `<daw-track>`) | the page | the page's DOM | the page adds or removes children; the editor learns of it from the `<daw-track>`'s `slotchange` and derives at render |
| Which slot the `<daw-track>` is assigned to | the editor's shadow DOM (`HTMLSlotElement.assign`) | the editor, from the above at render | derived (not a second owner: never written back) | n/a |
| Selected track | `editor._selectedTrackId` | `editor.selectedTrackId` setter | editor | the setter |

No row has two places.

## Approaches (decided)

- **a) Keep the strip as the default composition; its last four parts become elements** — chosen. A custom row can reuse every part, the drag grip included (today a page cannot start a reorder drag: it goes through `daw-track-reorder-grab` and the editor's `TrackReorderHandler`).
- b) Remove `<daw-track-controls>`; the editor renders the elements directly. Rejected: element-less tracks still need a default row, so the layout moves into the 5,300-line editor and nothing gets simpler for a page.
- c) Only the slot. Rejected: a full replacement would rebuild name/remove/move from the API and could not have a drag grip.

## How a slot can work here (the constraint)

A browser slots only a shadow host's direct children. `slot="controls"` content is a grandchild of `<daw-editor>`, and `<daw-track>` has no shadow root (`createRenderRoot() { return this; }`). With no element moved and no attribute written, the one way is:

- `<daw-track>` gets a shadow root (named assignment) whose render is `<slot name="controls"></slot>` alone. Its `<daw-clip>` children render nothing today and are still light-DOM children, so `querySelectorAll('daw-clip')`, `closest('daw-track')` and the editor's MutationObserver are unaffected. Anything else the page put inside a `<daw-track>` stops being drawn (today it is drawn at the bottom of the editor, through its trailing `<slot>`).
- `<daw-editor>`'s shadow root uses `slotAssignment: 'manual'`. Each row of a track whose `<daw-track>` has controls content is a `<slot>` the editor assigns that element to (`slot.assign(trackEl)`); every other child of the editor (other `<daw-track>`s, `<daw-keyboard-shortcuts>`, anything the page put there) is assigned to the trailing `<slot>`, as today, except a `<daw-track>` with controls content and no row, which is assigned to no slot (decision 1). In manual mode a `slot` attribute on a direct child of the editor is ignored; no page or test in the repository uses one (grep, 2026-11-29).
- Support: manual slot assignment is Chromium 86, Firefox 92, Safari 16.4. happy-dom 21 has `assign()` and `slotAssignment`; how faithfully it renders is to be checked, and every row of the lifecycle table below is run in Chromium.

## PR 1: the four elements; the strip made of them

### Shared base

`TrackControlElement` today holds linking + following + words + the mix helpers. Split it: a `TrackLinkedElement` base (linking, following, `:state(unlinked)`, strings, spoken name) and the mix helpers in the existing subclasses (`TrackButtonElement`, `TrackSliderElement`). The four new elements extend the linked base. Builder's call how far to split, as long as linking has one implementation.

### The elements

| Element | Draws | Does | Disabled when | Words (`trackControlStrings`) |
| --- | --- | --- | --- | --- |
| `<daw-track-name>` | the track's name (arrangement; a waiting track's declaration; a `<daw-track>` in no editor, its declaration) | nothing (text, not a control; no focus) | n/a; unlinked draws nothing | `untitledTrack` for an empty name (decision 3) |
| `<daw-remove-track-button>` | `×` (own content replaces it) | `editor.removeTrack(id)` | unlinked; no editor | `removeTrack(name)` spoken/title |
| `<daw-move-track-button direction="up\|down">` | `▲` / `▼` | `editor.reorderTrack(id, index ∓ 1)` | unlinked; at the first/last index; reordering off (decision 5) | `moveTrackUp(name)` / `moveTrackDown(name)` |
| `<daw-track-grip>` | `⠿` | pointerdown starts the editor's reorder drag | unlinked; reordering off (decision 5) | `dragToReorder(name)` |

- Index and count come from the editor through `TrackControlHost` (add a reader; `trackEl.index` exists as `_trackIndex`). They redraw on the existing track-control channel (a reorder is an arrangement delivery).
- The grip calls the editor directly (a new internal `TrackControlHost` method that hands the pointer event and the grip element to `TrackReorderHandler.onGrab`), because a grip outside the editor cannot reach it with a bubbling event. It works wherever it is: the drag moves the track's row in the column by the pointer's movement (my call).
- Each is `delegatesFocus` with an inner `<button>` like the mute button, exposes `part="control"`, and `:state(unlinked)`.

### The strip

Renders the eight elements with `trackId` + `editor`; the grip and move buttons only while `reorderable` (as today). Its `trackName`, `trackIndex`, `trackCount` properties become unused and are removed (the elements read the editor). It keeps its selection listener, its layout and `exportparts` (new parts added to `TRACK_CONTROLS_PARTS`: `name`, `remove-control`, `grip-control`, `move-up-control`, `move-down-control`; builder names them, the old shadow classes `.name`, `.remove-btn`, `.grip`, `.reorder-up/down` are not public).

### The three request events (decision 2: removed)

`daw-track-remove`, `daw-track-reorder` and `daw-track-reorder-grab` are dispatched only by the strip and handled only by the editor (in `events.ts` and `COMPONENTS.md` on `main`). With the new elements calling the editor, they lose their one dispatcher, and are removed in PR 1.

## PR 2: `slot="controls"` and nesting

### Linking by nesting

The resolution order becomes `for` → `trackId` + `editor` → the nearest `<daw-track>` ancestor, crossing the app's own shadow roots outward (decision 4). A nested link is resolved again on connect and `connectedMoveCallback` (a move of the control or of any ancestor reconnects it). No `MutationObserver` is needed for it.

### The editor's row

Every row of the controls column becomes a wrapper of the editor's (`.controls-row`, the track's height, `box-sizing: border-box`, the 1px bottom border, `--daw-controls-background`, `overflow: hidden`, `container-type: size` so the page's content can use container queries as the strip does) holding either `<daw-track-controls>` or a manually assigned `<slot>`. The wrapper:

- selects its track on `pointerdown` / `focusin` for a custom row (events from slotted content pass through the slot's ancestors in the composed path); the strip keeps its own listener (it selects when used alone too);
- is what `TrackReorderHandler` collects and translates (today it collects `daw-track-controls`).

The `<daw-track>` in a row is sized by the editor's row CSS (`.controls-row ::slotted(daw-track) { display: block; height: 100% }`), not by a `:host` rule of its own: a `:host { height: 100% }` would make every `<daw-track>` in the trailing slot a flex item of the editor's flex-column `:host` and squeeze `.body` (builder check, read from the CSS). The page lays out its own content (light DOM, its own CSS). No grid and no compact rules are imposed (the issue's last item, my call): the sliders' hosts are `display: flex` (`track-slider-element.ts:35`); the subgrid and the container-query hiding of the sliders are rules of the strip's own stylesheet (`daw-track-controls.ts:155`, 160-178), so in a custom row the sliders lay out with flex and the page hides what it wants with its own `@container` rules against the row wrapper.

The editor knows a track has controls content from `trackEl`'s shadow `slotchange` (the `<daw-track>` announces it; the editor re-renders), read at render as `slot.assignedNodes().length > 0`. Whitespace text cannot carry a `slot` attribute, so only elements count.

### Lifecycle (proposed; to be run in Chromium)

| Case | Proposed result |
| --- | --- |
| Page adds a `slot="controls"` child to an entered track | the row switches to the custom content |
| Page removes the last one, or removes its `slot` attribute | the row goes back to the strip |
| Two `slot="controls"` children | both shown, in DOM order (named slot) |
| Controls content on a waiting track (not entered yet) | no row until it enters (rows are the arrangement's tracks, as today); the content is hidden until then (decision 1) |
| A detached `<daw-track>` (`:state(detached)`, e.g. while a handed-in arrangement plays) | no row; the content is hidden (decision 1) |
| `<daw-track>` in no editor | its controls content is drawn where the element sits (its shadow root); controls in it link to the track and are disabled, drawn from its declaration (the #966 rule) |
| `<daw-editor>` not defined yet | the content shows in the page flow until the editor upgrades (no shadow root yet); `daw-editor:not(:defined)` is the page's CSS |
| `<daw-track>` moved to another editor (`append` / `moveBefore`) | its row moves; nested controls relink to the new editor |
| Page removes the `<daw-track>`; Undo brings the track back | the track returns with no element, so a strip row; the custom content is gone with its element |
| `editor.removeTrack(id)` / the remove button | removes the element (the #848 exception), the row goes |
| A nested control with `for` or `trackId` | `for` / `trackId` win (as `<label for>`) |
| A nested control outside the `slot="controls"` content (directly in `<daw-track>`) | linked, but not drawn (unslotted) |
| A control moved out of a `<daw-track>` | unlinked (no `for`) |
| Editor reparented | the rows are re-rendered; assignment re-done at render |

## Doc surfaces

PR 1: `packages/dawcore/COMPONENTS.md` (four elements, strip section, events table), `packages/dawcore/README.md`, `packages/dawcore/notes/elements.md` (Track Controls), `docs/specs/web-components-migration.md` ("Custom Controls and Linking by Id"), `website/static/llms.txt` and `website/docs/llm-reference.md` if dawcore elements are listed there (check), the dawcore example `mixer.html` (use the name element), a changeset (`patch`). The upgrade notes the dawcore README carries for the three removed events (decision 2); the `trackControlStrings` docs for `untitledTrack` (decision 3).

PR 2: the same files plus the spec's "Slots" section (drop the "not implemented" note), `packages/dawcore/CLAUDE.md` "Embedding Gotchas" (manual slot assignment; `<daw-track>` has a shadow root), a dawcore example page with a custom row (and the root README demo list), an e2e spec in `e2e/` for the Chromium rows of the lifecycle table.

## Testing

Unit (happy-dom, `packages/dawcore/src/__tests__`): each new element in each link mode (`for`, `trackId` + `editor`, nested in PR 2), disabled states, words, the strip's unchanged behaviour (existing strip tests stay green). E2E (Chromium): the grip drag from a custom row, a row switching between strip and custom content, `moveBefore()` of a `<daw-track>` with nested controls, reparenting the editor. Each new regression test mutation-checked.

## Left to the builder

Class split of the base; part names; the exact internal host method names; CSS of the new elements (match the strip's buttons).
