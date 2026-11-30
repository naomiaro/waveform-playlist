# Custom track-controls rows, PR 1: the strip's last parts as elements — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Four new linked elements (`<daw-track-name>`, `<daw-remove-track-button>`, `<daw-move-track-button>`, `<daw-track-grip>`), `<daw-track-controls>` rebuilt from the eight elements, the three strip request events removed, and the `untitledTrack` word with empty stored names (decisions 2, 3, 5, 7, 8 of the spec).

**Architecture:** The linking half of `TrackControlElement` moves into a `TrackLinkedElement` base that all eight elements share. The new elements read the track's name, position and the editor's `trackReordering` through `TrackControlHost` and act through the editor's public `removeTrack` / `reorderTrack` and one new internal drag method; nothing is copied, nothing is dispatched for the editor to act on. PR 2 (`slot="controls"`, nesting) is planned after this merges.

**Tech Stack:** Lit 3 custom elements (`@dawcore/components`), TypeScript, vitest + happy-dom 21, Playwright (Chromium) e2e against the dawcore-native Vite example.

**Spec:** `docs/specs/2026-11-29-track-controls-slot-design.md` (read it with this plan; decisions are cited by number).

Reviewed by Fable at `d7345e40`; this version folds that review in.

## Global Constraints

- The library writes no attribute on a page element and moves no page element (#848).
- No second copy of anything a control draws: name, index, count, reorder flag are read from the editor at render and again at click time (#966).
- Every word drawn or spoken comes from `editor.trackControlStrings`, else English (#808/#910). New word: `untitledTrack`, default `'Untitled'`.
- An empty or whitespace `untitledTrack` keeps the default; a non-string warns once (`[dawcore] trackControlStrings.untitledTrack is not a string; the default is used`) and keeps the default. It is not added to `supplied`.
- `untitledTrack` is drawn/spoken for a track with state whose name is `''`. A mix control with no state (unlinked, or linked to a removed track) speaks its word alone and calls no label function, as today. A new action button with no state speaks its strings function with `untitledTrack` (no trailing space, no call with `''`).
- Spoken name of a mix control for a nameless track with state: `${word}, ${untitledTrack}` (`Mute, Untitled`); label functions are called with `untitledTrack` (decision 8).
- A track declared or added without a name stores `''` (decision 7): the literals at `daw-editor.ts` 1539, 1620, 3036, 3823, 3992, 4047.
- Developer messages keep the English word for an empty name: the three console warnings (`daw-editor.ts` 2450, 2531, 2558, unchanged) and the clip error messages, which gain `|| 'Untitled'` where they take the stored name: `daw-editor.ts` 1694, 1695, 2635, 2729, 2779 and `track-entry.ts` 237, 251 (`on audio track "Untitled"`, not `track ""`).
- Clip header fallback (`daw-editor.ts` 4930 in `_renderPlaceholder`, 5214 in `render`): `clip.name || trackName || untitledTrack`, the word read from the editor's resolved strings (4930 is outside `render`'s `strings` at 4970: read `this._trackControlStrings()` there).
- Move buttons and grip disabled when: no state; no editor; index -1; at the first (up) / last (down) index; `editor.trackReordering` false (decision 5). Remove disabled when no state or no editor.
- Removed in this PR: `daw-track-remove`, `daw-track-reorder`, `daw-track-reorder-grab` (DawEventMap entries; `DawTrackRemoveDetail`, `DawTrackReorderDetail`, `DawTrackReorderGrabDetail`; the `index.ts:120` export of `DawTrackRemoveDetail`; editor listeners at `daw-editor.ts` 1877, 1891, 1892 and handlers 2420, 3962, 3966); the strip's `trackName`, `trackIndex`, `trackCount`, `strings` properties.
- The strip draws what it draws today (design goal 2): the new elements carry the strip's current look per element (below), and Task 6 compares screenshots.
- Changesets: `@dawcore/components` is zerover: `patch` only.
- Format only the files changed (`npx prettier --write <paths>`); `prettier --check` a file at its own path first. Run each check as its own command; never chain a commit after a check. `$SCRATCH` is the session scratchpad.
- Port 3000: `lsof -nP -iTCP:3000 -sTCP:LISTEN` before `pnpm build` / `pnpm test`; if something you did not start listens, use `cd website && pnpm exec docusaurus start --port 3077 --no-open` and `PORT=3077 pnpm test`.

## Review Focus

1. **A framework re-renders the grip mid-drag** (element removed, or moved, while the pointer is down): the drag cancels and later grabs work. Tests in Task 4.
2. **Two clicks on a move button before Lit re-renders** (one task): each click reads the position at click time. Test in Task 4 (spy on `reorderTrack`: three clicks on `down` of the first of three tracks → two calls).
3. **A second click on a remove button after its track is gone** (double-click on an element-less track): no second `removeTrack`, no warning. Test in Task 3.
4. **`track-reordering` toggled through the attribute**: grip and move buttons on the page redraw, and turning it off mid-drag cancels. Tests in Tasks 2 and 4.
5. **A mix control linked to a removed track while the app has label functions**: it speaks the word alone and the app's function is never called with `''`. Test in Task 1.

---

### Task 1: `untitledTrack` word, empty stored names, spoken step 5

**Files:**
- Modify: `packages/dawcore/src/elements/track-control-strings.ts` (interface, `DEFAULT_TRACK_CONTROL_STRINGS`, `resolveTrackControlStrings`; doc comments "The strip's remove button" etc. → "The remove button")
- Modify: `packages/dawcore/src/elements/track-control-element.ts:412-423` (`_spokenName`)
- Modify: `packages/dawcore/src/elements/daw-editor.ts` 1539, 1620, 3036, 3823, 3992, 4047 (store `''`); 1694, 1695, 2635, 2729, 2779 (`|| 'Untitled'` into the error builders); 4930, 5214 (clip header fallback); 5049 (strip binding: `.trackName=${t.descriptor?.name ?? ''}`)
- Modify: `packages/dawcore/src/interactions/track-entry.ts` 237, 251 (`descriptor.name || 'Untitled'` into the error builders)
- Modify: `packages/dawcore/src/elements/daw-track-controls.ts:259` (`this.trackName || this.strings.untitledTrack`)
- Test: `packages/dawcore/src/__tests__/track-control-strings.test.ts`, `daw-track-buttons.test.ts`, `daw-track-controls.test.ts`, `daw-editor-update-track-options.test.ts` (79-95), `daw-track-buttons-upgrade-order.test.ts:63`, and any other file `grep -rln "Untitled" packages/dawcore/src/__tests__` lists

**Interfaces:**
- Produces: `DawTrackControlStrings.untitledTrack: string`; `ResolvedTrackControlStrings.untitledTrack: string` (always set).

- [ ] **Step 1: Write the failing tests**

In `track-control-strings.test.ts`:
```ts
it('untitledTrack defaults to Untitled and takes the app word', () => {
  const el = document.createElement('div');
  expect(resolveTrackControlStrings(undefined, el).untitledTrack).toBe('Untitled');
  expect(resolveTrackControlStrings({ untitledTrack: 'Sans titre' }, el).untitledTrack).toBe('Sans titre');
});
it('an empty or whitespace untitledTrack keeps the default; a non-string warns once', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const el = document.createElement('div');
  expect(resolveTrackControlStrings({ untitledTrack: '' }, el).untitledTrack).toBe('Untitled');
  expect(resolveTrackControlStrings({ untitledTrack: '  ' }, el).untitledTrack).toBe('Untitled');
  expect(resolveTrackControlStrings({ untitledTrack: 3 as never }, el).untitledTrack).toBe('Untitled');
  expect(warn).toHaveBeenCalledTimes(1);
  expect(String(warn.mock.calls[0][0])).toContain('trackControlStrings.untitledTrack is not a string');
});
it('untitledTrack is not recorded in supplied', () => {
  const el = document.createElement('div');
  expect(resolveTrackControlStrings({ untitledTrack: 'X' }, el).supplied.size).toBe(0);
});
```
In `daw-track-buttons.test.ts` (each of `KINDS`):
- a linked nameless track (`<daw-track id="kick" kind="midi">`, no `name`) speaks `${english}, Untitled`;
- with `editor.trackControlStrings = { untitledTrack: 'Sans titre', muteLabel: (n) => 'Couper ' + n }` the mute button speaks `Couper Sans titre`;
- an unlinked button still speaks the word alone (`Mute`);
- Review Focus 5: a mute button with `trackId` + `editor` on a track then removed with `editor.removeTrack(id)`, `muteLabel` spied, speaks `Mute` and the spy was never called with `''`.

In the editor tests:
- a `<daw-track>` with no `name` reads `trackEl.name === ''` before and after it enters, and `editor.tracks[0].name === ''`;
- `addTrack({ src })` and `updateTrack(id, { name: '' })` store `''` (update the existing `'Untitled'` expectations in `daw-editor-update-track-options.test.ts` and `daw-track-buttons-upgrade-order.test.ts:63`);
- the strip of a nameless track draws `Untitled`, and `Sans titre` after `trackControlStrings = { untitledTrack: 'Sans titre' }`;
- a clip with no name on a nameless track has the header text `Untitled`;
- a `daw-clip-error` for a kind mismatch on a nameless audio track says `on audio track "Untitled"`.

- [ ] **Step 2: Run them to verify they fail**

Run: `(cd packages/dawcore && npx vitest run src/__tests__/track-control-strings.test.ts src/__tests__/daw-track-buttons.test.ts src/__tests__/daw-track-controls.test.ts src/__tests__/daw-editor-update-track-options.test.ts src/__tests__/daw-track-buttons-upgrade-order.test.ts)` plus the editor test files the new name tests went into.
Expected: FAIL on the new assertions.

- [ ] **Step 3: Implement**

`untitledTrack` is resolved beside `WORD_KEYS` (same empty/non-string rules) but outside `supplied`. In `_spokenName`, `trackName` becomes `this._state ? (this._state.name || strings.untitledTrack) : ''`, read after `strings`; the guard `trackName ? strings[LABEL_OF[key]]?.(trackName) : undefined` STAYS (it is what keeps a stateless control from calling the app's function with `''`), and its comment becomes "No label function without a track: the word alone". Change the six storing literals to keep `''`; add `|| 'Untitled'` at the seven error-builder call sites.

- [ ] **Step 4: Run the package suite**

Run: `(cd packages/dawcore && npx vitest run > "$SCRATCH/t1.log" 2>&1; echo "exit $?")`, then read the summary line of the log.
Expected: `exit 0`, all pass.

- [ ] **Step 5: Commit**

`git add` the changed files; message `feat(dawcore): untitledTrack word; a nameless track stores an empty name (#484)`, the updated expectations listed in the body, ending with the `Co-Authored-By` line.

---

### Task 2: `TrackLinkedElement` base and the editor's new host methods

**Files:**
- Create: `packages/dawcore/src/elements/track-linked-element.ts`
- Modify: `packages/dawcore/src/elements/track-control-element.ts` (keeps the mix part: `_update`, `_content`, `_contentObserver`, `_visibleWord`, `_spokenName`, `delegatesFocus`; extends `TrackLinkedElement`)
- Modify: `packages/dawcore/src/interactions/track-control-host.ts` (new members below; doc comment lists the eight elements)
- Modify: `packages/dawcore/src/interactions/track-reorder-handler.ts` (`cancelFrom`, movement targeting)
- Modify: `packages/dawcore/src/elements/daw-editor.ts:232` (`class DawEditorElement extends LitElement implements TrackControlHost`, so a missing member fails typecheck), `:370` (`trackReordering` accessor), plus the host methods
- Test: `packages/dawcore/src/__tests__/track-control-host.test.ts`, `track-reorder-handler.test.ts`

**Interfaces:**
- Produces, in `track-linked-element.ts`:
  ```ts
  export abstract class TrackLinkedElement extends LitElement {
    for: string; trackId: string | null; editor: Element | null; label: string;
    _relink(records?: readonly MutationRecord[]): void;               // @internal, unchanged behaviour
    protected get _state(): TrackControlState | null;
    protected get _writable(): boolean;
    protected get _strings(): ResolvedTrackControlStrings;
    protected get _linkedHost(): TrackControlHost | null;              // link.host
    protected get _linkedTrackId(): string | null;                     // link.trackId
    protected get _trackName(): string;                                // '' with no state; else state.name || strings.untitledTrack
    protected _setState(name: string, on: boolean): void;
  }
  ```
  Connect / move / disconnect hooks stay overridable (subclasses call `super`). Task 1's `_spokenName` switches to `this._trackName` here.
- Produces, on `TrackControlHost` (the real editor is the only implementer; tests use real editors):
  ```ts
  readonly trackReordering: boolean;
  _trackPosition(trackId: string): { index: number; count: number }; // index -1 when not in the arrangement played
  removeTrack(trackId: string): void;
  reorderTrack(trackId: string, toIndex: number): void;
  _beginTrackReorder(trackId: string, e: PointerEvent, gripEl: HTMLElement): void;
  _cancelTrackReorderFrom(gripEl: HTMLElement): void;
  ```
- Produces, on `TrackReorderHandler`: `cancelFrom(gripEl: HTMLElement): void` (cancels only when the active drag's grip is `gripEl`); targeting by the pointer's movement (below).

- [ ] **Step 1: Write the failing tests**

`track-control-host.test.ts`:
- `_trackPosition` gives `{ index: 1, count: 2 }` for the second of two entered tracks and `{ index: -1, count: 2 }` for a waiting one.
- With a `_subscribeTrackControls` listener spied: `editor.trackReordering = true` → 1 call; `setAttribute('track-reordering', '')` → 0 more (same value); `removeAttribute('track-reordering')` → 1 more; `setAttribute('track-reordering', '')` → 1 more.
- `_beginTrackReorder` does nothing when `trackReordering` is false, and nothing on a disconnected editor (`_trackReorderDrag.isActive` stays false).
- Turning `trackReordering` off while a drag is active cancels it (`isActive` false, rows' inline `transform` cleared).

`track-reorder-handler.test.ts`:
- `cancelFrom(otherEl)` leaves an active drag running; `cancelFrom(gripEl)` ends it, and a following `onGrab` starts a new drag.
- Rows stubbed at `top` 0 / 100 / 200, height 100 (midpoints 50 / 150 / 250), grab of row 0. Outside the row (`clientY` 500, anchor = row 0's centre 50): +10 px → target 0 (today's code gives 2, since 510 > 250); +110 px → target 1. Inside the row (`clientY` 50, anchor 50, today's behaviour): +60 px → target 0 (110 < 150); +110 px → target 1 (160 > 150).

- [ ] **Step 2: Run them to verify they fail**

Run: `(cd packages/dawcore && npx vitest run src/__tests__/track-control-host.test.ts src/__tests__/track-reorder-handler.test.ts)`
Expected: FAIL (`_trackPosition is not a function`, target 2 for the outside grab, etc.).

- [ ] **Step 3: Implement**

Move linking out of `TrackControlElement` unchanged (fields, root watch, `whenDefined`, remembered link) into `TrackLinkedElement`; `TrackControlElement` keeps the mix helpers and the content observer. `trackReordering` becomes `@property({ type: Boolean, attribute: 'track-reordering', noAccessor: true })` on a getter/setter pair: the setter returns on the same value, stores, `requestUpdate('trackReordering', old)`, cancels an active `_trackReorderDrag` when it turns false, then `_notifyTrackControls()` (the `trackControlStrings` setter at `daw-editor.ts:1553` is the pattern). `_beginTrackReorder` returns unless `this.isConnected && this.trackReordering`, then calls `this._trackReorderDrag.onGrab(trackId, e, gripEl)`.

Targeting by movement: `onGrab` stores `_anchorY`: `e.clientY` when it lies within the dragged row's rect (a grip in its row: today's behaviour exactly), else the row's vertical centre (`top + height / 2`). `_onPointerMove` compares `this._anchorY + dy` with the rows' midpoints where it compares `e.clientY` today (`track-reorder-handler.ts:145-150`); the dragged row's `translateY(dy)` is unchanged.

- [ ] **Step 4: Run the package suite and typecheck**

Run: `(cd packages/dawcore && npx vitest run > "$SCRATCH/t2.log" 2>&1; echo "exit $?")`, then `(cd packages/dawcore && npx tsc --noEmit -p .)` as its own command.
Expected: all tests pass (the four mix elements unchanged); typecheck clean.

- [ ] **Step 5: Commit**

`refactor(dawcore): TrackLinkedElement base; host gives position, reordering and the drag (#484)`

---

### Task 3: `<daw-track-name>` and `<daw-remove-track-button>`

**Files:**
- Create: `packages/dawcore/src/elements/track-action-button-element.ts` (base of the three buttons)
- Create: `packages/dawcore/src/elements/daw-track-name.ts`, `packages/dawcore/src/elements/daw-remove-track-button.ts`
- Modify: `packages/dawcore/src/index.ts` (side-effect imports and class exports `DawTrackNameElement`, `DawRemoveTrackButtonElement`)
- Test: Create `packages/dawcore/src/__tests__/daw-track-name.test.ts`, `packages/dawcore/src/__tests__/daw-track-action-buttons.test.ts` (copy the `attachInternals` stub, `place`, `redrawn`, `kickEditor` helpers of `daw-track-buttons.test.ts`)

**Interfaces:**
- Consumes: Task 2's `TrackLinkedElement`, `_linkedHost`, `_linkedTrackId`, `_trackName`, `_trackPosition`.
- Produces, in `track-action-button-element.ts`:
  ```ts
  export abstract class TrackActionButtonElement extends TrackLinkedElement {
    static shadowRootOptions: ShadowRootInit; // delegatesFocus: true
    protected abstract readonly _glyph: string;                         // fallback content of the default slot
    protected abstract _spokenWord(strings: ResolvedTrackControlStrings, trackName: string): string;
    protected abstract _enabled(): boolean;                             // beyond state + host
    protected abstract _act(e: Event): void;                            // called from the inner button's click
  }
  ```
  Render: `<button part="control" aria-label=${name} title=${name} ?disabled=${!enabled} @click=…><slot><span aria-hidden="true">${glyph}</span></slot></button>`, where `name` is `this.label || this._spokenWord(this._strings, this._trackName || this._strings.untitledTrack)` and `enabled` is `this._linkedHost !== null && this._state !== null && this._enabled()`. The click handler re-reads `enabled` at click time before `_act`. Text content does not replace the spoken word (state it in COMPONENTS.md); `label` does.
- `DawTrackNameElement` (`daw-track-name`): extends `TrackLinkedElement`, no `delegatesFocus`; renders `<span part="name" title=${name}>${name}</span>` with `name = this._state ? this._trackName : ''`; the strip's `.name` rules (`daw-track-controls.ts`, the `.name` block) move here: `:host { display: block; min-width: 0 }`, the span `overflow: hidden; text-overflow: ellipsis; white-space: nowrap`.
- `DawRemoveTrackButtonElement` (`daw-remove-track-button`): glyph `×`; word `strings.removeTrack(trackName)`; `_act` calls `this._linkedHost!.removeTrack(this._linkedTrackId!)`; default styles are the strip's `.remove-btn` rules (`daw-track-controls.ts:103-130`), applied to the inner button.

- [ ] **Step 1: Write the failing tests**

`daw-track-name.test.ts`, in `for` and `trackId` + `editor` mode each: draws `Kick`; after `editor.updateTrack(id, { name: 'Snare' })` draws `Snare`; after `editor.undo()` draws `Kick`; nameless → `Untitled`, `Sans titre` after a new `trackControlStrings`; unlinked → empty and `:state(unlinked)`; a `<daw-track>` in no editor → its declared name; in `for` mode, after the page removes the `<daw-track>` and `editor.undo()` brings the track back with no element → draws its name (the remembered link).

`daw-track-action-buttons.test.ts` (remove part), in `for` and `trackId` + `editor` mode:
- click removes the track (`editor.tracks.length` drops; a page `<daw-track>` is removed from the DOM);
- spoken name and `title` `Remove track Kick`; `label="Delete"` wins; `removeTrack: (n) => 'Supprimer ' + n` is used; text content `Delete` does not change the spoken name;
- an unlinked button speaks `Remove track Untitled` (no trailing space) and is disabled with `:state(unlinked)`;
- an `<svg>` child is in the inner `<slot>`'s `assignedNodes()` (that the `×` is not drawn is a Chromium fact, checked in Task 6's screenshot);
- Review Focus 3: an element-less track (`await editor.addTrack({ name: 'Drums', src })`), the button linked by `trackId` + `editor`, two `inner(el).click()` in one task with no `await` between: `editor.removeTrack` spy called once, `console.warn` not called (on a page `<daw-track>` the state stays non-null until the MutationObserver runs, so that variant cannot tell the re-read apart).

- [ ] **Step 2: Run them to verify they fail**

Run: `(cd packages/dawcore && npx vitest run src/__tests__/daw-track-name.test.ts src/__tests__/daw-track-action-buttons.test.ts)`
Expected: FAIL (elements not defined).

- [ ] **Step 3: Implement** the base and the two elements per the Interfaces block; `declare global { interface HTMLElementTagNameMap { … } }` for both.

- [ ] **Step 4: Run them to verify they pass**

Same command. Expected: PASS.

- [ ] **Step 5: Commit**

`feat(dawcore): <daw-track-name> and <daw-remove-track-button> (#484)`

---

### Task 4: `<daw-move-track-button>` and `<daw-track-grip>`

**Files:**
- Create: `packages/dawcore/src/elements/daw-move-track-button.ts`, `packages/dawcore/src/elements/daw-track-grip.ts`
- Modify: `packages/dawcore/src/index.ts` (exports `DawMoveTrackButtonElement`, `DawTrackGripElement`)
- Test: `packages/dawcore/src/__tests__/daw-track-action-buttons.test.ts`; Create `e2e/dawcore-track-grip.spec.ts` (dawcore-native Vite example, `BASE` and helpers as in `e2e/dawcore-drag-undo-escape.spec.ts`, page `multiclip.html`, the one example with `track-reordering`)

**Interfaces:**
- Consumes: Task 3's `TrackActionButtonElement`; Task 2's `_trackPosition`, `trackReordering`, `reorderTrack`, `_beginTrackReorder`, `_cancelTrackReorderFrom`.
- `DawMoveTrackButtonElement` (`daw-move-track-button`): `@property() direction: 'up' | 'down' = 'up'` (attribute `direction`; any other value is `'up'` with one `warnOnce`); glyph `▲` / `▼`; word `moveTrackUp` / `moveTrackDown`; `_enabled()` = `host.trackReordering && index !== -1 && (up ? index > 0 : index < count - 1)`, read from `_trackPosition` at render and again at click; `_act` calls `reorderTrack(id, index ∓ 1)` with the index read at click time. Default styles: the strip's `.btn` rules.
- `DawTrackGripElement` (`daw-track-grip`): glyph `⠿`; word `dragToReorder`; `_enabled()` = `host.trackReordering && index !== -1`; acts on the inner button's `pointerdown` (not click): when enabled at that moment, `e.preventDefault()`, then `host._beginTrackReorder(id, e, this)` (the host element is the captured grip). It keeps the host it began the drag with; `disconnectedCallback` and `connectedMoveCallback` call that host's `_cancelTrackReorderFrom(this)` before relinking. Default styles: the strip's `.grip` rules, including `touch-action: none` and `cursor: grab` on the inner button (`daw-track-controls.ts:103-130`).

- [ ] **Step 1: Write the failing tests**

Move buttons, two or three entered tracks, `track-reordering` on, in `for` and `trackId` + `editor` mode:
- `up` on the second moves it to index 0; `down` on the last is disabled; `up` on the first is disabled; on a waiting track both disabled; with `track-reordering` off both disabled and a click does nothing;
- `removeAttribute('track-reordering')` / `setAttribute` redraws them (Review Focus 4);
- Review Focus 2: `editor.reorderTrack` spied, three `inner(el).click()` on `down` of the first of three tracks in one task (no `await` between) → spy called twice, the track ends at index 2;
- `direction="sideways"` warns once and acts as `up`; words from `moveTrackUp` / `moveTrackDown`;
- `for` mode: after the page removes the `<daw-track>` and `editor.undo()` brings it back with no element, the button still moves it.

Grip:
- `pointerdown` on the inner button with `track-reordering` on calls `_beginTrackReorder` with the grip element (spy); off → not called (happy-dom delivers `pointerdown` to a disabled button, so this can fail); on a waiting track → not called;
- Review Focus 1: removing the grip while a drag it started is active ends it (`_trackReorderDrag.isActive` false) and a new grab on another grip starts; calling `connectedMoveCallback()` directly (happy-dom has no `moveBefore`) ends it too; removing a different grip leaves the drag running.

E2E, `e2e/dawcore-track-grip.spec.ts` (Chromium, real mouse, `multiclip.html`):
- a `<daw-track-grip>` created in `page.evaluate` with `trackId` (the first track's `trackId`) + `editor`, appended to `document.body` below the editor, drags its track down by one row height: the order (`trackNames`) has it second;
- the strip's grip of the first track pressed, then the grip removed in `page.evaluate` while the mouse is down, then released: order unchanged; a second drag with the second track's strip grip works.

- [ ] **Step 2: Run the unit tests to verify they fail**

Run: `(cd packages/dawcore && npx vitest run src/__tests__/daw-track-action-buttons.test.ts)`
Expected: FAIL on the move/grip cases.

- [ ] **Step 3: Implement** per the Interfaces block.

- [ ] **Step 4: Run the unit tests to verify they pass**

Same command. Expected: PASS. (The e2e runs in Task 6, after the strip uses the elements; its second test presses the strip's grip by its new tag.)

- [ ] **Step 5: Commit**

`feat(dawcore): <daw-move-track-button> and <daw-track-grip> (#484)`

---

### Task 5: The strip made of the eight elements; the three events removed

**Files:**
- Modify: `packages/dawcore/src/elements/daw-track-controls.ts` (side-effect imports of the four new element modules; render the eight elements with `.trackId` + `.editor`; grip and move buttons only while `reorderable`; remove `trackName`, `trackIndex`, `trackCount`, `strings`, the three dispatchers, and the `.name` / `.remove-btn` / `.grip` / `.btn` / `.reorder-*` rules that moved into the elements; extend `TRACK_CONTROLS_PARTS` with `name`, `remove-control`, `grip-control`, `move-up-control`, `move-down-control` and forward them with each element's `exportparts`)
- Modify: `packages/dawcore/src/elements/daw-editor.ts` (template at 5045-5055: drop `.trackName`, `.strings`, `.trackIndex`, `.trackCount`; remove the listeners at 1877, 1891, 1892 and the handlers `_onTrackRemoveRequest`, `_onTrackReorder`, `_onTrackReorderGrab`)
- Modify: `packages/dawcore/src/events.ts` (remove the three `DawEventMap` entries and `DawTrackRemoveDetail`, `DawTrackReorderDetail`, `DawTrackReorderGrabDetail`), `packages/dawcore/src/index.ts:120`
- Modify: `e2e/dawcore-drag-undo-escape.spec.ts:206` (`'daw-editor daw-track-controls .grip'` → `'daw-editor daw-track-grip'`; the only e2e use of the strip's shadow classes)
- Test: rewrite `packages/dawcore/src/__tests__/daw-track-controls.test.ts`; update `daw-editor-reorder.test.ts:277`, `daw-editor-shared-ids.test.ts:334`; in `daw-editor.test.ts` the `TYPES` list (205-210) and the test at 239-250 ("a removed editor does not answer a reorder request…"), whose probe becomes `_beginTrackReorder` on a removed editor (`_trackReorderDrag.isActive` stays false)

**Interfaces:**
- Consumes: Tasks 3 and 4's elements.
- Produces: `<daw-track-controls>` properties `trackId`, `editor`, `reorderable` (and nothing else public); `TRACK_CONTROLS_PARTS` with the five new names (`TRACK_CONTROLS_EXPORTPARTS` derives from it, so the editor needs no edit for them).

- [ ] **Step 1: Record the strip's test names on `dev`**

Run: `git show origin/dev:packages/dawcore/src/__tests__/daw-track-controls.test.ts | grep -oE "it\((['\"])[^'\"]+" | sort > "$SCRATCH/strip-tests-dev.txt"`, then `wc -l "$SCRATCH/strip-tests-dev.txt"`.
Expected: 28 names (27 single-quoted, one double-quoted at line 180).

- [ ] **Step 2: Rewrite the tests for the new structure**

Queries go through the elements (`strip.shadowRoot.querySelector('daw-remove-track-button').shadowRoot.querySelector('button')`, or by `aria-label`). Each behaviour of the `dev` file keeps a test: name drawn, `Untitled`, remove (now: the track is removed; no event), move up/down (now: the order changes), grip (now: `_beginTrackReorder` called), compact modes, parts, selection on pointerdown/focusin, handed-in shared id. Add: no `daw-track-remove` / `daw-track-reorder` / `daw-track-reorder-grab` is dispatched on any click; the editor's `exportparts` lists `track-controls-name`, `track-controls-remove-control`, `track-controls-grip-control`, `track-controls-move-up-control`, `track-controls-move-down-control`.

- [ ] **Step 3: Run them to verify they fail**

Run: `(cd packages/dawcore && npx vitest run src/__tests__/daw-track-controls.test.ts)`
Expected: FAIL (the strip still renders its own buttons).

- [ ] **Step 4: Implement** the strip, editor, events and e2e-selector changes listed under Files.

- [ ] **Step 5: Run the package suite**

Run: `(cd packages/dawcore && npx vitest run > "$SCRATCH/t5.log" 2>&1; echo "exit $?")`, read the summary.
Expected: all pass.

- [ ] **Step 6: Compare test names**

Run: `(cd packages/dawcore && grep -oE "it\((['\"])[^'\"]+" src/__tests__/daw-track-controls.test.ts | sort) > "$SCRATCH/strip-tests-new.txt"`, then `comm -23 "$SCRATCH/strip-tests-dev.txt" "$SCRATCH/strip-tests-new.txt"`.
Expected: each listed name is renamed, covered by a named replacement, or its behaviour is gone (the event dispatch tests); write that mapping into the commit body.

- [ ] **Step 7: Typecheck and lint**

Run `(cd packages/dawcore && npx tsc --noEmit -p .)`, then as its own command `pnpm -w lint > "$SCRATCH/lint.log" 2>&1; echo "exit $?"`.
Expected: typecheck clean; lint exit 0 with `0 errors` in the `✖` summary, and no changed file among the warning paths (`git diff --name-only --diff-filter=AMR $(git merge-base origin/dev HEAD)` against `grep '^/' "$SCRATCH/lint.log"`).

- [ ] **Step 8: Commit**

`feat(dawcore)!: the strip is made of the eight elements; daw-track-remove and the reorder events removed (#484)`

---

### Task 6: Docs, example, changesets, full checks

**Files:**
- Modify (docs; spec "Doc surfaces", PR 1):
  - `packages/dawcore/COMPONENTS.md` (the four elements; text content does not replace a new button's spoken word; strip section and its removed properties; events table; spoken-name order step 5; `untitledTrack`)
  - `packages/dawcore/README.md` (strip paragraph at 531; upgrade notes)
  - `packages/dawcore/CLAUDE.md` ("Typed Events": remove the two reorder entries; the new elements on the event-free channel)
  - `packages/dawcore/notes/elements.md` ("Track Controls": the four elements, the `.strings` sentence, the `trackReordering` setter as a channel source, movement targeting), `packages/dawcore/notes/interactions.md:19`
  - `docs/specs/web-components-migration.md` ("Custom Controls and Linking by Id")
  - `PROJECT_STRUCTURE.md:675, 685` (by hand), root `README.md`
  - `website/static/llms.txt:34`, `website/docs/llm-reference.md:2055-2072` (the `DawTrackControlStrings` block: `untitledTrack`) and `:2074`
- Modify: `examples/dawcore-native/mixer.html` (a `<daw-track-name for>` per strip; match the file's style by hand)
- Modify: `.changeset/dawcore-track-control-elements.md`: line 19 ("made of the four elements" → the eight), line 28 (the `updateTrack(id, { name: '' })` entry deleted: storing `''` is what `main` did), line 33 ("a strip used on its own … draws the name it is given": it draws the track's name from its editor, nothing without one), and the strip's `strings` mentions
- Create: `.changeset/dawcore-track-control-parts.md` (`'@dawcore/components': patch`)

- [ ] **Step 1: Check which name behaviours are on `main`**

Run: `git show origin/main:packages/dawcore/src/elements/daw-editor.ts | grep -n "'Untitled'"`
Expected: two lines (2115, a `<daw-track>` entering; 3586, the strip binding). On `main`, `addTrack` creates a `<daw-track>` (`:2669`) and enters through 2115. So a nameless `<daw-track>` AND a nameless `addTrack` storing `''` are changes from `main` (new changeset, "Changed"); `updateTrack(id, { name: '' })` storing `''` is what `main` did (pending changeset line 28 deleted).

- [ ] **Step 2: Write the docs and the changesets**

The new changeset says, under **New**, the four elements (link modes, words, disabled rules, content slot, parts), `untitledTrack`, the strip's new forwarded parts, a grip outside the column dragging by the pointer's movement; under **Changed**, a nameless `<daw-track>` or `addTrack` stores `''` (`trackEl.name`, `editor.tracks[i].name`), `Mute, Untitled` for a nameless track; under **Removed**, the three events and their detail types (replacement: `editor.removeTrack`, `editor.reorderTrack`, `<daw-track-grip>`), the strip's `trackName`, `trackIndex`, `trackCount`. Every doc sentence is checked against the source line that makes it true.

Verify with two searches, each its own command:
- `grep -rnw -e daw-track-remove -e daw-track-reorder -e daw-track-reorder-grab packages/dawcore docs/specs/web-components-migration.md README.md PROJECT_STRUCTURE.md website/docs/llm-reference.md website/static/llms.txt .changeset` → only `CHANGELOG.md` and the upgrade notes (`-w` keeps out the live `daw-track-removed`).
- `grep -rnE "\.trackName|trackIndex|trackCount" packages/dawcore --include='*.ts' --include='*.md' | grep -v __tests__ | grep -v CHANGELOG` → only `_trackIndex` (the editor's internal reader) and the upgrade notes.

- [ ] **Step 3: Build, unit tests, typecheck, lint** (each its own command, after the port-3000 check)

Run: `lsof -nP -iTCP:3000 -sTCP:LISTEN`; then `pnpm build > "$SCRATCH/build.log" 2>&1; echo "exit $?"`; `pnpm typecheck > "$SCRATCH/tc.log" 2>&1; echo "exit $?"`; `pnpm -w lint > "$SCRATCH/lint.log" 2>&1; echo "exit $?"`; `(cd packages/dawcore && npx vitest run > "$SCRATCH/unit.log" 2>&1; echo "exit $?")`.
Expected: each `exit 0`; lint summary `0 errors`.

- [ ] **Step 4: Website build** (docs changed)

Run: `pnpm --filter website build > "$SCRATCH/site.log" 2>&1; echo "exit $?"`
Expected: `exit 0` (CSS calc warnings are pre-existing).

- [ ] **Step 5: Screenshots: the strip looks as before** (skill `browser-probes`)

On the dawcore-native example's `multiclip.html`, screenshot the controls column on `origin/dev` and on the branch (the Vite examples alias source: `git checkout origin/dev -- packages/dawcore/src` under the running example server, shoot, `git restore --source=HEAD --staged --worktree -- packages/dawcore/src`), at the page's height and with `wave-height` giving 89 px and 73 px rows. Also one shot of a `<daw-remove-track-button>` with an `<svg>` child (the `×` is not drawn).
Expected: the strips match pixel for pixel or the differences are listed and explained.

- [ ] **Step 6: E2E** (clean tree, no review in flight)

Run: `pnpm test > "$SCRATCH/e2e.log" 2>&1; echo "exit $?"` (or `PORT=3077 pnpm test` per Global Constraints).
Expected: `exit 0`, including `dawcore-track-grip.spec.ts` and the updated `dawcore-drag-undo-escape.spec.ts`.

- [ ] **Step 7: Prove the new tests can fail** (skill `mutation-testing`)

Break, one at a time, and see the named test fail; restore with `git restore`:
- the click-time re-read in `TrackActionButtonElement` → Task 3's two-click remove test on an element-less track, and Task 4's three-click move test (two `reorderTrack` calls);
- the grip's `disconnectedCallback` cancel → Task 4's grip-removed test, and the e2e grip-removed test;
- the `trackReordering` setter's notify → Task 2's listener-count test and Task 4's attribute redraw test;
- the `untitledTrack` empty-string rule → Task 1's whitespace test;
- the kept label guard in `_spokenName` → Task 1's removed-track test (Review Focus 5);
- the movement anchor → Task 2's outside-grab test and the e2e outside-grip test.

- [ ] **Step 8: Commit**

`docs(dawcore): the four new elements, removed events, untitledTrack (#484)`

- [ ] **Step 9: Before the PR is merged** (after the review rounds, skill `review-rounds`)

Run `revise-claude-md`; add the PR's lows to #934 at the merge. `git rm` this plan; the spec stays until PR 2 is done (its PR 2 half is still the design for the next plan).
