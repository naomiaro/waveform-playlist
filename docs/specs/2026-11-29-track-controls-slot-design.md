# Custom track-controls rows: the strip's last parts as elements, and `slot="controls"` on `<daw-track>` (#484)

Status: maintainer's answers in (2026-11-29, two rounds; PR 2's four on 2026-11-30); reviewed by a builder check and a Fable review at `b5a9cf5e`. PR 1 merged as #968 (`455e92cb`); its section keeps the line numbers from before it. The PR 2 section was brought up to date on 2026-11-30 (line numbers at `7d791f65`, Fable's review of the PR 2 plan). Plan: `docs/plans/2026-11-30-track-controls-slot-pr2.md`. Issue #484, epic #457.

## Maintainer's decisions (2026-11-29)

1. **hidden**: a `<daw-track>` with controls content and no custom row (waiting, detached, an editor with no adapter) is assigned to no slot: not drawn, not reachable by Tab (WebKit still lets script `focus()` a button in it; Chromium and Firefox do not, Fable's run).
2. **remove**: `daw-track-remove`, `daw-track-reorder` and `daw-track-reorder-grab` are removed (types and `DawTrackRemoveDetail` in `events.ts`, the `index.ts` export, the editor's listeners, the docs), with an upgrade note: call `editor.removeTrack` / `editor.reorderTrack`, or use the new elements. Consequence, accepted ("remove-anyway"): a page can no longer start the library's reorder drag from a grip of its own; `<daw-track-grip>` is the one way, and its content slot lets it look like anything.
3. **string**: a new optional `untitledTrack` word in `DawTrackControlStrings` (default `'Untitled'`, guarded like the other words) is what every element draws and speaks for an empty name.
4. **cross**: nesting finds the nearest `<daw-track>` walking up through shadow roots (`parentNode`, and a `ShadowRoot`'s `host`), stopping at a `<daw-editor>` (the strip's elements, in the editor's shadow tree, link by `trackId` anyway).
5. **disabled**: with `track-reordering` off, `<daw-track-grip>` and `<daw-move-track-button>` are drawn and disabled. The strip still does not render them then.
6. **strip**: while a handed-in `editor.arrangement` plays and holds a page track's id, that row shows the strip. A row is custom only while the `<daw-track>` is live (`_trackLinkState(id) === 'live'`); the page's markup is inert while handed in, as `<source>` children are while `srcObject` is set.
7. **store-empty**: a track declared or added without a name stores `''`, not `'Untitled'` (`daw-editor.ts` 1539, 1620, 3036, 3823, 3992, 4047). `trackEl.name` and `editor.tracks[i].name` then read `''` for it, before and after entry alike (today `''` before, `'Untitled'` after). Readers traced (2026-11-29): no adapter or engine reads the name (`TonePlayoutAdapter.ts:123`, "not given the track's name"); in dawcore the strip, the controls' state (1531, 1597), the clip header fallback (`clip.name || row.descriptor?.name`, 4930, 5214) and three console warnings (2450, 2531, 2558). The clip header falls back to `untitledTrack` for an empty track name, so it looks as today; the warnings keep their English word (developer messages, not drawn).
8. **with-untitled**: the spoken name of a mix control for a nameless track is `${word}, ${untitledTrack}` (`Mute, Untitled`), and an app's label function is called with `untitledTrack`. This replaces step 5 of the documented spoken-name order ("the word alone with an empty track name", `track-control-element.ts:412-416`, `COMPONENTS.md`).

## Maintainer's decisions for PR 2 (2026-11-30)

9. **nest-if-same**: a control inside a `<daw-track>` with `editor` set and no `trackId` links by nesting when `editor` is the `<daw-editor>` that track is in; otherwise (another editor, or the track in no editor) it is unlinked with a one-time warning naming both editors. A framework may set `.editor` on every control it renders and leave the track to nesting.
10. **empty-is-unset**: a `trackId` of `''` or `undefined` counts as not set (truthiness, as `for` and `trackId` are read today), so such a control inside a `<daw-track>` links by nesting.
11. **warn**: a `<daw-track>` with controls content that is not a direct child of `<daw-editor>` (inside a page element in the editor) cannot be slotted into a row (`assign()` slots only the host's children): it gets the strip, its content is drawn at the editor's bottom through its wrapper, and the editor warns once that a custom row needs the `<daw-track>` to be a direct child.
12. **support-strip**: a `<daw-track-controls>` placed in `slot="controls"` content (the default strip plus a page's own buttons) is supported. With no `trackId` and no `editor`, its eight elements link to the track by nesting through the strip's shadow root (decision 4), and the custom row selects the track. The page gives it a height (`height: 100%`; it has `container-type: size`) and sets `reorderable` for the grip and move buttons.
13. **warn on trackId alone**: a control inside a `<daw-track>` with `trackId` set and no `editor` stays unlinked (as decided before) and warns once. The nesting warnings (this one and decision 9's) are given after the element's property batch, so `trackId` then `editor` set in one task never warns.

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

The maintainer wants a **full replacement** of the row (name, remove, reorder included), and chose to keep `<daw-track-controls>` as the default and turn its remaining parts into elements, so a custom row is built from the same parts as the default one.

Native precedents: `<video controls>` (a default UI, and a custom one built from the same API), the customizable `<select>` (a default picker, a supplied button), `<label>` (a control nested in it is associated with it; `for` wins), `<summary>` in `<details>` (one child put in a place of the parent's own rendering), `<source>` + `srcObject` (decision 6).

## Goals

1. Four new elements, the strip's remaining parts: `<daw-track-name>`, `<daw-remove-track-button>`, `<daw-move-track-button direction="up|down">`, `<daw-track-grip>`. They link like the four mix elements of #966 (`for`, `trackId` + `editor`, and in PR 2 nesting), work anywhere on the page, and take their words from `editor.trackControlStrings`.
2. `<daw-track-controls>` is made of the eight elements, its layout and the selection listener it has today. What it draws and does is unchanged, except for decisions 7 and 8 (names).
3. `slot="controls"` content in a live `<daw-track>` replaces that track's strip in the controls column. A track with no such content keeps the strip. Element-less tracks (`addTrack`, a file drop) always have the strip.
4. A control element with no `for` and no `trackId` inside a `<daw-track>` links to that track (#966 reserved this case).
5. A custom row behaves like a strip row in the editor: its height is the track's height, it selects its track on pointerdown or focus, and it shifts during another track's reorder drag.

## Non-goals

- Theming the strip on light pages (#493).
- Custom rows for element-less tracks (there is no element to hold the markup; the app can use `for`/`trackId` elements anywhere on the page instead).
- Editable track names. `<daw-track-name>` draws the name; renaming stays `trackEl.name = …` / `editor.updateTrack(id, { name })`.

## Anti-goals

- The library writes no attribute on a page element and moves no page element (#848). That rules out moving the `slot="controls"` content into the editor, and writing a `slot=` attribute on the `<daw-track>`.
- No second copy of anything a control draws: the name, the index, the count and the reorder flag are read from the editor at render, as the mix is (#966).

## Owner table

| State | Stored where | Who writes it | Owner | How others change it |
| --- | --- | --- | --- | --- |
| Track name | arrangement track `name` (a waiting track: its declaration) | `updateTrack`, `trackEl.name` setter, Undo/Redo | arrangement | `editor.updateTrack(id, { name })` |
| Track order / index / count | arrangement order | `reorderTrack`, Undo/Redo | arrangement | `editor.reorderTrack(id, index)` |
| Reordering allowed | `<daw-editor track-reordering>` (`trackReordering`) | the page | the page's attribute | the page sets it |
| Whether a track has a custom row | the page's DOM (`slot="controls"` children of a `<daw-track>`) and the track's link state | the page; the editor (link state) | the page's DOM | the page adds or removes children; the `<daw-track>` tells the editor (below), which derives at render |
| Which slot the `<daw-track>` is assigned to | the editor's shadow DOM (`HTMLSlotElement.assign`) | the editor, from the above at render | derived (never written back) | n/a |
| Selected track | `editor._selectedTrackId` | `editor.selectedTrackId` setter | editor | the setter |
| A reorder drag in flight | `TrackReorderHandler` | the handler | the handler | the grip starts it; release, cancel, Escape, an order change, a disconnect end it |

No row has two places, provided the editor reads controls content at render and stores no flag of it (Fable's check).

## Approaches (decided)

- **a) Keep the strip as the default composition; its last four parts become elements** — chosen. A custom row can reuse every part, the drag grip included.
- b) Remove `<daw-track-controls>`; the editor renders the elements directly. Rejected: element-less tracks still need a default row, so the layout moves into the 5,300-line editor and nothing gets simpler for a page.
- c) Only the slot. Rejected: a full replacement would rebuild name/remove/move from the API, and a grip would have to dispatch the public `daw-track-reorder-grab` itself.

## How a slot can work here (the constraint)

A browser slots only a shadow host's direct children. `slot="controls"` content is a grandchild of `<daw-editor>`, and `<daw-track>` has no shadow root (`createRenderRoot() { return this; }`). With no element moved and no attribute written, the one way is:

- `<daw-track>` gets a shadow root (named assignment) whose render is `<slot name="controls"></slot>` alone. Its `<daw-clip>` children render nothing today and are still light-DOM children, so `querySelectorAll('daw-clip')`, `closest('daw-track')`, `_onTrackUpdate`'s `e.target.closest` (`daw-editor.ts:2347`), `linkHostOf` and the editor's MutationObserver are unaffected (Fable, read). Anything else the page put inside a `<daw-track>` stops being drawn (today it is drawn at the bottom of the editor, through its trailing `<slot>`).
- `<daw-editor>`'s shadow root uses `slotAssignment: 'manual'` (Lit passes `shadowRootOptions` to `attachShadow`, `reactive-element.js:564-569`; nothing else is needed). Each custom row is a `<slot>` the editor assigns its `<daw-track>` to (`slot.assign(trackEl)`). Every other child node of the editor, Text nodes included (other `<daw-track>`s, `<daw-keyboard-shortcuts>`, anything the page put there), is assigned to the trailing `<slot>`, as today, except a `<daw-track>` with controls content and no custom row, which is assigned to no slot (decision 1). The assignment is redone at every render, and the editor's existing child-list MutationObserver requests a render for any added or removed child, not only `<daw-track>`s (a child appended later is otherwise undrawn: in manual mode nothing is drawn before `assign()`, Fable's run). In manual mode a `slot` attribute on a direct child of the editor is ignored; no page, test, example or e2e spec uses one (grep, 2026-11-29).
- Support: manual slot assignment is Chromium 86, Firefox 92, Safari 16.4. Fable ran the structure (plain custom elements, not Lit) in Chromium 158, Firefox 159 and WebKit 27.2: the grandchild content draws in the row, assignment survives Lit-style `insertBefore` of the row wrapper, `append`, `moveBefore()` and a host reparent; focus survives the wrapper move; Tab follows the rows. happy-dom 21.0.4 has `slotAssignment`, `assign()`, `assignedNodes()` and `slotchange`; its `assignedSlot` is undefined for a manually assigned node and it has no `moveBefore`. Its `assign()` only appends (a slot's earlier nodes are never cleared) and does not throw for a Comment (the browsers throw a `TypeError`); it fires no `slotchange` for content present at a slot's first render (each browser fires one); an event from a manually slotted node does not pass the slot or its ancestors (Fable's probes, 2026-11-30). Unit tests therefore assert the arguments of the last `assign()` call per slot, and "not drawn" is checked in Chromium. The assignment survives a host reparent in all three engines; the editor still requests a render on connect for a child added while it was out of the page. The editor's `updated()` assigns first: its spectrogram code returns early when the viewport is unchanged (`daw-editor.ts:2164`). The editor skips Comments and processing instructions. Every row of the lifecycle table is run in Chromium; the container query in all three engines.

## PR 1: the four elements; the strip made of them; names

### Shared base

`TrackControlElement` today holds linking + following + words + the mix helpers. Split it: a `TrackLinkedElement` base (linking, following, `:state(unlinked)`, strings, spoken name) and the mix helpers in the existing subclasses (`TrackButtonElement`, `TrackSliderElement`). The four new elements extend the linked base. Builder's call how far to split, as long as linking has one implementation.

### The elements

| Element | Draws | Does | Disabled when | Words (`trackControlStrings`) |
| --- | --- | --- | --- | --- |
| `<daw-track-name>` | the track's name (arrangement; a waiting track's declaration; a `<daw-track>` in no editor, its declaration); `untitledTrack` for an empty name | nothing (text, not a control; no focus, no `delegatesFocus`) | n/a; unlinked draws nothing | `untitledTrack` |
| `<daw-remove-track-button>` | its content, else `×` | `editor.removeTrack(id)` | unlinked; no editor | `removeTrack(name)` spoken/title |
| `<daw-move-track-button direction="up\|down">` | its content, else `▲` / `▼` | `editor.reorderTrack(id, index ∓ 1)` | unlinked; not in the arrangement played (index -1: a waiting track; `reorderTrack` would warn "no track found", `daw-editor.ts:3952`); at the first/last index; reordering off (decision 5) | `moveTrackUp(name)` / `moveTrackDown(name)` |
| `<daw-track-grip>` | its content, else `⠿` | pointerdown starts the editor's reorder drag | unlinked; index -1 (`onGrab` would return silently); reordering off (decision 5) | `dragToReorder(name)` |

`name` in the words column is the track's name, else `untitledTrack`.

- **Content.** The three buttons render a default `<slot>` with the glyph as its fallback, so the page's content (an `<svg>` icon, a word) is drawn. The base's `_content` (`textContent`, `track-control-element.ts:399-401`) is the mix elements' word source and has no slot; the new buttons use the slot for what is drawn and the strings for the spoken name. Builder's call whether text content also replaces the spoken word, as it does for the mix elements; say which in COMPONENTS.md.
- **Focus.** The three buttons are `delegatesFocus` with an inner `<button>` like the mute button, expose `part="control"`, and `:state(unlinked)`.
- **Index and count** come from the editor through `TrackControlHost` (add a reader over `_trackIndex`, `daw-editor.ts:1755`, and the arrangement's length). They redraw on the track-control channel (a reorder is an arrangement delivery).
- **The reorder flag** is read from the editor through `TrackControlHost`. `trackReordering` is a plain `@property` today (`daw-editor.ts:370`) and nothing notifies the controls when it changes: it becomes a source of `_notifyTrackControls()`, from a setter (as `trackControlStrings` does, `daw-editor.ts:1553-1559`), not from `updated()`.
- **The grip** calls the editor directly: a new internal `TrackControlHost` method hands the pointer event and the grip element to `TrackReorderHandler.onGrab`. It refuses (returns) when the editor is not connected (a disconnected editor's shadow root still has `.controls-column`, and the drag would start on zero rects) and when `trackReordering` is off (the guard `_onTrackReorderGrab` has today, `daw-editor.ts:3967`: pointer events reach a disabled inner button, Fable's run). It works wherever it is: the drag moves the track's row in the column by the pointer's movement (my call).
- **A grip that leaves mid-drag.** A captured element that is removed gets no `pointerup`, `pointercancel` or `lostpointercapture` (Fable's run, three browsers); `TrackReorderHandler` listens only on the grip (`track-reorder-handler.ts:108-110`) and ignores every later grab while `_trackId !== null` (line 49). So `<daw-track-grip>`'s `disconnectedCallback` asks the host to cancel the drag it started (the handler's `cancel()`, as Escape does), and `connectedMoveCallback` does the same (a `moveBefore()` keeps the element but a framework move is a new place). Turning `track-reordering` off mid-drag cancels it too (the setter above).

### The strip

Renders the eight elements with `trackId` + `editor`; the grip and move buttons only while `reorderable` (as today). Its `trackName`, `trackIndex`, `trackCount` and `strings` properties become unused and are removed (the elements read the editor); the editor's `.trackName` and `.strings` bindings (`daw-editor.ts:5049`, 5051) go with them. `trackName` / `trackIndex` / `trackCount` are on `main` and documented (`COMPONENTS.md:309-314`): upgrade note. `strings` is on `dev` only: its pending changeset is corrected. It keeps its selection listener, its layout and `exportparts` (new parts added to `TRACK_CONTROLS_PARTS`, for example `name`, `remove-control`, `grip-control`, `move-up-control`, `move-down-control`; the old shadow classes `.name`, `.remove-btn`, `.grip`, `.reorder-up/down` are not public).

### The three request events (decision 2: removed)

`daw-track-remove`, `daw-track-reorder` and `daw-track-reorder-grab` are dispatched only by the strip (`daw-track-controls.ts:220/231/246`) and handled only by the editor (`daw-editor.ts:1877/1891/1892`), and are in `events.ts` and `COMPONENTS.md` on `main`. With the new elements calling the editor, they lose their one dispatcher, and are removed in PR 1.

### Names (decisions 3, 7, 8)

- `untitledTrack` added to `DawTrackControlStrings`, the English defaults, `resolveTrackControlStrings` (guarded; a non-string gives the English default, one warning).
- The stored `'Untitled'` goes (decision 7). The strip and every element draw `untitledTrack` for an empty name; the clip header's fallback uses it too.
- The spoken-name order's step 5 becomes `${word}, ${untitledTrack}`; a label function is called with `untitledTrack` (decision 8).

## PR 2: `slot="controls"` and nesting

### Linking by nesting

The resolution order becomes `for` → `trackId` + `editor` → the nearest `<daw-track>` ancestor, crossing the app's own shadow roots outward (decision 4). `trackId` without `editor` inside a `<daw-track>` stays unlinked, as today (my call: an explicit link that is half given is an error the page should see, not a fall-through); `editor` without `trackId` links by nesting only to a track in that editor (decision 9); `''` and `undefined` are not set (decision 10). This lives in `TrackLinkedElement._relink` (`track-linked-element.ts:156-166`), the base all eight elements share. A nested link is resolved again on connect and `connectedMoveCallback` (Fable ran it: a nested custom element gets `connectedMoveCallback` when its ancestor track is moved, Chromium and Firefox; `append` gives disconnect + connect). No `MutationObserver` is needed for it. A nearest `<daw-track>` that is not upgraded yet is waited for with `whenDefined('daw-track')`, as `for` does (`track-linked-element.ts:287`).

A nested control links to the track's id like a `for` control: while a handed-in arrangement holds that id, it acts on the handed-in track (the #966 rule for `for`; its content is hidden then by decision 6, so this is reachable from script only).

### The editor's row

Every row of the controls column becomes a wrapper of the editor's (`.controls-row`: the track's height, `box-sizing: border-box`, the 1px bottom border, `--daw-controls-background`, `overflow: hidden`) holding either `<daw-track-controls>` or a manually assigned `<slot>`. The wrapper:

- selects its track on `pointerdown` / `focusin` for a custom row (Fable ran it: `pointerdown` from slotted content reaches the wrapper in all three engines, `focusin` in Chromium and Firefox; WebKit does not focus a clicked button, so pointerdown is what selects there); the strip keeps its own listener (it selects when used alone too);
- is what `TrackReorderHandler` collects and translates (today it collects `daw-track-controls`, `track-reorder-handler.ts:58`; reading `data-track-id`; its movement-from-anchor targeting and the zero-height refusal of PR 1 stay);
- carries `part="controls-row"` so the page can restyle its border and background (my call; otherwise fixed on a custom row).

**Border.** The strip's `:host` has its own background and border today (`daw-track-controls.ts:80-82`). Inside the wrapper the strip drops both (the wrapper has them) and fills the wrapper's content box, so its compact thresholds (89 / 73 px rows) are unchanged; a standalone strip keeps them. An outer `.controls-row > daw-track-controls { height: 100%; border-bottom: 0; background: none }` beats the strip's `:host` rules (Fable's run: transparent, 0 px border, 79 px in an 80 px row). The builder confirms the thresholds in a screenshot.

**Sizing and container queries.** The `<daw-track>` in a row is sized and made the size container by the editor's row CSS: `.controls-row ::slotted(daw-track) { display: block; height: 100%; container-type: size }`. Not a `:host` rule on `<daw-track>` (it would make every `<daw-track>` in the trailing slot a flex item of the editor's flex-column `:host` and squeeze `.body`), and not `container-type` on the wrapper: a page `@container` rule on slotted content does not match a container inside the shadow tree in WebKit 27.2, while a container on the slotted host matches in all three engines (Fable's run, `probe484/cq.cjs`). Page `@container` rules resolve against the `<daw-track>`.

**Layout.** The page lays out its own content (light DOM, its own CSS). No grid and no compact rules are imposed (my call): the sliders' hosts are `display: flex` (`track-slider-element.ts:36`); the subgrid and the container-query hiding of the sliders are rules of the strip's own stylesheet (`daw-track-controls.ts:113-120`, 128-137).

**What the column does to custom content** (documented for pages):
- The column takes the wheel: `ScrollSyncController` listens on `.controls-viewport` with `passive: false` and calls `preventDefault` when the editor scrolls, so a scrollable area in a custom row is not wheel-scrolled while the editor can scroll.
- The column clips: `.controls-row` and `.controls-viewport` are `overflow: hidden`, `.controls-column` is transformed, so a `position: fixed` menu in a row is clipped (Fable's run, three engines). A menu in a custom row uses the top layer (`popover`, `<dialog>`).
- Focus inside a custom row drops to `<body>` when the row goes (an Undo of the arrival, a handed-in arrangement, a switch back to the strip).

**Knowing a track has controls content.** `slotchange` bubbles but is not composed, so it never leaves the `<daw-track>`'s shadow root (Fable's run). The `<daw-track>` listens to its own slot's `slotchange` and tells its editor directly through `linkHostOf(this)` (an internal call, as #966's controls do; nothing is added to `DawEventMap`). The editor reads at render `(trackEl.shadowRoot?.querySelector('slot')?.assignedElements().length ?? 0) > 0`; a `<daw-track>` with no shadow root yet (not upgraded or not rendered) counts as having none, and its first `slotchange` (it fires on the first assignment, Fable's run) brings the render.

### Lifecycle (proposed; to be run in Chromium)

| Case | Proposed result |
| --- | --- |
| Page adds a `slot="controls"` child to a live track | the row switches to the custom content |
| Page removes the last one, or removes its `slot` attribute | the row goes back to the strip |
| Two `slot="controls"` children | both shown, in DOM order (named slot) |
| Controls content on a waiting track (not entered yet, or no adapter yet) | no row until it enters; the content is hidden until then (decision 1) |
| A detached `<daw-track>` (`:state(detached)`) | no row; the content is hidden (decision 1) |
| A handed-in arrangement holds a page track's id | the strip; the content is hidden (decision 6) |
| `<daw-track>` in no editor | its controls content is drawn where the element sits (its shadow root); controls in it link to the track and are disabled, drawn from its declaration (the #966 rule) |
| `<daw-editor>` not defined yet | the content shows in the page flow until the editor upgrades (no shadow root yet); `daw-editor:not(:defined)` is the page's CSS |
| `<daw-track>` moved to another editor (`append` / `moveBefore`) | its row moves; nested controls relink to the new editor |
| Page removes the `<daw-track>`; Undo brings the track back | the track returns with no element, so a strip row; the custom content is gone with its element |
| `editor.removeTrack(id)` / the remove button | removes the element (the #848 exception), the row goes |
| A grip removed, or moved, mid-drag (a framework re-render) | the drag is cancelled: rows go back, nothing reorders |
| The controls content removed mid-drag of its own grip | the same (the grip disconnects) |
| `track-reordering` turned off mid-drag | the drag is cancelled |
| A nested control with `for`, or `trackId` + `editor` | those win (as `<label for>`) |
| A nested control with `trackId` and no `editor` | unlinked (my call, above), one warning (decision 13) |
| A nested control with `editor` and no `trackId` | linked when `editor` is the track's editor; else unlinked, one warning (decision 9) |
| A nested control with `trackId` `''` or `undefined` | linked by nesting (decision 10) |
| A `<daw-track-controls>` in the `slot="controls"` content | a custom row; the strip's eight elements act on the track (decision 12) |
| A `<daw-track>` with content inside a page element in the editor | the strip; the content drawn at the editor's bottom; one warning (decision 11) |
| An HTML comment among the editor's children | skipped by the assignment; nothing thrown |
| A nested control outside the `slot="controls"` content (directly in `<daw-track>`) | linked, but not drawn (unslotted) |
| A nested control inside the app's own component (shadow root) inside the content | linked (decision 4) |
| A control moved out of a `<daw-track>` | unlinked (no `for`) |
| Editor reparented | the assignment is kept (three engines); a child added while it was out is assigned at the render the reconnect requests |
| A child other than `<daw-track>` appended to the editor later | drawn in the trailing slot (the observer requests a render) |

## Doc surfaces

PR 1:
- `packages/dawcore/COMPONENTS.md` (four elements, strip section and its removed properties, events table, spoken-name order step 5, `untitledTrack`)
- `packages/dawcore/README.md` (strip paragraph at 531; upgrade notes for the three events, the strip's three `main` properties, the stored name)
- `packages/dawcore/CLAUDE.md` "Typed Events" (`daw-track-reorder`, `daw-track-reorder-grab`)
- `packages/dawcore/notes/elements.md` (Track Controls; the `.strings` sentence), `notes/interactions.md:19`
- `docs/specs/web-components-migration.md` ("Custom Controls and Linking by Id")
- `PROJECT_STRUCTURE.md:675, 685` (by hand, not prettier)
- root `README.md` (names the control elements)
- `website/static/llms.txt:34`, `website/docs/llm-reference.md:2074` (both list the elements)
- doc comments in `track-control-strings.ts` ("The strip's remove button")
- the pending `.changeset/dawcore-track-control-elements.md` (lines 11, 20, 27: the strip's buttons and its `strings`), and a new changeset (`patch`)
- the dawcore example `mixer.html` (use `<daw-track-name>`)
- public API: four classes and their `HTMLElementTagNameMap` entries, the removed `DawEventMap` entries and `DawTrackRemoveDetail` (`index.ts:120`), the new forwarded parts

PR 2:
- the same files where they describe nesting or the column
- the spec's "Slots" section (drop the "not implemented" note) and its "Element Lifecycle" table
- the "light DOM" statements about `<daw-track>`: `packages/dawcore/CLAUDE.md` Architecture and "Lit/TypeScript Requirements", `notes/elements.md` "Data elements (light DOM)" and the "Slot text leak" note
- `packages/dawcore/CLAUDE.md` "Embedding Gotchas" (manual slot assignment; `<daw-track>` has a shadow root; what the column does to custom content)
- a dawcore example page with a custom row (and the root README demo list)
- an e2e spec in `e2e/` for the Chromium rows of the lifecycle table, and the container query in all three engines

## Testing

- Unit (happy-dom, `packages/dawcore/src/__tests__`): each new element in each link mode (`for`, `trackId` + `editor`, nested in PR 2), disabled states (index -1, ends, reordering off, toggled), words and spoken names (decisions 3, 7, 8), the grip's cancel on disconnect.
- The strip's tests are rewritten, not kept green: they query the strip's own shadow classes, which move into the elements' shadow roots (`daw-track-controls.test.ts:123-126, 147, 150, 282, 295, 360-400`, `daw-editor-reorder.test.ts:277`, `daw-editor-shared-ids.test.ts:334`), and 13 lines of `daw-track-controls.test.ts` use `trackName` / `trackIndex` / `trackCount` / `.strings` or the removed events, as does `daw-editor.test.ts`. Each behaviour keeps a test; the removed names are checked with `comm` against `dev`'s (skill `review-rounds`).
- PR 2 unit tests assert the last `assign()` call per slot (happy-dom's limits, above); every "not drawn" row of the lifecycle table is an e2e box check.
- E2E (Chromium): the grip drag from a custom row and from a grip outside the editor, a grip removed mid-drag, a row switching between strip and custom content, `moveBefore()` of a `<daw-track>` with nested controls, reparenting the editor, a handed-in arrangement. The dawcore e2e specs run against the dawcore-native Vite example (`e2e/dawcore-*.spec.ts`; `multiclip.html` is the one page with `track-reordering`); `e2e/track-reorder.spec.ts` is the React spec. `e2e/dawcore-drag-undo-escape.spec.ts:206` presses the strip's `.grip` class and moves to the element's tag. The container query in Chromium, Firefox and WebKit.
- Each new regression test mutation-checked.

## Left to the builder

Class split of the base; part names; the exact internal host method names; CSS of the new elements (match the strip's buttons); whether text content replaces the new buttons' spoken word.
