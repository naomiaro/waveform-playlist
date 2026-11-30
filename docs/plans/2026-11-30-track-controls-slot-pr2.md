# Track controls slot, PR 2: `slot="controls"` and linking by nesting (#484) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A page replaces one track's row in `<daw-editor>`'s controls column with its own `slot="controls"` markup inside the `<daw-track>`, and a control element nested in a `<daw-track>` links to it with no `for` and no `trackId`.

**Architecture:** `TrackLinkedElement._relink` gains a third resolution, the nearest `<daw-track>` ancestor (through the app's shadow roots, stopping at `<daw-editor>`). `<daw-track>` gets a shadow root holding only `<slot name="controls">` and tells its editor when that slot's content changes. `<daw-editor>`'s shadow root uses manual slot assignment: every track row becomes a `.controls-row` wrapper holding either the strip or a `<slot>` the editor assigns the `<daw-track>` to, and every other child goes to the trailing slot, recomputed after each render. `TrackReorderHandler` drags `.controls-row` wrappers.

**Tech Stack:** Lit 3, TypeScript, vitest + happy-dom 21 (unit), Playwright against the dawcore-native Vite example (e2e).

**Spec:** `docs/specs/2026-11-29-track-controls-slot-design.md`, "Maintainer's decisions" 1, 4 and 6 and "Maintainer's decisions for PR 2" 9-12 (the plan's Q1-Q4), "How a slot can work here", the "PR 2" section, its lifecycle table and the PR 2 doc surfaces. The spec's line numbers are from before PR 1 (#968); the line numbers below were read at `7d791f65`.

## Global Constraints

- The library writes no attribute on a page element and moves no page element (#848). No `slot=` written on a `<daw-track>`, no content moved into the editor.
- No second copy: the editor stores no "has controls content" flag. It reads `<daw-track>`'s slot at render, and the slot assignment is derived after each render and never written back.
- A row is custom only while `_trackLinkState(trackId) === 'live'` (decision 6: a handed-in arrangement holding a page track's id shows the strip).
- A `<daw-track>` with controls content and no custom row is assigned to no slot (decision 1).
- Resolution order: `for` → `trackId` + `editor` → the nearest `<daw-track>` ancestor. `trackId` without `editor` inside a `<daw-track>` stays unlinked. `editor` without `trackId` links by nesting only when it is the nearest `<daw-track>`'s own `<daw-editor>` (Q1).
- `<daw-track>`'s shadow root renders `<slot name="controls"></slot>` and nothing else.
- Editor row CSS, verbatim from the spec: `.controls-row ::slotted(daw-track) { display: block; height: 100%; container-type: size }`. No `container-type` on the wrapper, no `:host` display rule on `<daw-track>`.
- The strip's compact thresholds stay 89 / 73 px rows.
- Changeset: `'@dawcore/components': patch` (zerover).
- Commands run from the worktree root `/Users/naomiaro/Code/waveform-playlist-484`; unit tests in a subshell: `(cd packages/dawcore && npx vitest run <file>)`. Every check is its own Bash call; read the result before committing.
- E2E in this worktree: first `lsof -nP -iTCP:5273 -sTCP:LISTEN` and `lsof -nP -iTCP:3000 -sTCP:LISTEN`, each as its own command. A server on 5273 from another checkout would be reused by the Playwright config and test the wrong code: run with `DAWCORE_NATIVE_PORT=5283`. Never kill a server you did not start.
- Before every commit that touches `packages/`: `pnpm --filter @dawcore/components typecheck` (exit 0) and `pnpm lint` (exit 0, 0 errors, no warning in a changed file), each its own call.
- Each new regression test is mutation-checked (skill `mutation-testing`): break the guarded line, see the test fail, restore.

## Owner table

The spec's table holds. The one new derived value:

| State | Stored where | Who writes it | Owner | How others change it |
| --- | --- | --- | --- | --- |
| Which slot each editor child is assigned to | the editor's shadow DOM (`HTMLSlotElement.assign`) | the editor, in `updated()`, from the rendered rows and the children | derived from the page's DOM + link state | the page changes its DOM; a `<daw-track>`'s `slotchange` requests a render |

## Maintainer's answers to the plan's questions (2026-11-30)

- **Q1 (Task 1), answered 2026-11-30: "nest-if-same".** `editor` set and `trackId` not set, inside a `<daw-track>`: linked by nesting when `editor` is the `<daw-editor>` that track is in; otherwise unlinked with a one-time warning naming both editors. (A framework may set `.editor` on every control it renders and leave the track to nesting; a different editor is a conflict the page should see.)
- **Q3 (Task 1), answered 2026-11-30: "empty-is-unset".** `trackId` `''` or `undefined` counts as not set (truthiness, as `for` and `_resolveTrackId` already do), so such a control inside a `<daw-track>` links by nesting.
- **Q5 (Task 1), answered 2026-11-30: warn.** A control inside a `<daw-track>` with `trackId` set and no `editor` stays unlinked (the spec) and now warns once.
- **Q4 (Tasks 1, 3, 7), answered 2026-11-30: "support-strip".** A `<daw-track-controls>` placed in `slot="controls"` content is supported: its eight elements (no `trackId`, no `editor`) link to the track by nesting through the strip's shadow root, and the custom row selects the track. The page gives the strip a height (`height: 100%`; it has `container-type: size`) and sets `strip.reorderable = true` for the grip and move buttons.
- **Q2 (Task 3), answered 2026-11-30: "warn".** A `<daw-track>` that is not a direct child of `<daw-editor>` (inside a page `<div>` in the editor) cannot be slotted into a row (`assign()` slots only the host's children), and the editor cannot hide it without hiding the wrapper. The plan gives it the strip, leaves its wrapper in the trailing slot (its controls content then draws at the editor's bottom, as all of it does today), and warns once that a custom row needs the `<daw-track>` to be a direct child of `<daw-editor>`.

## Review Focus

1. **A comment node among the editor's children.** `assign()` takes only Elements and Texts and throws a `TypeError` for a Comment; a page with `<!-- tracks -->` inside `<daw-editor>` must render as today. Tests in Task 3 (the arguments) and Task 6 (drawn).
2. **Content taller than the track.** The row must stay the track's height and stay level with its lane (`overflow: hidden` on the wrapper), not grow with the content. Test in Task 6.
3. **Content added and removed in the same task.** The row must end as the strip, with no stale slot and no error. Test in Task 3.
4. **The page removes a `<daw-track>` that has a custom row, then Undo.** The track comes back with no element: a strip row, no error from a slot that pointed at the removed element. Tests in Tasks 3 and 6.
5. **A `<daw-track>` inside a page wrapper element** (Q2). Strip row, one warning, nothing thrown. Tests in Tasks 3 and 6.

---

### Task 1: Linking by nesting in `TrackLinkedElement`

**Files:**
- Modify: `packages/dawcore/src/elements/track-linked-element.ts:155-166` (`_relink`), add `_resolveNested`; update the file's header comment (linking bullet)
- Test: `packages/dawcore/src/__tests__/daw-track-nesting.test.ts` (new); the not-yet-defined case goes in `packages/dawcore/src/__tests__/daw-track-buttons-upgrade-order.test.ts` (it controls definition order)

**Interfaces:**
- Consumes: `isUpgradedTrack`, `_hostOf`, `_whenDefined`, `_setLink`, `_setWatchedRoot` (all in the same file).
- Produces: `private _resolveNested(): Link | null`. `_relink` becomes: `for` set → `_resolveFor(root)` (watched root as today); else `this.trackId` truthy → `_resolveTrackId()` (null without `editor`, as today); else `_resolveNested()`, which reads `this.editor` (Q3: `''` and `undefined` nest). The watched root is set only for `for`.
- Both nesting warnings are given in `updated()`, after Lit's property batch, never from `_relink` itself: `_relink` records `private _nestWarning: string | null` (cleared on every relink) and `updated()` passes a non-null one to `warnOnce`. So `el.trackId = id; track.append(el); el.editor = editor;` in one task gives no warning, though the connect resolves while `editor` is still unset.
- Warning (Q5): `'[dawcore] <' + localName + '>: trackId is set without editor inside a <daw-track>; unlinked (set editor too, or neither to link to the <daw-track>)'`.
- Warning (Q1): `'[dawcore] <' + localName + '>: editor is not the <daw-editor> its <daw-track> is in (' + describe(this.editor) + ' vs ' + describe(trackEditor) + '); unlinked'`, where `describe(el)` is `'#' + el.id` when it has an id, `'<daw-editor>'` when it has none, and `'no editor'` for null.

- [ ] **Step 1: Write the failing tests** (setup copied from `daw-track-buttons.test.ts`: the `attachInternals` stub, `button`, `place`, `inner`, `hasState`, `redrawn`, `mountEditor`, `KICK`; import `daw-mute-button`, `daw-track-name`, `daw-track-grip` as well)

```ts
it('a mute button inside a <daw-track> links to it and toggles its mute', ...)
  // editor with KICK; place(button('daw-mute-button'), editor.querySelector('#kick'))
  // hasState(el,'unlinked') false; inner(el).click(); editor.tracks[0].muted === true
it('a <daw-track-name> inside the content of slot="controls" draws the name', ...)
  // <div slot="controls"><daw-track-name></daw-track-name></div> → shadow text 'Kick'
it('for wins over nesting', ...)            // second track #snare; nested el with for="snare" acts on snare
it('trackId + editor win over nesting', ...)  // nested el with trackId = snare's id, editor = editor
it('trackId without editor inside a <daw-track> is unlinked, with one warning', ...)   // Q5
it('trackId set, appended to a <daw-track>, editor set, all in one task: linked, no warning', ...)
it('trackId without editor outside any <daw-track>: unlinked, no warning (as today)', ...)
it("trackId '' or undefined inside a <daw-track>: linked by nesting", ...)        // Q3
it('a <daw-track-controls> in the slot="controls" content: its eight elements act on the track', ...) // Q4
  // strip with no trackId/editor; its daw-mute-button's inner button click → editor.tracks[0].muted
// Q1, nest-if-same:
it("editor set to the track's own editor, no trackId: linked by nesting", ...)
it('editor set to another editor, no trackId: unlinked, one warning naming both editors', ...)
  // a = editor#a with KICK, b = editor#b; el.editor = b inside a's #kick → warning text has '#b vs #a'
it('the same, then the <daw-track> appended to that editor: linked there', ...)
it('editor set and the <daw-track> in no editor: unlinked, one warning ("no editor")', ...)
it('editor that is not a <daw-editor>, inside a <daw-track>: unlinked, the existing "not a <daw-editor>" warning', ...)
it('editor set and no <daw-track> around the control: unlinked, no warning (as today)', ...)
it("inside an app element's shadow root inside the content: linked", ...)
  // a div with attachShadow({mode:'open'}) in the slot="controls" div; button in its shadow root
it('a control that is a direct child of <daw-editor> is unlinked', ...)
it('a <daw-track> in no editor: its declaration, disabled', ...)     // muted attr → aria-pressed true, disabled
it('moved out of the <daw-track>: unlinked', ...)                   // document.body.append(el)
it('its <daw-track> appended to another editor: linked there', ...) // b.append(trackEl); click → b.tracks[0].muted
it("the <daw-track> removed and its removal undone: unlinked (the track returns with no element)", ...)
it('no MutationObserver is made for a nested link', ...)
  // spy on globalThis.MutationObserver constructor around place(); 0 calls from the element
```

And in `daw-track-buttons-upgrade-order.test.ts`:

```ts
it('nested in a <daw-track> defined after it: links once daw-track is defined', ...)
```

- [ ] **Step 2: Run them and see the linking ones fail**

Run: `(cd packages/dawcore && npx vitest run src/__tests__/daw-track-nesting.test.ts src/__tests__/daw-track-buttons-upgrade-order.test.ts)`
Expected: FAIL in "links to it", "draws the name", "app element's shadow root", "appended to another editor", "in no editor", "defined after it", "the track's own editor", "appended to that editor" and the two warning cases (unlinked and silent today); the other unlinked cases pass.

- [ ] **Step 3: Implement `_resolveNested()`**

Walk `node = this.parentNode`; at a `ShadowRoot` continue from `.host`; stop with null at an element whose `localName === 'daw-editor'` or at null; at the first `localName === 'daw-track'`: not upgraded → `_whenDefined('daw-track')` when `customElements.get('daw-track')` is undefined, return null; upgraded → `trackEditor = target.closest('daw-editor')`; when `this.editor` is set: not a `<daw-editor>` → the warning `_resolveTrackId` gives today, null; `!== trackEditor` → record the Q1 warning, null; then `{ trackId: target.trackId, host: this._hostOf(trackEditor), trackEl: target }`. No `_remembered` (the control leaves with its track's element). Nothing new in `connectedMoveCallback`: it already calls `_relink`.

- [ ] **Step 4: Run the two files, then the whole dawcore suite**

Run: `(cd packages/dawcore && npx vitest run src/__tests__/daw-track-nesting.test.ts src/__tests__/daw-track-buttons-upgrade-order.test.ts)` → PASS
Run: `(cd packages/dawcore && npx vitest run)` → all pass (the strip's elements link by `trackId` + `editor`; nothing changes for them).

- [ ] **Step 5: Mutation-check** — test `trackId !== null` instead of truthiness (the Q3 test fails); give the warnings from `_relink` instead of `updated()` (the one-task test fails); drop the Q5 warning (its test fails); return `null` from `_resolveNested` (the linking tests fail); drop the `ShadowRoot` → `host` step (the app-shadow-root test fails); drop the `daw-editor` stop (the direct-child test fails); drop the `this.editor !== trackEditor` check (the "another editor" test fails).

- [ ] **Step 6: Commit** — `feat(dawcore): a control nested in a <daw-track> links to it (#484)`

---

### Task 2: `<daw-track>` gets a shadow root with `<slot name="controls">`

**Files:**
- Create: `packages/dawcore/src/interactions/controls-rows.ts`
- Modify: `packages/dawcore/src/elements/daw-track.ts` (remove `createRenderRoot` at 246-249, add `render()` and the slotchange listener); `packages/dawcore/src/interactions/element-links.ts` (`ElementLinkHost`); `packages/dawcore/src/elements/daw-editor.ts` (implement the new host method)
- Test: `packages/dawcore/src/__tests__/daw-track-controls-slot.test.ts` (new)

**Interfaces:**
- Produces:
  - `export function hasControlsContent(trackEl: Element): boolean` in `controls-rows.ts`: `(trackEl.shadowRoot?.querySelector('slot')?.assignedElements().length ?? 0) > 0` (strict TS: TS18048 without the `?? 0`), false when there is no shadow root or no slot yet.
  - `ElementLinkHost._controlsContentChanged(): void` (no parameter: the editor uses none, and an unused one fails lint); the editor's implementation calls `this.requestUpdate()` and nothing else (no flag).
  - `<daw-track>` renders `html\`<slot name="controls" @slotchange=${this._onControlsSlotChange}></slot>\``; the handler calls `linkHostOf(this)?._controlsContentChanged()`.

- [ ] **Step 1: Write the failing tests**

```ts
it('a <daw-track> has an open shadow root holding one <slot name="controls"> and nothing else', ...)
it('hasControlsContent: false with no content, true with a slot="controls" child', ...)
it('hasControlsContent: false for a <daw-track> not rendered yet', ...) // document.createElement, not connected
it('adding a slot="controls" child tells the editor', ...)
  // spy on editor._controlsContentChanged; append child; await tick → called once
it('removing the slot attribute tells the editor, and hasControlsContent turns false', ...)
it('<daw-clip> children are still found by querySelectorAll and closest("daw-track")', ...)
it('a property change still fires daw-track-update to the editor', ...) // name set before entry → editor.tracks name
it('two slot="controls" children: both assigned to the track\'s slot, in DOM order', ...)
```

happy-dom 21 fires `slotchange` for an added child and for a removed `slot` attribute (Fable's probe), but NOT for content present at the track's first render (each browser fires one there): the editor's own render covers that case, so no test here relies on it.

- [ ] **Step 2: Run, see them fail** — `(cd packages/dawcore && npx vitest run src/__tests__/daw-track-controls-slot.test.ts)`; Expected: FAIL (no shadow root; `controls-rows` missing).

- [ ] **Step 3: Implement** the three pieces in **Interfaces**. Update the comment over the old `createRenderRoot` ("Light DOM so <daw-clip> children are queryable") to say the children stay light-DOM children and only `slot="controls"` content is drawn.

- [ ] **Step 4: Run the file, then the whole dawcore suite** → PASS. A test that expected free text inside a `<daw-track>` to render fails by design: rewrite it to the new rule (not drawn) and list it in the commit body.

- [ ] **Step 5: Mutation-check** — remove the `@slotchange` binding; make `hasControlsContent` return `false`.

- [ ] **Step 6: Commit** — `feat(dawcore): <daw-track> draws only its slot="controls" content (#484)`

---

### Task 3: The editor's rows and manual slot assignment

**Files:**
- Modify: `packages/dawcore/src/elements/daw-editor.ts`: `static shadowRootOptions`; styles (near `.controls-column`, 1169-1176); the column template (5056-5084); the trailing `<slot>` (5322); `updated()` (2141); `connectedCallback` (1890); the `_childObserver` callback (1922)
- Modify: `packages/dawcore/src/interactions/controls-rows.ts` (add `assignEditorSlots`, `customRowTrackIds` helpers)
- Test: `packages/dawcore/src/__tests__/daw-editor-controls-rows.test.ts` (new); update `daw-editor-layout.test.ts:121` (the column's first child is now `.controls-row`) and `daw-editor-layout.test.ts:136-143` (the row heights are now on the `.controls-row` wrappers, not the strips)

**Interfaces:**
- Consumes: `hasControlsContent` (Task 2); `_trackLinkState`, `_trackElements`, `selectedTrackId` (editor).
- Produces:
  - `static shadowRootOptions = { ...LitElement.shadowRootOptions, slotAssignment: 'manual' as const }`.
  - Every track row: `<div class="controls-row" part="controls-row" data-track-id=${id} style="height: ${h}px">` holding the strip (as today, with `exportparts` and `.reorderable`) or, for a custom row, `<slot data-track-id=${id}></slot>` plus `@pointerdown` / `@focusin` that set `this.selectedTrackId = id`.
  - A custom row: `el = _trackElements.get(id)`, `el.parentNode === this`, `_trackLinkState(id) === 'live'`, `hasControlsContent(el)`. A track with content whose element is not a direct child gets the strip and one `warnOnce` naming the rule (Q2).
  - `export function assignEditorSlots(editor: HTMLElement, trailing: HTMLSlotElement, rows: ReadonlyArray<readonly [HTMLSlotElement, Element]>, hidden: ReadonlySet<Node>): void`: assigns each row slot its track element, and the trailing slot every child node of `editor` that is an Element or a Text, not assigned to a row and not in `hidden` (Comments and processing instructions skipped). `hidden` = the `<daw-track>` direct children with controls content and no custom row (decision 1).
  - `updated()` builds `rows` from `.controls-row > slot[data-track-id]` in the shadow root and calls `assignEditorSlots` FIRST, before the scroll-sync and spectrogram code: the spectrogram block returns early when the viewport is unchanged (`daw-editor.ts:2164`), and an assignment placed after it would be skipped.
  - The `_childObserver` callback calls `this.requestUpdate()` when any record's `target === this`; `connectedCallback` calls `this.requestUpdate()` (a child appended while the editor was out of the document gets assigned; the assignment of children already there survives a reparent in all three engines, Fable's run).
  - CSS: `.controls-row { box-sizing: border-box; border-bottom: 1px solid rgba(255, 255, 255, 0.05); background: var(--daw-controls-background, #0f0f1a); overflow: hidden; }`, `.controls-row > daw-track-controls { height: 100%; border-bottom: 0; background: none; }` (outer rules win over the strip's `:host`), and the `::slotted(daw-track)` rule from Global Constraints. The strip's own `:host` border and background stay for a strip used alone.

- [ ] **Step 1: Write the failing tests** (`mountEditor` with an adapter, two MIDI tracks `#a` with `<div slot="controls"><button class="fx">FX</button></div>` and `#b` without)

happy-dom 21's `assign()` is not the platform's (Fable's probe): it only appends, never clearing a slot's earlier nodes, and it does not throw for a Comment. So no unit test reads `assignedNodes()` to prove a node is NOT assigned. The tests spy on `HTMLSlotElement.prototype.assign` and assert the arguments of the LAST call per slot (`lastAssign(slot)`, a helper in the test file); "not drawn" is checked in Chromium (Task 6). `assignEditorSlots` itself is tested on its arguments with real slot elements.

```ts
// assignEditorSlots on its own:
it('assignEditorSlots: each row slot gets its track; trailing gets the other Element and Text children', ...)
it('assignEditorSlots: no Comment among the trailing arguments', ...)              // Review Focus 1
it('assignEditorSlots: a hidden track is in no call', ...)
// the editor:
it('a live track with controls content gets a slot row; lastAssign(its slot) is [trackA]; the other a strip', ...)
it('every row is a .controls-row with part="controls-row", data-track-id and the track height', ...)
it('lastAssign(trailing) holds the other children, text nodes included, and not the custom-row track', ...)
it('a child appended to the editor later is in lastAssign(trailing)', ...)
it('the same with a render-mode="spectrogram" track and an unchanged viewport', ...)   // the early return in updated()
it('an HTML comment among the children: nothing thrown, the rows render', ...)
it('content added to a strip track switches its row; removing it switches back', ...)
it('content added and removed in the same task ends as a strip, nothing thrown', ...) // Review Focus 3
it('a waiting track (no adapter) with content: no row; not in lastAssign(trailing)', ...)
it('a detached track (Undo of its arrival) with content: no row; not in lastAssign(trailing)', ...)
it('a handed-in arrangement holding a page track id: strip row; the track in no last assign', ...)
  // createArrangement with createTrack({ id: trackA.trackId … }) as daw-editor-shared-ids.test.ts does
it('the page removes a custom-row track, then Undo: a strip row, no error', ...)     // Review Focus 4
it('editor.removeTrack(id) of a custom-row track: the element and the row go', ...)
it('a <daw-track> inside a page <div> in the editor: a strip row and one warning', ...) // Review Focus 5, Q2
it('a <daw-track-controls> in the content: the row is custom (a slot), not the editor\'s own strip; a pointerdown on the row selects', ...) // Q4
it('a child appended while the editor is out of the document is in lastAssign(trailing) after re-append', ...)
it('a pointerdown on a custom row selects its track; a focusin too', ...)
  // dispatched on the .controls-row itself: happy-dom does not route events from manually slotted nodes (Task 6 runs the real path)
```

- [ ] **Step 2: Run, see them fail** — `(cd packages/dawcore && npx vitest run src/__tests__/daw-editor-controls-rows.test.ts)`; Expected: FAIL (no `.controls-row`).

- [ ] **Step 3: Implement** the pieces in **Interfaces**. Keep the template's per-row branch small: one `_renderControlsRow(t, custom: boolean)` method.

- [ ] **Step 4: Run the file, then the whole dawcore suite** → PASS. `daw-track-controls`-based assertions elsewhere still find the strips (descendants of the wrappers); fix those that read the column's direct children or a row's inline style (the two `daw-editor-layout.test.ts` cases above).

- [ ] **Step 5: Mutation-check** — drop the `target === this` render request (appended-child test fails); drop `hidden` from `assignEditorSlots` (waiting/detached/handed-in tests fail); drop the `'live'` condition (handed-in test fails); drop the Comment filter (comment test fails); drop the `connectedCallback` request (the appended-while-out test fails); move the assignment after the spectrogram block (the spectrogram test fails).


- [ ] **Step 6: Commit** — `feat(dawcore): slot="controls" replaces a track's row in the controls column (#484)`

Between Task 3 and Task 4 the drag still translates the strips, now inside `overflow: hidden` wrappers: the unit suite stays green, but run no e2e and take no screenshot of a drag until Task 4 is in.

---

### Task 4: The reorder drag moves `.controls-row` wrappers

**Files:**
- Modify: `packages/dawcore/src/interactions/track-reorder-handler.ts:56-67` (collect `.controls-row`, read `el.dataset.trackId`); its header comment
- Modify: `packages/dawcore/src/__tests__/helpers/editor-harness.ts` (`stubTrackRowRects`: match `this.classList?.contains('controls-row')`, rows from `.controls-column .controls-row`; update its doc comment)
- Test: `packages/dawcore/src/__tests__/track-reorder-handler.test.ts` (rows become `div.controls-row` with `data-track-id`), `daw-editor-drag-guard.test.ts:136`, `track-control-host.test.ts:329-333` (reads the strips' `style.transform` during a drag: read the wrappers'); new cases in `daw-editor-controls-rows.test.ts`. `daw-editor-reorder.test.ts:273` needs no change (it finds a strip's move button).

**Interfaces:**
- Consumes: the `.controls-row[data-track-id]` wrappers (Task 3).
- Produces: `TrackReorderHandler` rows are the wrappers; `draggedTrack.order` reads their `data-track-id`s. Movement-from-anchor targeting and the zero-height refusal unchanged.

- [ ] **Step 1: Write the failing tests** (in `daw-editor-controls-rows.test.ts`, with `stubTrackRowRects()` and `track-reordering`)

```ts
it('a <daw-track-grip> in a custom row starts the drag; release past the next row reorders', ...)
it("another track's drag shifts the custom row (its wrapper's transform)", ...)
it('the content of slot="controls" removed mid-drag of its own grip: cancelled, the next grab works', ...)
```

- [ ] **Step 2: Run, see them fail** — the custom row has no strip, so the handler finds no row for it today.

- [ ] **Step 3: Implement** the collection change and the harness change.

- [ ] **Step 4: Run the handler, drag-guard, track-control-host, reorder and controls-rows files, then the whole suite** → PASS.

- [ ] **Step 5: Mutation-check** — collect `daw-track-controls` again (the custom-row grip test fails).

- [ ] **Step 6: Commit** — `feat(dawcore): the reorder drag moves the controls rows, custom ones included (#484)`

---

### Task 5: Example page with custom rows

**Files:**
- Create: `examples/dawcore-native/controls-slot.html` (HTML style matched by hand; not prettier-formatted)
- Modify: `examples/dawcore-native/index.html` (a link after `mixer.html`), root `README.md` (the dawcore-native page list, after `mixer.html`)

**Interfaces:**
- Produces, for Task 6: `<daw-editor id="editor" track-reordering clip-headers>` with the adapter set as `multiclip.html` does (`new NativePlayoutAdapter(audioCtx)`, lines 134-139), and audio from `website/static/media/audio/AlbertKader_Whiptails/` (no vocal stem exists there):
  - `#lead` (Synth 1, `09_Synth1.opus`): `<div slot="controls" class="row">` with `<daw-track-grip>`, `<daw-track-name>`, `<daw-mute-button>`, `<daw-solo-button>`, `<daw-volume-slider class="wide">`, a `<button class="fx" popovertarget="fx-lead">FX</button>` and a `<div popover id="fx-lead">` (a menu in the top layer, as the column clips `position: fixed`);
  - `#drums` (Kick, `03_Kick.opus`): `<div slot="controls">` holding `<app-row>`, a custom element defined in the page script whose open shadow root holds `<daw-track-name>`, `<daw-mute-button>` and `<daw-remove-track-button>` (decision 4);
  - `#pad` (Synth 2, `10_Synth2.opus`): `<div slot="controls" class="strip-plus">` holding a `<daw-track-controls>` (page CSS `height: 100%`, `reorderable` set from the script) and a page `<button>` beside it (Q4);
  - `#bass` (Bass, `07_Bass1.opus`): no controls content (the editor's strip);
  - page CSS: `@container (max-height: 70px) { .row .wide { display: none; } }`, and a `wave-height` control so the rule can be seen to switch;
  - a button "Strip for Lead" that removes `#lead`'s content and puts it back (the row switches).

- [ ] **Step 1: Write the page and open it** — `pnpm exec vite --config examples/dawcore-native/vite.config.ts --port 5283 --strictPort` (run in the background), then in the Playwright MCP browser load `http://localhost:5283/controls-slot.html`, wait for the four rows, take a screenshot, and check: the custom rows sit in the column level with their lanes, the strips look as on `multiclip.html`, the FX popover opens above the editor, the toggle switches the row. Also compare a strip row's compact switch with `multiclip.html` at the same `wave-height` (pan hidden at 89 px rows, volume at 73).

- [ ] **Step 2: Commit** — `docs(dawcore): an example page with custom track-controls rows (#484)`

---

### Task 6: E2E — the lifecycle table in Chromium, the container query in three engines

**Files:**
- Create: `e2e/dawcore-controls-slot.spec.ts`
- Modify: `e2e/dawcore-track-grip.spec.ts:34` (`rows` → `page.locator('daw-editor .controls-row')`; the transform assertions now read the wrapper); `ROUTES` in `e2e/global-setup.ts` only if it lists dawcore-native pages (check)

**Interfaces:**
- Consumes: `controls-slot.html` (Task 5); `dragDownOneRow` / `boxOf` helpers (copy from `dawcore-track-grip.spec.ts`, do not import across specs); the `/@fs${path}` import of the engine source for a handed-in arrangement (`e2e/dawcore-arrangement.spec.ts:140-143`).

- [ ] **Step 1: Write the tests** (one `test` per lifecycle row run here; each asserts the live property or the box, not only a class)

```ts
test('the custom row is drawn in the column: its content box inside the row box, level with the lane', ...)
test('content taller than the track: the row keeps the lane height (clipped)', ...)   // Review Focus 2
test('a pointerdown on a page button in a custom row selects its track', ...)        // editor.selectedTrackId
test('Tab into a page button in a custom row selects its track (focusin)', ...)
test('the grip in a custom row reorders; another drag shifts the custom row', ...)
test('the content removed mid-drag of its own grip: rows back, nothing reorders, next drag works', ...)
test('content added to a strip track switches the row; the slot attribute removed switches back', ...)
test('moveBefore() of a <daw-track> with nested controls: its row moves; the controls act on it', ...)
test('the <daw-track> appended to a second editor: its row moves; nested controls act there', ...)
  // second editor: new (first.adapter.constructor)(new AudioContext())
test('editor reparented: the custom rows come back with their content', ...)
test('a handed-in arrangement holding a page id: the strip; the content not drawn', ...)
// "not drawn" = the content's box is 0 x 0 (happy-dom cannot show it, Task 3):
test('a waiting track (adapter set later) with content: no row; the content not drawn; drawn in its row after entry', ...)
test('a detached track (Undo of its arrival) with content: no row; the content not drawn', ...)
test('the page removes a custom-row track, then Undo: a strip row for the track', ...)
test('editor.removeTrack(id) of a custom-row track: the element and the row go', ...)
test('a <span> appended to the editor later is drawn (trailing slot)', ...)
test('an HTML comment among the editor children: the rows and the custom row are drawn', ...)
test('a control directly in <daw-track> (outside slot="controls"): linked (acts on the track), not drawn', ...)
test('a <daw-track> wrapped in a page <div> inside the editor: strip row, one warning, content drawn below the rows', ...)
test('the controls in <app-row> (an app shadow root) act on #drums', ...)
test('a <daw-track-controls> in slot="controls" with a page button beside it: drawn at the row height; its mute acts on the track', ...) // Q4
test('container query: .wide hidden at a short row, shown at a tall one', ...)
  // In page.evaluate: a SECOND <daw-editor> (adapter: new (first.adapter.constructor)(new AudioContext()))
  // holding only a MIDI <daw-track> with no clips, so no audio and no peak worker is involved
  // (WebKit loads no audio tracks, skill e2e-playwright); its content <span class="wide">;
  // wave-height changed through the 70 px boundary; getComputedStyle(span).display.
```

- [ ] **Step 2: Prove the tests can see the bug** — under the running Vite server (5283), break one guarded line at a time (the `'live'` condition, `hidden` in `assignEditorSlots`, the Comment filter, the wrapper's `overflow: hidden`, the handler's `.controls-row` collection) and run the matching test; each fails; restore with `git diff` empty for `packages/`.

- [ ] **Step 3: Run the dawcore specs in Chromium**

Run: `DAWCORE_NATIVE_PORT=5283 npx playwright test e2e/dawcore-controls-slot.spec.ts e2e/dawcore-track-grip.spec.ts e2e/dawcore-drag-undo-escape.spec.ts e2e/dawcore-mixer-elements.spec.ts e2e/dawcore-keyboard-focus.spec.ts --repeat-each 5 --workers 8`
Expected: all pass, every repeat.

- [ ] **Step 4: The container query in Firefox and WebKit** — a temporary config in the scratchpad that spreads `playwright.config.ts`, sets `testDir` and `globalSetup` to absolute paths (`playwright.config.ts:24,27` resolve relative to the config file), and sets `projects` to Chromium, `devices['Desktop Firefox']` and `devices['Desktop Safari']`; run only the container-query test with `-g 'container query'`. Expected: pass in all three. Delete the config; record the result for the PR text.

- [ ] **Step 5: Commit** — `test(dawcore): custom controls rows in a real browser (#484)`

---

### Task 7: Documentation and changeset

**Files:**
- `packages/dawcore/COMPONENTS.md`: Linking (331): the third resolution and its order, and `editor` without `trackId` (links by nesting only to a track in that editor, else unlinked with a warning); a `trackId` of `''` or `undefined` counts as not set (Q3); `<daw-track>`'s data-element sentences (94, 490, 508): a shadow root with one `controls` slot, `<daw-clip>` children stay light-DOM children, other content is not drawn; the strip section (290): `slot="controls"` replaces it, and a `<daw-track-controls>` placed in that content (Q4: no `trackId`, links by nesting; the page gives it `height: 100%` and sets `reorderable`); the editor's parts: `controls-row`; "What the column does to custom content" (wheel, clipping and top-layer menus, focus to `<body>` when the row goes)
- `packages/dawcore/README.md`: the linking paragraph and the strip paragraph (532); "Upgrading": a new entry "Content inside a `<daw-track>` is no longer drawn" (Find: non-`<daw-clip>` children of `<daw-track>`; Replace with: put it outside the editor, or in `slot="controls"`), and that a `slot` attribute on a direct child of `<daw-editor>` is ignored
- `packages/dawcore/CLAUDE.md`: Architecture (5) and "Lit/TypeScript Requirements" (205); "Embedding Gotchas" (81): manual slot assignment, `<daw-track>`'s shadow root, what the column does to custom content
- `packages/dawcore/notes/elements.md`: "Data elements (light DOM)" (7) and the "Slot text leak" note (17: a `<daw-track>`'s text is no longer drawn; the annotation elements still self-hide); the Track Controls notes
- `docs/specs/web-components-migration.md`: "Slots" (822, drop the "not implemented" note), "Custom Controls and Linking by Id" (840), and the "Element Lifecycle" table (1504): the PR 2 rows
- `packages/dawcore/notes/testing.md`: happy-dom 21's slots: `assign()` only appends and never clears a slot's earlier nodes, does not throw for a Comment; no `slotchange` for content present at first render; the composed path of an event from a manually slotted node skips the slot (assert last `assign` calls; check "not drawn" and event paths in Chromium)
- `website/static/llms.txt:34`, `website/docs/llm-reference.md` (the control elements' linking; `<daw-track>`'s slot)
- `PROJECT_STRUCTURE.md` (by hand): `controls-rows.ts` if the dawcore interactions files are listed
- `.changeset/dawcore-controls-slot.md` (new, `'@dawcore/components': patch`); grep the pending `.changeset/dawcore-track-control-*.md` for nesting or "unlinked inside" and correct them

- [ ] **Step 1: Write the changes**; check each new sentence against its source line.
- [ ] **Step 2: Grep for what PR 2 makes wrong** — `git grep -n -i -e 'light dom' -e 'not implemented' -e 'createRenderRoot' -- packages/dawcore docs website/docs website/static README.md`, and `git grep -n 'daw-track-controls' -- e2e packages/dawcore/src/__tests__` for row measurements left on the strip. Every hit is either correct or fixed.
- [ ] **Step 3: Build the site** — `pnpm --filter website build` → exit 0, no broken links.
- [ ] **Step 4: Commit** — `docs(dawcore): slot="controls" and linking by nesting (#484)`

---

## After the tasks (not a task)

Open the PR against `dev` ("Part 2 of 2 for #484", which closes it: write `closes #484` and check `gh pr view <n> --json closingIssuesReferences`), run the review rounds (skill `review-rounds`) until clean, run `revise-claude-md`, then `git rm docs/specs/2026-11-29-track-controls-slot-design.md docs/plans/2026-11-30-track-controls-slot-pr2.md` before asking to merge.
