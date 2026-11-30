# dawcore Track-Control Elements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `<daw-mute-button>`, `<daw-solo-button>`, `<daw-volume-slider>`, `<daw-pan-slider>` (usable anywhere on the page), make `<daw-track-controls>` out of them, and let the app supply every word the strip draws or speaks.

**Architecture:** Each element resolves a track (`for` → a `<daw-track>` DOM id, or `trackId` + `editor` properties), reads the mix through a new internal channel on `<daw-editor>` (`TrackControlHost`), and changes it with `editor.updateTrack(id, partial, { gesture })`. The strip renders the four elements, takes its words from `editor.trackControlStrings`, selects its track through the new `editor.selectedTrackId` setter, and forwards the elements' CSS parts. The `daw-track-control` event is removed.

**Tech Stack:** Lit 3 custom elements, TypeScript, vitest + happy-dom 21, Playwright (Chromium; WebKit for the layout check).

**Spec:** `docs/specs/2026-11-29-dawcore-track-control-elements-design.md` (read it before any task).

## Global Constraints

- All work in the worktree `/Users/naomiaro/Code/waveform-playlist-485`, branch `feat/dawcore-control-elements`. Check `git branch --show-current` before every commit.
- Unit tests: `(cd packages/dawcore && npx vitest run <file>)`. Each check (vitest, `pnpm typecheck`, `pnpm lint`, a build) is its own Bash call; read its result before committing. Never chain a commit after a check with `;`.
- Format only the files you changed (`npx prettier --write <paths>`); never `prettier --write src`.
- English defaults, verbatim: visible words `Volume`, `Pan`, `M`, `S`, `Untitled`; spoken `Volume, <name>`, `Pan, <name>`, `Mute, <name>`, `Solo, <name>`; readouts `${Math.round(v * 100)}%` and `C` / `L<n>` / `R<n>` (n = `Math.round(Math.abs(pan) * 100)`); strip buttons `Remove track <name>`, `Move track up <name>`, `Move track down <name>`, `Drag to reorder track <name>`. Without a track name, each spoken string is the word alone.
- Parts: `control`, `label`, `value` on the elements; the strip forwards `volume-label`, `volume-value`, `volume-control`, `pan-label`, `pan-value`, `pan-control`, `mute-control`, `solo-control`; the editor forwards each as `track-controls-<name>`.
- Label column: min 50px, max 96px, ellipsis past it; no `text-transform` on the labels.
- Custom state `unlinked` through `setCustomState` (`interactions/element-links.ts`; happy-dom has no `attachInternals`, it is guarded).
- Warnings through `warnOnce` (`utils/transport-capability.ts`). An app-supplied function (a strings function, `formatValue`) that throws falls back to the English default with one `warnOnce`; it never breaks a render (the PR #952 probe: a throwing formatter froze the strip).
- The editor writes no attribute of any element; elements write no attribute of their own host.
- Changeset: `@dawcore/components` `patch` (zerover).
- Commit messages through `git commit -F - <<'EOF'` (quoted delimiter), ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. The final squash commit also carries `Co-authored-by: Ray W. <135116870+rayw-lab@users.noreply.github.com>`.

## Review Focus

1. **A mixer panel placed before the editor in the HTML:** its `for` target is parsed later; the element must link when the `<daw-track>` appears, with no warning. Test in Task 3.
2. **An app function that throws** (`formatValue`, a `trackControlStrings` function): the control keeps drawing with the English default and warns once. Tests in Tasks 4 and 5.
3. **Track removed, then Undo brings it back:** the element goes unlinked, then live again with the restored mix. Test in Task 3.
4. **`editor.arrangement` swapped to one without the track and back:** unlinked, then live. Test in Task 3.
5. **Two editors on one page:** a `for` resolves in the element's own root, and an element follows only its own editor's changes. Test in Task 3.

---

### Task 1: `updateTrack` options and the `selectedTrackId` setter

**Files:**
- Modify: `packages/dawcore/src/elements/daw-editor.ts` (`updateTrack` ~3704, `selectedTrackId` ~1660)
- Modify: `packages/dawcore/src/types.ts` (new `UpdateTrackOptions`)
- Modify: `packages/dawcore/src/index.ts` (export the type)
- Test: `packages/dawcore/src/__tests__/daw-editor-update-track-options.test.ts` (new)

**Interfaces:**
- Produces: `updateTrack(trackId: string, partial: Partial<TrackConfig>, options?: UpdateTrackOptions): void`; `interface UpdateTrackOptions { gesture?: string }`; `set selectedTrackId(id: string | null)`.

- [ ] **Step 1: Write the failing tests** (mount with `makeMockAdapter`/`appendTrackElement` as in `daw-editor-mixer-undo.test.ts`; `engine.clearHistory()` after the track enters):
  - `'updateTrack calls sharing a gesture are one undo step'`: three calls `{ volume: 0.8 | 0.6 | 0.4 }` with `{ gesture: 'g1' }`; one `engine.undo()` → `editor.tracks[0].volume === 1`.
  - `'updateTrack without a gesture is a step per call'`: two calls → one undo leaves `0.8`.
  - `'a rename in a gesture call is its own step'`: `updateTrack(id, { volume: 0.5, name: 'B' }, { gesture: 'g' })`; one undo → name `'B'`, volume `1`.
  - `'a gesture on a waiting track changes its declaration'`: editor without adapter; `updateTrack(id, { volume: 0.3 }, { gesture: 'g' })` → `editor.tracks[0].volume === 0.3`, no throw.
  - `'setting selectedTrackId selects and fires one daw-track-select'`: listener count `1`, `detail.trackId === id`, `editor.selectedTrackId === id`, and with an engine `engine.getState().selectedTrackId === id`.
  - `'setting the selected id again fires nothing'`; `'null clears without an event'`; `'an unknown id is refused with one warning'` (`console.warn` spy called once, selection unchanged); `'selecting is not an undo step'` (`engine.canUndo` stays false).
- [ ] **Step 2: Run** `(cd packages/dawcore && npx vitest run src/__tests__/daw-editor-update-track-options.test.ts)`. Expected: FAIL (setter missing; gesture calls are three steps).
- [ ] **Step 3: Implement.** `updateTrack` passes `options?.gesture` to `_writeMixFields` (its default stays a fresh id); the pending path ignores it. The setter validates against `this.tracks`, then `_setSelectedTrackId`, `this._engine?.selectTrack(id)`, and dispatches `daw-track-select` `{ trackId }` (bubbles, composed) only for a non-null id.
- [ ] **Step 4: Run** the file again. Expected: PASS. Then the whole dawcore suite: `(cd packages/dawcore && npx vitest run)` → all pass.
- [ ] **Step 5: Commit** `feat(dawcore): updateTrack gesture option and a writable selectedTrackId`.

### Task 2: The control host channel on `<daw-editor>`

**Files:**
- Create: `packages/dawcore/src/interactions/track-control-host.ts`
- Modify: `packages/dawcore/src/elements/daw-editor.ts` (implement the host; notify)
- Test: `packages/dawcore/src/__tests__/track-control-host.test.ts` (new)

**Interfaces:**
- Produces:
  ```ts
  export interface TrackControlState {
    /** The mix as drawn: the arrangement's, muted during a take; the declaration while waiting. */
    mix: TrackMixerValues;
    name: string;
    /** A take is recording onto the track. */
    recording: boolean;
  }
  export interface TrackControlHost {
    /** null: the editor neither holds nor waits for the track (removed, detached, unknown). */
    _trackControlState(trackId: string): TrackControlState | null;
    /** Called after any change that can alter a state above; returns the unsubscribe. */
    _subscribeTrackControls(listener: () => void): () => void;
    updateTrack(trackId: string, partial: Partial<TrackConfig>, options?: UpdateTrackOptions): void;
  }
  export function trackControlHostOf(el: Element | null): TrackControlHost | null; // el.closest('daw-editor') with the methods, else null
  ```
- Consumes: Task 1's `updateTrack` signature.

- [ ] **Step 1: Write the failing tests**, each subscribing a `vi.fn()` and asserting it was called and `_trackControlState` returns the new value:
  - `'notifies on a mixer change and on its undo'` (state `mix.volume` 0.5, then 1 after `engine.undo()`).
  - `'notifies when a waiting track's declaration changes'` (no adapter; `updateTrack(id, { pan: -0.5 })`; and `trackEl.volume = 0.2` on a pending `<daw-track>`).
  - `'notifies on an arrangement swap'` (`editor.arrangement = createArrangement()` → state `null`; `editor.arrangement = null` → state back).
  - `'notifies when a take starts on the track'` (`arrangement.setTrackRecording(id, true)` → `recording: true`, `mix.muted: true`).
  - `'notifies on a rename'` (`name`).
  - `'null for a removed track, back after undo'`.
  - `'unsubscribe stops the calls'`.
- [ ] **Step 2: Run** the file. Expected: FAIL (methods missing).
- [ ] **Step 3: Implement.** `_trackControlState`: `null` when `_trackLinkState(id) === 'detached'` or the id is neither entered nor in `_pending`/`_trackElements`; else `{ mix: this._mixOf(id), name, recording: this._arrangement.recordingTrackIds.has(id) }`. Listeners live in a `Set`; the editor calls them at the end of `updated()` (every editor update), and makes sure each change in the tests causes an editor update (an arrangement `subscribe` already does for entered tracks; add `requestUpdate()` where a pending declaration changes, e.g. `_updatePendingTrack` and the `daw-track-update` handler for a pending track). A listener that throws is caught and warned once; the others still run.
- [ ] **Step 4: Run** the file → PASS; whole dawcore suite → all pass.
- [ ] **Step 5: Commit** `feat(dawcore): an internal channel for track controls to read and follow a track`.

### Task 3: The shared element base and the two buttons

**Files:**
- Create: `packages/dawcore/src/elements/track-control-element.ts` (base class `TrackControlElement`)
- Create: `packages/dawcore/src/elements/daw-mute-button.ts`, `packages/dawcore/src/elements/daw-solo-button.ts`
- Modify: `packages/dawcore/src/index.ts` (export `DawMuteButtonElement`, `DawSoloButtonElement`; `HTMLElementTagNameMap` entries in each file)
- Test: `packages/dawcore/src/__tests__/daw-track-buttons.test.ts` (new)

**Interfaces:**
- Consumes: `TrackControlHost`, `TrackControlState`, `trackControlHostOf` (Task 2).
- Produces (base, used by Task 4):
  ```ts
  export abstract class TrackControlElement extends LitElement {
    @property({ reflect: false }) for: string;                 // attribute 'for'
    @property({ attribute: false }) trackId: string | null;
    @property({ attribute: false }) editor: TrackControlHost | null;
    @property({ reflect: false }) label: string;               // attribute 'label'
    /** The state drawn now; null while unlinked. */
    protected get _state(): TrackControlState | null;
    /** False while unlinked or when the track is in no editor. */
    protected get _writable(): boolean;
    protected _update(partial: Partial<TrackConfig>, gesture?: string): void; // editor.updateTrack via the resolved host
    /** label, else `${content || englishName}, ${name}`, else the word alone. */
    protected _spokenName(englishName: string): string;
    /** The element's text content, trimmed, or the default word. */
    protected _visibleWord(defaultWord: string): string;
  }
  ```
  `DawMuteButtonElement` (`daw-mute-button`): word `M`, English name `Mute`, toggles `muted`. `DawSoloButtonElement` (`daw-solo-button`): `S` / `Solo` / `soloed`. Each renders `<button part="control" aria-pressed=… aria-label=… ?disabled=…><slot>${word}</slot></button>`.

- [ ] **Step 1: Write the failing tests** (mute; one `it.each` over mute and solo where the behaviour is shared):
  - `'links by for to a <daw-track> and toggles muted through updateTrack'` (`updateTrack` spy called with `(trackEl.trackId, { muted: true })` and no gesture; `aria-pressed` becomes `'true'` after the editor update).
  - `'spoken name: "Mute, Kick" with no content'`, `'"Muet, Kick" with content Muet'`, `'label replaces it'`, `'the word alone without a track name'`; `'visible word M by default, the content when given'`.
  - `'links by trackId and editor properties'` (a track from `editor.addTrack`).
  - `'for wins over trackId, with one warning'`.
  - `'unlinked: disabled, :state(unlinked) set (stub attachInternals), no warning, when the for target does not exist yet'`, then `'links when the <daw-track> is appended later'` (Review Focus 1).
  - `'warns once when for names an element that is not a <daw-track>'`.
  - `'a <daw-track> in no editor: draws its declaration, disabled'`.
  - `'unlinked after removeTrack, live again after undo'` (Review Focus 3); `'unlinked after an arrangement swap, live after swapping back'` (Review Focus 4).
  - `'two editors: for resolves in the element's root, and only its editor's changes redraw it'` (Review Focus 5).
  - `'mute is disabled while a take records onto its track'` (Task 2's `recording`).
  - `'two buttons for one waiting track both follow a change made through either'`.
  - `'after the editor is removed from the document, the button still draws the kept arrangement's mix'`.
  - `'the button has part="control"'`.
- [ ] **Step 2: Run** the file. Expected: FAIL (elements undefined).
- [ ] **Step 3: Implement the base.** Resolution order: `for` (via `(this.getRootNode() as Document | ShadowRoot).getElementById`), else `trackId` + `editor`. A `for` that resolves to a `<daw-track>` takes `trackEl.trackId` and `trackControlHostOf(trackEl)`; with no host it reads the declaration from the element (`volume`, `pan`, `muted`, `soloed`, `name`) and is not writable. While `for` resolves to nothing, a `MutationObserver` on the root (`childList`, `subtree`, `attributeFilter: ['id']`) re-resolves; it is disconnected once linked and on disconnect. Subscribe to the host on connect and on every re-link; one `AbortController` per connection (skill `web-component-design`, "Cancellation"); `connectedMoveCallback` re-resolves. Re-render on each host notification.
- [ ] **Step 4: Implement the buttons** on the base.
- [ ] **Step 5: Run** the file → PASS; whole suite → all pass.
- [ ] **Step 6: Commit** `feat(dawcore): <daw-mute-button> and <daw-solo-button>`.

### Task 4: The two sliders

**Files:**
- Create: `packages/dawcore/src/elements/track-slider-element.ts` (base `TrackSliderElement extends TrackControlElement`)
- Create: `packages/dawcore/src/elements/daw-volume-slider.ts`, `packages/dawcore/src/elements/daw-pan-slider.ts`
- Modify: `packages/dawcore/src/index.ts` (export `DawVolumeSliderElement`, `DawPanSliderElement`)
- Test: `packages/dawcore/src/__tests__/daw-track-sliders.test.ts` (new)

**Interfaces:**
- Consumes: `TrackControlElement` (Task 3).
- Produces: `formatValue: (value: number) => string` property on both (attribute false). Shadow markup: `<span part="label"><slot>${word}</slot></span><span part="value">${readout}</span><input part="control" type="range" aria-label=… aria-valuetext=…>`. The host is `display: grid; grid-template-columns: subgrid; grid-column: 1 / -1` when its parent is a grid (Task 6 relies on it), and `display: flex` otherwise.

- [ ] **Step 1: Write the failing tests** (`it.each` over volume and pan where shared):
  - `'an input event calls updateTrack with the slider's gesture id; one drag is one undo step'` (dispatch three `input` events then `change`; `engine.undo()` once restores 1).
  - `'a second drag after change is a new step'`.
  - `'spoken name "Volume, Kick"; content Lautstärke gives "Lautstärke, Kick"; label replaces it'`.
  - `'readout 100% and aria-valuetext 100%'`; pan: `-0.3` → `L30`, `0` → `C`, `0.25` → `R25`.
  - `'formatValue replaces readout and aria-valuetext'`; `'a formatValue that throws falls back to the default and warns once'` (Review Focus 2).
  - `'follows undo: the input value changes'`.
  - `'parts label, value, control exist'`.
  - `'a volume slider with no for and no trackId outside any <daw-track> is unlinked, no warning'`.
  - `'moving the element with moveBefore keeps the gesture attached'` — happy-dom has no `moveBefore`: assert `connectedMoveCallback` re-attaches by calling it directly, and cover the real API in Task 7's e2e.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement** `TrackSliderElement` (one `createMixerGesture()` per element, attached to its input while connected, as `daw-track-controls.ts` does today; the field and range from the subclass), then the two sliders.
- [ ] **Step 4: Run** the file → PASS; whole suite → all pass.
- [ ] **Step 5: Commit** `feat(dawcore): <daw-volume-slider> and <daw-pan-slider>`.

### Task 5: The strings object

**Files:**
- Create: `packages/dawcore/src/elements/track-control-strings.ts`
- Modify: `packages/dawcore/src/elements/daw-editor.ts` (`@property({ attribute: false }) trackControlStrings?: Partial<DawTrackControlStrings>`)
- Modify: `packages/dawcore/src/index.ts` (export type `DawTrackControlStrings`)
- Test: `packages/dawcore/src/__tests__/track-control-strings.test.ts` (new)

**Interfaces:**
- Produces:
  ```ts
  export interface DawTrackControlStrings {
    volume: string; pan: string; mute: string; solo: string; untitled: string;
    muteLabel(trackName: string): string; soloLabel(trackName: string): string;
    volumeLabel?(trackName: string): string; panLabel?(trackName: string): string;
    formatVolume(volume: number): string; formatPan(pan: number): string;
    removeTrack(trackName: string): string; moveTrackUp(trackName: string): string;
    moveTrackDown(trackName: string): string; dragToReorder(trackName: string): string;
  }
  export const DEFAULT_TRACK_CONTROL_STRINGS: DawTrackControlStrings;
  /** The app's object over the defaults; each function wrapped to fall back to its default (and warnOnce on `warnTarget`) when it throws. */
  export function resolveTrackControlStrings(partial: Partial<DawTrackControlStrings> | undefined, warnTarget: Element): DawTrackControlStrings;
  ```
- [ ] **Step 1: Write the failing tests:** every default from Global Constraints (with and without a track name); a partial object keeps the other defaults; `'a throwing function falls back and warns once'` (Review Focus 2).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(dawcore): trackControlStrings on <daw-editor>`.

### Task 6: The strip made of the elements; `daw-track-control` removed

**Files:**
- Modify: `packages/dawcore/src/elements/daw-track-controls.ts` (render the four elements; new props `editor: TrackControlHost & { selectedTrackId: string | null } | null`, `strings: DawTrackControlStrings`; remove props `volume`, `pan`, `muted`, `soloed`, `recording`, the gesture fields and every `daw-track-control` dispatch)
- Modify: `packages/dawcore/src/elements/daw-editor.ts` (template ~4731: pass `.editor=${this}`, `.strings=${resolved}` memoised per `trackControlStrings` object, `.trackName=${t.descriptor?.name ?? ''}`, `exportparts`; remove `_onTrackControl`, `_CONTROL_PROPS` and its listener)
- Modify: `packages/dawcore/src/events.ts` (remove `DawTrackControlDetail` and the map entry); `packages/dawcore/src/index.ts` (remove the export)
- Rewrite tests: `daw-track-controls.test.ts`; and every use of `moveControl` / `daw-track-control` in `daw-editor-interactions.test.ts`, `daw-editor-loading.test.ts`, `daw-editor-mixer-persistence.test.ts`, `daw-editor-mixer-undo.test.ts`, `daw-editor.test.ts`; the strip's `recording` prop in `daw-editor-recording-mute.test.ts`; strip-internal selectors in `daw-keyboard-shortcuts-shadow-focus.test.ts`, `daw-editor-layout.test.ts`, `daw-editor-reorder.test.ts`, `daw-editor-review-round1.test.ts`, `daw-editor-drag-guard.test.ts`, `daw-editor-indefinite.test.ts`, `track-reorder-handler.test.ts` (whichever read strip internals)

**Interfaces:**
- Consumes: the four elements (Tasks 3–4), `DawTrackControlStrings` (Task 5), the `selectedTrackId` setter (Task 1).

- [ ] **Step 1: Record the test names before the rewrite:** for each test file listed, `git show origin/dev:<file> | grep -oE "^\s*(it|test)\('[^']+'" | sort > <scratch>/<name>.before`.
- [ ] **Step 2: Write the failing strip tests** in `daw-track-controls.test.ts`:
  - `'renders the four elements linked to its track'` (each element's `trackId` and `editor`).
  - `'words from strings: French volume word and mute label'` (`strings = resolveTrackControlStrings({ volume: 'Volume', mute: 'M', muteLabel: (n) => `Muet, ${n}` }, el)` → the mute button's spoken name `Muet, Kick`).
  - `'the name span shows strings.untitled for an empty name'`.
  - `'remove, move and grip buttons are named with the track name; title equals the name'`.
  - `'pointerdown or focusin anywhere selects its track through editor.selectedTrackId'` (one `daw-track-select`), and `'does not select again when already selected'`.
  - `'exportparts forwards the element parts'` (attribute value on each element and on the strip in the editor template).
  - `'assigning a new trackControlStrings object redraws every strip; mutating the old one in place does not'`.
  - `'no daw-track-control event is dispatched'` (a document listener never called after a mute click and a slider input).
- [ ] **Step 3: Run** → FAIL. **Step 4: Implement** the strip and the editor changes. Layout: the strip `:host` becomes a grid `grid-template-columns: minmax(50px, max-content) minmax(0, 1fr)`, the header and buttons span both columns, the sliders are subgrid items (Task 4), the label `max-width: 96px` with ellipsis; the `@container` rules hide `daw-pan-slider` then `daw-volume-slider` at the current heights.
- [ ] **Step 5: Rewrite the listed tests** to drive the mix through `updateTrack`, the elements, or a click on the element's inner control, keeping each test's assertion.
- [ ] **Step 6: Compare names:** `comm -23 <before> <after>` per file. Each removed name is renamed, replaced by a named test, or its behaviour is gone (only `daw-track-control` dispatch tests may go). Write the list into the commit message.
- [ ] **Step 7: Run** the whole dawcore suite → all pass. `pnpm --filter @dawcore/components typecheck` → exit 0.
- [ ] **Step 8: Check the layout in a real browser** (skill `browser-probes`): start `pnpm exec vite --config examples/dawcore-native/vite.config.ts --port 5291 --strictPort`, probe `multiclip.html` with Playwright in Chromium AND WebKit: both slider rows' inputs share one `x`, the label column is 71px ±2 with `Volume`/`Pan`, ≤96px with `Lautstärkeregelung` (ellipsis), and the sliders are hidden at a 70px and a 56px host height. If subgrid does not hold in WebKit, align the rows another way and say how in the commit.
- [ ] **Step 9: Commit** `feat(dawcore)!: the track strip is made of the control elements; daw-track-control removed`.

### Task 7: E2E specs and the example page

**Files:**
- Modify: `e2e/dawcore-mixer-undo.spec.ts`, `e2e/dawcore-keyboard-focus.spec.ts` (take PR #952's versions: `git show pr-952:<file>`, fetch with `git fetch origin pull/952/head:pr-952`; replace its `formatTrackControlLabel` test with `trackControlStrings`)
- Modify: `e2e/dawcore-arrangement.spec.ts`, `e2e/dawcore-drag-undo-escape.spec.ts` (only where they read strip internals)
- Create: `examples/dawcore-native/mixer.html` (two `<daw-track id>`s and a page mixer panel of the four elements per track, placed BEFORE the editor in the markup; a button that sets French `trackControlStrings`)
- Create: `e2e/dawcore-mixer-elements.spec.ts`
- Modify: root `README.md` (the dawcore-native page list)

- [ ] **Step 1: Write** `dawcore-mixer-elements.spec.ts`: `'page controls are named by control and track'` (`getByRole('slider', { name: 'Volume, Kick', exact: true })` count 2: page + strip); `'a page slider drag is one undo step'` (real `page.mouse` drag, one `ControlOrMeta+z`); `'a page mute shows aria-pressed and the strip follows'`; `'the French strings reach the strip'`; `'moveBefore of a page slider keeps it working'` (`moveBefore` into another container, then a key press changes the volume one step); `'a page control does not change the selected track'`.
- [ ] **Step 2: Run** against the example server (skill `e2e-playwright`, "A few specs against a server of your own"): `DAWCORE_NATIVE_PORT=5291 npx playwright test --config playwright.tmp.config.ts e2e/dawcore-mixer-elements.spec.ts e2e/dawcore-mixer-undo.spec.ts e2e/dawcore-keyboard-focus.spec.ts e2e/dawcore-arrangement.spec.ts e2e/dawcore-drag-undo-escape.spec.ts`. Expected: all pass. Delete the temporary config afterwards.
- [ ] **Step 3: Prove the new spec can fail:** break one guarded line under the running server (the spoken name's track part; the gesture id passed to `updateTrack`), see the matching test fail, restore with `git checkout --`.
- [ ] **Step 4: Commit** `test(dawcore): e2e for the control elements; mixer example page`.

### Task 8: Documentation and the changeset

**Files:**
- `packages/dawcore/COMPONENTS.md`: a section per element (attributes `for`, `label`; properties `trackId`, `editor`, `label`, `formatValue`; content; parts; states); the editor's `trackControlStrings`, writable `selectedTrackId`, `updateTrack` options; the strip's section (made of the elements, selection, strings, forwarded parts, removed props); the events table without `daw-track-control`.
- `packages/dawcore/README.md`: the same in brief, with a page mixer snippet and a strings snippet.
- `packages/dawcore/CLAUDE.md` (the `daw-track-control` bullet under Typed Events) and `packages/dawcore/notes/elements.md` ("Track Controls": rewritten; fix the stale `_mixOf` sentence).
- `docs/specs/web-components-migration.md`: "Custom Controls & Event Bubbling" (linking by id, `updateTrack`), the element table row for `<daw-track-controls>` and new rows, the editor property list, the Phase 3 checklist, every `daw-track-control` mention.
- `website/docs/llm-reference.md`, `website/static/llms.txt`: remove `daw-track-control`, add the elements, `trackControlStrings`, `UpdateTrackOptions`.
- `.changeset/dawcore-track-control-elements.md` (`'@dawcore/components': patch`): new elements; strings; setter; `updateTrack` options; accessible names; removed `daw-track-control` / `DawTrackControlDetail` and the strip's `volume`/`pan`/`muted`/`soloed`/`recording` props, with what replaces each; the changed English names (`M` → `Mute, <name>`, `Remove track` → `Remove track <name>`) for consumers' tests.
- [ ] **Step 1: Write the docs.** Check each new sentence against its source line.
- [ ] **Step 2: Verify:** `pnpm --filter website build` → succeeds (CSS calc warnings are pre-existing). `git grep -n "daw-track-control\b\|DawTrackControlDetail" -- . ':!CHANGELOG.md' ':!TODO.md' ':!docs/plans' ':!docs/specs/2026-11-29-*'` → only the changeset's "removed" line.
- [ ] **Step 3: Commit** `docs(dawcore): control elements, strings, selection setter`.

### Task 9: Whole-branch checks

- [ ] **Step 1:** `lsof -nP -iTCP:3000 -sTCP:LISTEN` (own command). Then `pnpm build` → exit 0.
- [ ] **Step 2:** `pnpm typecheck` → exit 0.
- [ ] **Step 3:** `pnpm lint` → `0 errors`; no changed file among the warning paths (`grep '^/' lint.log | grep -F -f changed.txt`, the list from `git diff --name-only --diff-filter=AMR $(git merge-base origin/dev HEAD)`).
- [ ] **Step 4:** `(cd packages/dawcore && npx vitest run)` → all pass; `(cd packages/browser && npx vitest run src/__tests__/oneOwnerPerExport.test.ts)` → pass.
- [ ] **Step 5:** Mutation-check each new regression test of Tasks 1–6 (skill `mutation-testing`).
- [ ] **Step 6:** Before the PR: `git rm` this plan and the design doc (root `CLAUDE.md`), and ask the maintainer before the outward steps: opening the PR, the #808 comment listing the strings, rewriting #485/#457/#484, and closing #952 with thanks.
