# dawcore Track-Control Elements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `<daw-mute-button>`, `<daw-solo-button>`, `<daw-volume-slider>`, `<daw-pan-slider>` (usable anywhere on the page), make `<daw-track-controls>` out of them, and let the app supply every word the strip draws or speaks.

**Architecture:** The editor becomes the owner of the selected track (a writable `selectedTrackId`, handed to each engine). It notifies linked elements from the arrangement's deliveries, pending-declaration writes, arrangement swaps and strings assignments (`TrackControlHost`). Each element re-resolves its track (`for` → a `<daw-track>` DOM id, or `trackId` + `editor`), reads the mix and its words through the host, and changes the mix with `editor.updateTrack(id, partial, { gesture })`. The strip renders the four elements and forwards their CSS parts. The `daw-track-control` event is removed.

**Tech Stack:** Lit 3 custom elements, TypeScript, vitest + happy-dom 21, Playwright (Chromium; WebKit and Firefox for the layout check).

**Spec:** `docs/specs/2026-11-29-dawcore-track-control-elements-design.md` (read it before any task; its "Lifecycle" table and "Where each word comes from" order are requirements).

## Global Constraints

- All work in the worktree `/Users/naomiaro/Code/waveform-playlist-485`, branch `feat/dawcore-control-elements`. Check `git branch --show-current` before every commit. After pulling `dev`: `pnpm install`, then `pnpm build`.
- Unit tests: `(cd packages/dawcore && npx vitest run <file>)`. Each check (vitest, typecheck, lint, a build) is its own Bash call; read its result before committing. Never chain a commit after a check with `;`.
- Format only the files you changed (`npx prettier --write <paths>`); never `prettier --write src`. `PROJECT_STRUCTURE.md` is edited by hand.
- English defaults, verbatim: visible words `Volume`, `Pan`, `M`, `S`; readouts `${Math.round(v * 100)}%`, `C` / `L<n>` / `R<n>`; spoken values `${Math.round(v * 100)}%`, `Centre` / `Left <n>` / `Right <n>` (n = `Math.round(Math.abs(pan) * 100)`); spoken names `Volume, <name>`, `Pan, <name>`, `Mute, <name>`, `Solo, <name>` (the word alone when the name is empty); strip buttons `Remove track <name>`, `Move track up <name>`, `Move track down <name>`, `Drag to reorder track <name>`. A nameless track's stored name stays `Untitled`; there is no `untitled` key.
- Word order for every element: its own (content, `label`, `formatValue`, `formatValueText`) → its editor's `trackControlStrings` → English. The spoken-name order is the design's five steps.
- Parts: `control`, `label`, `value` on the elements; the strip forwards `volume-label`, `volume-value`, `volume-control`, `pan-label`, `pan-value`, `pan-control`, `mute-control`, `solo-control`; the editor forwards each as `track-controls-<name>`.
- Custom states `unlinked` and `pressed` through `setCustomState` (`interactions/element-links.ts`; happy-dom has no `attachInternals`: stub it in tests that read states).
- Warnings through `warnOnce` (`utils/transport-capability.ts`). An app function that throws (a strings function, `formatValue`, `formatValueText`) falls back to the English default with one `warnOnce` (an optional label function, `muteLabel` and the others, goes on to step 4 of the spoken-name order instead); a render never breaks (the PR #952 probe: a throwing formatter froze the strip).
- The editor writes no attribute of any element; elements write no attribute of their own host.
- Changeset: `@dawcore/components` `patch` (zerover).
- Commit messages through `git commit -F - <<'EOF'` (quoted delimiter), ending with the session's `Co-Authored-By` trailer. The final squash commit also carries `Co-authored-by: Ray W. <135116870+rayw-lab@users.noreply.github.com>`.
- Test-name records: `grep -oE "^\s*(it|test)(\.each\([^)]*\))?\((['\"\`])[^'\"\`]+" <file>` (single, double and backtick quotes).

## Review Focus

1. **A mixer panel placed before the editor in the HTML**, upgraded before `<daw-editor>` is defined: it must link once the editor and track exist, with no warning. Unit test in Task 4; Chromium in Task 7.
2. **An app function that throws:** the control keeps drawing with the English default and warns once. Tests in Tasks 3 and 5.
3. **A change on a detached editor** (no engine): a change through one element is drawn by another. Test in Task 2.
4. **A `<daw-track>` replaced by a new one with the same id** (a framework re-render): the element follows the new one. Test in Task 4.
5. **A language switch by rewriting a text node** of an element's content: the visible word and the spoken name both change. Test in Task 4.

---

### Task 1: The editor owns the selected track; `updateTrack` options

**Files:**
- Modify: `packages/dawcore/src/elements/daw-editor.ts` (`updateTrack` ~3704; `selectedTrackId` ~1660; `_onEngineState` ~3412 stops writing `_selectedTrackId`; `_buildEngine` hands the id over after `_flushTrackEntries` ~3388; the editor clears the id by the engine's rule: in the arrangement follower ~598 after a `remove`, `restore` or `update` delivery that leaves it unlisted, never after `setTracks`; in `_onTrackRemoved` for a waiting track; and in the `editor.arrangement` swap itself for an id the new arrangement does not list)
- Modify: `packages/dawcore/src/interactions/pointer-handler.ts` (~405: the timeline's selection through the editor-owned path)
- Modify: `packages/dawcore/src/types.ts` (`UpdateTrackOptions`), `packages/dawcore/src/index.ts`
- Test: `packages/dawcore/src/__tests__/daw-editor-update-track-options.test.ts`, `packages/dawcore/src/__tests__/daw-editor-selected-track.test.ts` (new)

**Interfaces:**
- Produces: `updateTrack(trackId: string, partial: Partial<TrackConfig>, options?: UpdateTrackOptions): void`; `interface UpdateTrackOptions { gesture?: string }`; `get/set selectedTrackId: string | null`.

- [ ] **Step 1: Write the failing tests** (harness of `daw-editor-mixer-undo.test.ts`: `makeMockAdapter`, `appendTrackElement`, `engine.clearHistory()`):
  - `'updateTrack calls sharing a gesture are one undo step'` (three volume calls with `{ gesture: 'g1' }`, one undo → volume 1).
  - `'updateTrack without a gesture is a step per call'`.
  - `'a rename in a gesture call is its own step, undone first'`: `updateTrack(id, { volume: 0.5, name: 'B' }, { gesture: 'g' })`; one undo → name `'A'`, volume `0.5`; a second undo → volume `1`.
  - `'a gesture on a waiting track changes its declaration'`.
  - Selection: `'setting selectedTrackId selects and fires one daw-track-select'`; `'the same id again fires nothing'`; `'null clears without an event'`; `'an unknown id is refused with one warning'`; `'not an undo step'`; `'a selection made before the adapter is kept when the engine is built'` (engine's `getState().selectedTrackId` equals it too); `'kept across a reparent and a fresh adapter'`; `'cleared on an arrangement swap to one without the track, with an adapter and without one'`; `'cleared without an engine when its track is removed'`; `'cleared with an engine when its track is removed, and the engine's copy agrees'` (split reads the engine's copy); `'a waiting track removed by the page clears it'`; `'setTracks that drops the track keeps the id, and it is drawn selected again when the track is back'`; `'a waiting track selected while an engine exists is selected in the engine when it enters'` (the editor hands the id over again on entry, so split acts on it); `'a timeline click selection survives an engine rebuild'`.
- [ ] **Step 2: Run** both files. Expected: FAIL.
- [ ] **Step 3: Implement.** `updateTrack` passes `options?.gesture` to `_writeMixFields`; the pending path ignores it. The editor stores the selected id; after `_flushTrackEntries`, `_buildEngine` calls `engine.selectTrack(id)` when `editor.tracks` lists it, else clears it; `_onEngineState` no longer assigns `_selectedTrackId`.
- [ ] **Step 4: Run** the two files → PASS; the whole dawcore suite → all pass.
- [ ] **Step 5: Commit** `feat(dawcore): the editor owns the selected track; updateTrack gesture option`.

### Task 2: The notification channel

**Files:**
- Create: `packages/dawcore/src/interactions/track-control-host.ts`
- Modify: `packages/dawcore/src/elements/daw-editor.ts`
- Test: `packages/dawcore/src/__tests__/track-control-host.test.ts` (new)

**Interfaces:**
- Consumes: Task 1's `updateTrack`.
- Produces:
  ```ts
  export interface TrackControlState { mix: TrackMixerValues; name: string; recording: boolean; }
  export interface TrackControlHost {
    /** null: the editor neither holds nor waits for the track (removed, detached, unknown). */
    _trackControlState(trackId: string): TrackControlState | null;
    /** The app's strings resolved over English (Task 3 fills it; until then the defaults). */
    _trackControlStrings(): ResolvedTrackControlStrings;
    /** Called on every source in the design's "Following the state"; returns the unsubscribe. */
    _subscribeTrackControls(listener: () => void): () => void;
    updateTrack(trackId: string, partial: Partial<TrackConfig>, options?: UpdateTrackOptions): void;
  }
  /** The host when `el` is a defined <daw-editor>; 'undefined-yet' when it is a <daw-editor> not yet upgraded; null otherwise. */
  export function trackControlHostOf(el: Element | null): TrackControlHost | 'undefined-yet' | null;
  ```
  `elements/track-control-strings.ts` is created in this task with the types and defaults only: `DawTrackControlStrings`, `DEFAULT_TRACK_CONTROL_STRINGS`, `export type TrackControlKey = 'mute' | 'solo' | 'volume' | 'pan'`, and `export type ResolvedTrackControlStrings = DawTrackControlStrings & { supplied: ReadonlySet<TrackControlKey> }` (`supplied`: the visible words the app gave, for spoken-name step 4). The spoken-value rule is baked in by the resolver: when the app gives `formatPan` and not `formatPanText`, the resolved `formatPanText` is the app's `formatPan` (the same for volume). Until Task 3, `_trackControlStrings()` returns the defaults with an empty `supplied`. Task 3 adds the editor property and the resolution.

- [ ] **Step 1: Write the failing tests**, each subscribing a `vi.fn()`:
  - `'notifies on a mixer change and on its undo'`; `'notifies on a rename'`; `'notifies when a take starts on the track'` (`recording: true`, `mix.muted: true`).
  - `'notifies when a waiting track's declaration changes'` (no adapter: `updateTrack(id, { pan: -0.5 })`, and `trackEl.volume = 0.2`).
  - `'notifies on an arrangement swap'` (state `null`, then back).
  - `'notifies on a detached editor'`: the editor removed from the document; `updateTrack(id, { volume: 0.25 })` → listener called, state `0.25` (Review Focus 3).
  - `'null for a removed track, back after undo'`; `'unsubscribe stops the calls'`; `'a throwing listener is warned once and the others still run'`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** `_trackControlState`: `null` when `_trackLinkState(id) === 'detached'` or the id is neither entered nor waiting; else `{ mix: this._mixOf(id), name, recording: this._arrangement.recordingTrackIds.has(id) }`. Notify from the arrangement subscription (`_follow`), the swap, `_updatePendingTrack` and the pending `<daw-track>` path; not from `updated()`.
- [ ] **Step 4: Run** → PASS; whole suite → all pass.
- [ ] **Step 5: Commit** `feat(dawcore): an internal channel for track controls, driven by the arrangement`.

### Task 3: `trackControlStrings` on the editor

**Files:**
- Modify: `packages/dawcore/src/elements/track-control-strings.ts` (from Task 2: add the resolver), `packages/dawcore/src/elements/daw-editor.ts` (`@property({ attribute: false }) trackControlStrings?: Partial<DawTrackControlStrings>`; `_trackControlStrings()` returns the resolved object, memoised per assigned object; notify on assignment)
- Modify: `packages/dawcore/src/index.ts` (export type `DawTrackControlStrings`)
- Test: `packages/dawcore/src/__tests__/track-control-strings.test.ts` (new)

**Interfaces:**
- Produces:
  ```ts
  // DawTrackControlStrings, DEFAULT_TRACK_CONTROL_STRINGS, TrackControlKey and
  // ResolvedTrackControlStrings come from Task 2. The interface's members:
  //   volume, pan, mute, solo: string;
  //   muteLabel?, soloLabel?, volumeLabel?, panLabel?: (trackName: string) => string;
  //   formatVolume, formatPan, formatVolumeText, formatPanText: (value: number) => string;
  //   removeTrack, moveTrackUp, moveTrackDown, dragToReorder: (trackName: string) => string;
  /** The app's object over the defaults; each function wrapped to fall back to its default (warnOnce on warnTarget) when it throws. Records which visible words the app supplied (step 4 of the spoken-name order), and bakes in the spoken-value rule (a supplied readout formatter without its text formatter is spoken as well). */
  export function resolveTrackControlStrings(partial: Partial<DawTrackControlStrings> | undefined, warnTarget: Element): ResolvedTrackControlStrings;
  ```
- [ ] **Step 1: Write the failing tests:** every default from Global Constraints; a partial object keeps the other defaults; `supplied` names exactly the visible words given; `'formatPan alone is also the resolved formatPanText'`; `'a throwing function falls back and warns once'`; `'assigning a new object notifies a _subscribeTrackControls listener; mutating it in place does not'`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS; whole suite → all pass.
- [ ] **Step 5: Commit** `feat(dawcore): trackControlStrings on <daw-editor>`.

### Task 4: The element base and the two buttons

**Files:**
- Create: `packages/dawcore/src/elements/track-control-element.ts`, `daw-mute-button.ts`, `daw-solo-button.ts`
- Modify: `packages/dawcore/src/index.ts` (export `DawMuteButtonElement`, `DawSoloButtonElement`)
- Test: `packages/dawcore/src/__tests__/daw-track-buttons.test.ts`, `packages/dawcore/src/__tests__/daw-track-buttons-upgrade-order.test.ts` (new)

**Interfaces:**
- Consumes: Task 2's host, state, `trackControlHostOf`, `TrackControlKey`; Task 3's resolved strings.
- Produces (used by Task 5):
  ```ts
  export abstract class TrackControlElement extends LitElement {
    static shadowRootOptions = { ...LitElement.shadowRootOptions, delegatesFocus: true };
    @property() for: string;                                   // attribute 'for'
    @property({ attribute: false }) trackId: string | null;
    @property({ attribute: false }) editor: Element | null;    // a <daw-editor>, upgraded or not
    @property() label: string;                                 // attribute 'label'
    protected get _state(): TrackControlState | null;          // null while unlinked
    protected get _writable(): boolean;
    protected get _strings(): ResolvedTrackControlStrings;     // the host's, else the defaults
    protected _update(partial: Partial<TrackConfig>, gesture?: string): void;
    /** The design's five-step spoken-name order. `key`: 'mute' | 'solo' | 'volume' | 'pan'. */
    protected _spokenName(key: TrackControlKey): string;
    /** Own trimmed content, else the strings' word, else English. */
    protected _visibleWord(key: TrackControlKey): string;
  }
  ```
  Buttons render `<button part="control" aria-pressed=… aria-label=… title=… ?disabled=…>${word}</button>` (the word drawn by the element, not a slot fallback), and set `:state(pressed)`.

- [ ] **Step 1: Write the failing tests** (`it.each` over mute and solo where shared):
  - Linking: `'links by for and toggles muted through updateTrack'`; `'links by trackId and editor'`; `'for wins over trackId, with one warning'`; `'unlinked and silent while the for target does not exist; links when it is appended'`; `'upgraded before <daw-editor> is defined: no conclusion, links after definition'` (in its own file, `daw-track-buttons-upgrade-order.test.ts`, whose setup imports only the button: define it, set `document.body.innerHTML` with both, then import the editor; a definition cannot be undone in a shared file) (Review Focus 1); `'warns once when for names a defined element that is not a <daw-track>'`; `'a <daw-track> in no editor: its declaration, disabled; links when put into an editor'`; `'follows a <daw-track> replaced by a new one with the same id'` (Review Focus 4); `'follows its <daw-track> moved to another editor'`; `'an id change unlinks'`; `'editor set to a not-yet-upgraded <daw-editor> links after definition'`; `'setting for while disconnected does not throw'`.
  - Following: `'unlinked after removeTrack, live after undo'`; `'unlinked after a swap, live after swapping back'`; `'two editors: for resolves in its own root and only its editor redraws it'`; `'two buttons for one waiting track both follow'`; `'on a detached editor a click on one is drawn by the other'`; `'a <daw-track> in no editor: a volume attribute change redraws the linked button'`; `'the same on a detached editor'`; `'one subscription while connected, none after disconnect, one after reconnect'` (count with a spy on `_subscribeTrackControls`).
  - Words: `'visible M by default; content when given; whitespace-only content counts as none'`; `'a text node's data change updates the word and the spoken name'` (Review Focus 5); `'strings.mute from the editor when there is no content'`.
  - Spoken name, one test per step: `'label'`; `'content: "Muet, Kick"'`; `'muteLabel from the editor'`; `'strings.mute alone: "Stumm, Kick"'`; `'English: "Mute, Kick"'`; `'the word alone with an empty name'`.
  - State: `'aria-pressed and :state(pressed) follow the arrangement'`; `'disabled while a take records onto its track'`; `'title equals the spoken name'`; `'part="control"'`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement the base:** resolution and every re-resolve trigger in the design's "Linking"; one shared `MutationObserver` per root (`childList`, `subtree`, `attributeFilter: ['id']`) for `for` targets; `customElements.whenDefined` on an un-upgraded `<daw-track>` / `<daw-editor>`; a host `MutationObserver` (`childList`, `characterData`, `subtree`) for content; one `AbortController` per connection (skill `web-component-design`, "Cancellation"); `connectedMoveCallback` re-resolves.
- [ ] **Step 4: Implement the buttons.**
- [ ] **Step 5: Run** → PASS; whole suite → all pass.
- [ ] **Step 6: Commit** `feat(dawcore): <daw-mute-button> and <daw-solo-button>`.

### Task 5: The two sliders

**Files:**
- Create: `packages/dawcore/src/elements/track-slider-element.ts`, `daw-volume-slider.ts`, `daw-pan-slider.ts`
- Modify: `packages/dawcore/src/index.ts`
- Test: `packages/dawcore/src/__tests__/daw-track-sliders.test.ts` (new)

**Interfaces:**
- Consumes: `TrackControlElement` (Task 4), `TrackControlKey` (Task 2).
- Produces: properties `formatValue: (value: number) => string` and `formatValueText: (value: number) => string` (attribute false). Shadow markup: two cells, `<span class="label-cell"><span part="label">${word}</span><span part="value">${readout}</span></span>` and `<input part="control" type="range" .value=${live(String(v))} aria-label=… aria-valuetext=…>`. `:host { display: flex }`.

- [ ] **Step 1: Write the failing tests** (`it.each` over volume and pan where shared):
  - `'input events share the slider's gesture: one drag is one undo step'`; `'a new drag after change is a new step'`.
  - `'spoken name "Volume, Kick"; content "Lautstärke, Kick"; label replaces it; volumeLabel from the editor'`.
  - `'readout and spoken value'`: volume 1 → `100%` / `100%`; pan -0.3 → `L30` / `Left 30`, 0 → `C` / `Centre`, 0.25 → `R25` / `Right 25`.
  - `'formatValue and formatValueText replace them; editor formatPan / formatPanText when unset'`.
  - `'formatValue alone: the readout is also spoken'` ("-6 dB" shown and spoken); `'editor formatPan alone: its text is also spoken'`; `'formatValueText alone: only the spoken value changes'`.
  - `'a throwing formatValue falls back and warns once'`; `'a throwing editor formatPanText falls back and warns once'` (Review Focus 2).
  - `'follows undo: the input value changes'`; `'a refused change does not stay on the input'` (`live()`: updateTrack spied to do nothing; dispatch `input` with 0.2; the element requests its own update after its `input` handler, so after `await el.updateComplete` the input shows the stored value).
  - `'parts label, value, control'`; `'a volume slider with no for and no trackId, outside any <daw-track>, is unlinked and silent'`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (one `createMixerGesture()` per element, attached to its input while connected, as `daw-track-controls.ts` does today). **Step 4: Run** → PASS; whole suite → all pass.
- [ ] **Step 5: Commit** `feat(dawcore): <daw-volume-slider> and <daw-pan-slider>`.

### Task 6: The strip made of the elements; `daw-track-control` removed

**Files:**
- Modify: `packages/dawcore/src/elements/daw-track-controls.ts` (render the four elements; prop `editor`; remove `volume`, `pan`, `muted`, `soloed`, `recording`, the gesture fields, every `daw-track-control` dispatch; select on `pointerdown` / `focusin` through `editor.selectedTrackId`; button names, titles from the strings; symbols `aria-hidden`; layout per the design)
- Modify: `packages/dawcore/src/elements/daw-editor.ts` (template ~4731: `.editor=${this}`, `exportparts`; remove `_onTrackControl`, `_CONTROL_PROPS` and the listener)
- Modify: `packages/dawcore/src/events.ts`, `packages/dawcore/src/index.ts` (remove `DawTrackControlDetail`)
- Rewrite tests: `daw-track-controls.test.ts`; uses of `moveControl` / `daw-track-control` in `daw-editor-interactions.test.ts`, `daw-editor-loading.test.ts`, `daw-editor-mixer-persistence.test.ts`, `daw-editor-mixer-undo.test.ts`, `daw-editor.test.ts`; the `recording` prop in `daw-editor-recording-mute.test.ts`; strip internals in `daw-keyboard-shortcuts-shadow-focus.test.ts`, `daw-editor-layout.test.ts`, `daw-editor-reorder.test.ts`, `daw-editor-review-round1.test.ts`, `daw-editor-drag-guard.test.ts`, `daw-editor-indefinite.test.ts`, `track-reorder-handler.test.ts` (where they read them)

**Interfaces:**
- Consumes: Tasks 1–5.

- [ ] **Step 1: Record test names** of every listed file with the Global Constraints pattern, from `git show origin/dev:<file>`, into the scratchpad.
- [ ] **Step 2: Write the failing strip tests:** `'renders the four elements linked to its track, with no content'`; `'Mute shows strings.mute and speaks muteLabel'`; `'default strip speaks "Mute, Kick", not "M, Kick"'`; `'buttons named and titled with the track name; each symbol in a span aria-hidden'`; `'pointerdown or focusin anywhere selects once through editor.selectedTrackId'`; `'no second select when already selected'`; `'the editor's exportparts and the strip's exportparts name every forwarded part'`; `'a new trackControlStrings object redraws every strip'`; `'no daw-track-control event is dispatched'`.
- [ ] **Step 3: Run** → FAIL. **Step 4: Implement.**
- [ ] **Step 5: Rewrite the listed tests** to drive the mix through `updateTrack` or a click on an element's inner control, keeping each assertion.
- [ ] **Step 6: Compare names:** `comm -23 <before> <after>` per file; each removed name is renamed, replaced by a named test, or its behaviour is gone (only `daw-track-control` dispatch tests may go). List them in the commit message.
- [ ] **Step 7: Run** the whole dawcore suite → all pass; `pnpm --filter @dawcore/components typecheck` → exit 0.
- [ ] **Step 8: Layout in real browsers** (skill `browser-probes`; server `pnpm exec vite --config examples/dawcore-native/vite.config.ts --port 5291 --strictPort`): on a page whose tracks come from `addTrack({ midi })` (Playwright's WebKit loads no audio tracks on `<daw-editor>` pages, skill `e2e-playwright`; check the strips exist before measuring), in Chromium, WebKit, and Firefox if it launches: both slider inputs share one `x`; label column 71px ±2 with `Volume`/`Pan`, ≤ 96px with ellipsis for `Lautstärkeregelung`; the sliders hidden at host heights 70px and 56px. If subgrid fails somewhere, align another way and say how in the commit.
- [ ] **Step 9: Commit** `feat(dawcore)!: the track strip is made of the control elements; daw-track-control removed`.

### Task 7: E2E, the lifecycle rows, and the example page

**Files:**
- Modify: `e2e/dawcore-mixer-undo.spec.ts`, `e2e/dawcore-keyboard-focus.spec.ts` (start from PR #952's: `git fetch origin pull/952/head:pr-952`, `git show pr-952:<file>`; replace its `formatTrackControlLabel` test with `trackControlStrings`)
- Modify: `e2e/dawcore-arrangement.spec.ts`, `e2e/dawcore-drag-undo-escape.spec.ts` (where they read strip internals)
- Create: `examples/dawcore-native/mixer.html` (`<daw-keyboard-shortcuts playback undo>`; a page mixer of the four elements per track placed BEFORE the editor in the markup; a button that sets French `trackControlStrings`); link it from `examples/dawcore-native/index.html`
- Create: `e2e/dawcore-mixer-elements.spec.ts`
- Modify: root `README.md`

- [ ] **Step 1: Write** `dawcore-mixer-elements.spec.ts`: `'page controls are named by control and track'`; `'a page slider drag is one undo step'` (real `page.mouse` drag, then move focus off the range before `ControlOrMeta+z`, as `dawcore-mixer-undo.spec.ts:92` does); `'a page mute shows aria-pressed and the strip follows'`; `'French strings reach the strip and an empty page element'`; `'moveBefore of a page slider keeps it working'`; `'a page control does not change the selected track'`; `'daw-editor::part(track-controls-volume-label) styles the strip's label'` (`page.addStyleTag`, `toHaveCSS`). `'a click on a slider's word focuses its input, and Space then does not play'` (first show that Space plays with focus on the body); `'element.focus() focuses the inner control'`.
- [ ] **Step 2: Run the lifecycle rows** of the design in Chromium as a probe script (skill `browser-probes`): each row's situation, the observed behaviour written next to it in the design's table (the two "run and written down" rows included). A row whose result differs from the design goes to the maintainer before Task 8.
- [ ] **Step 3: Run** the dawcore specs against the example server (skill `e2e-playwright`, "A few specs against a server of your own"): the new spec and the four modified ones → all pass. Delete the temporary config.
- [ ] **Step 4: Prove the new spec can fail:** break the spoken name's track part, then the gesture id passed to `updateTrack`, under the running server; see the matching test fail; restore with `git checkout --`.
- [ ] **Step 5: Render `mixer.html` on a light background** (`page.addStyleTag({ content: 'body { background: #fff }' })`, screenshot) and note the result for the docs.
- [ ] **Step 6: Commit** `test(dawcore): e2e for the control elements; mixer example page`.

### Task 8: Documentation and the changesets

**Files:** every entry of the design's "Doc surface", and:
- `.changeset/dawcore-track-control-elements.md` (`'@dawcore/components': patch`): every item of the design's "Consumer-visible changes the changeset lists", with what replaces each removed thing.
- `.changeset/mixer-undo-dawcore.md`: correct lines 10-11 (the event's `gesture` field and the strip's `recording` property no longer exist).

- [ ] **Step 1: Write the docs.** Check each new sentence against its source line; write lifecycle claims only as Task 7 Step 2 observed them.
- [ ] **Step 2: Verify:** `pnpm --filter website build` → succeeds. `git grep -n "daw-track-control\b\|DawTrackControlDetail" -- . ':!CHANGELOG.md' ':!TODO.md' ':!docs/plans' ':!docs/specs/2026-11-29-*'` → only the new changeset's "removed" line. `git grep -n "recording\|daw-track-controls\|M button" -- .changeset` → every hit read and still true.
- [ ] **Step 3: Commit** `docs(dawcore): control elements, strings, selection`.

### Task 9: Whole-branch checks

- [ ] **Step 1:** `lsof -nP -iTCP:3000 -sTCP:LISTEN` (its own command). If something listens that you did not start, do not build in a way that breaks it (root `CLAUDE.md`); otherwise `pnpm build` → exit 0.
- [ ] **Step 2:** `pnpm typecheck` → exit 0.
- [ ] **Step 3:** `pnpm lint` → `0 errors`; no changed file among the warning paths.
- [ ] **Step 4:** `(cd packages/dawcore && npx vitest run)` → all pass; `(cd packages/browser && npx vitest run src/__tests__/oneOwnerPerExport.test.ts)` → pass.
- [ ] **Step 5:** The whole e2e suite: `pnpm test` (or `PORT=3077 pnpm test` with a server of your own) → all pass.
- [ ] **Step 6:** Mutation-check each new regression test of Tasks 1–6 (skill `mutation-testing`).
- [ ] **Step 7:** `git rm` this plan and the design doc (root `CLAUDE.md`). Then ask the maintainer before the outward steps: opening the PR, the #808 comment listing the strings, rewriting #485 / #457 / #484, and closing #952 with thanks.
