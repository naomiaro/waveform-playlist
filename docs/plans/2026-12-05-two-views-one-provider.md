# Two Views Under One Provider Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every view under one provider follows playback and zoom on its own, draws spectrograms, and can be hand-built from exported parts (#803).

**Architecture:** The provider keeps an ordered set of registered scroll elements (`useScrollFollow`); views (ours and hand-built) join with `registerScrollContainer`, a React 19 ref callback with cleanup. Every provider reader of "the" element loops over the set. Spectrogram canvases carry a `viewId` and their view's element; the provider's registry gains a per-view level.

**Tech Stack:** React 19, TypeScript, styled-components, vitest (jsdom/happy-dom), Playwright, Docusaurus.

**Spec:** `docs/specs/2026-12-05-two-views-one-provider-design.md` (rulings 1-8 in issue #803).

## Global Constraints

- Removed from `usePlaybackControls()`: `scrollContainerRef`, `setScrollContainer`. Added: `getScrollContainers(): readonly HTMLElement[]`, `registerScrollContainer(element: HTMLElement | null): (() => void) | undefined`.
- Removed names do not throw (no guards, no throwing getters).
- Canvas id with a view: `${clipId}-ch${N}-chunk${M}@${viewId}`; without: unchanged. Parser `^(.+)-ch(\d+)-chunk(\d+)(?:@([^@-]+))?$`. Builder throws `TypeError` for `viewId` `''` or containing `-` or `@`.
- Every PR that changes `packages/*/src` adds a changeset: `patch` for `@dawcore/*`; browser major-level entry is computed by changesets from the pending set (write the changeset as `major` for browser, `minor` for core/ui-components/spectrogram additions).
- Lint rules: `use(Context)`, `<Context value>`, no `forwardRef`, no literal element ids (`useId()`), contexts named `…Context`.
- Run each check as its own Bash call; `pnpm lint` from the repo root; port 3000 checked before build/test (use 3077 with `PORT=3077`).

## Review Focus

1. A view whose ref callback is called again with the same element (re-render with a new callback identity) keeps its place in the order — test in Task 2.
2. Removing a view while playing with automatic scroll on: the next frame follows the remaining view, no throw on a detached element — test in Task 3.
3. Two views at different row heights: each view's spectrogram canvases are drawn at their own height (the "chunks are as tall as the first" assumption must hold per view only) — test in Task 6.
4. Unregistering one view's canvas leaves the other view's canvases of the same clip/channel registered — test in Task 6.
5. A zoom with the pointer over view B: B anchors on the pointer, A on selection/cursor/centre — test in Task 3.

---

### Task 1: Canvas id with a view part (core)

**Files:**
- Modify: `packages/core/src/spectrogramCanvasId.ts`
- Test: `packages/core/src/__tests__/spectrogramCanvasId.test.ts`

**Interfaces:**
- Produces: `SpectrogramCanvasIdParts { clipId; channelIndex; chunkIndex; viewId?: string }`; `buildSpectrogramCanvasId(parts)`; `parseSpectrogramCanvasId(id): SpectrogramCanvasIdParts | null` (key `viewId` absent when the id has none); `SpectrogramCanvasRegistration` gains `viewId?: string`, `getScrollContainer?: () => HTMLElement | null`.

- [ ] **Step 1: Failing tests** — `build({clipId:'c',channelIndex:0,chunkIndex:3,viewId:'_r_1_'})` is `'c-ch0-chunk3@_r_1_'`; parse of it round-trips; parse of `'x-ch0-chunk1@y-ch0-chunk5'` is `{clipId:'x-ch0-chunk1@y',channelIndex:0,chunkIndex:5}` with no `viewId` key; parse of `'a@b-ch1-chunk2'` has clipId `'a@b'`; `«r1»` view round-trips; build throws `TypeError` for `viewId` `''`, `'a-b'`, `'a@b'`; ids without a view unchanged (existing tests stay).
- [ ] **Step 2:** `cd packages/core && npx vitest run src/__tests__/spectrogramCanvasId.test.ts` → FAIL.
- [ ] **Step 3:** Implement; update the file's header comment and the registration JSDoc (what `viewId` and `getScrollContainer` mean, and why a getter: a canvas registers before its view's element attaches; absent or `null` = the provider measures against `getScrollContainers()[0]`).
- [ ] **Step 4:** Same command → PASS. `pnpm --filter @waveform-playlist/core build`.
- [ ] **Step 5:** Commit `feat(core): spectrogram canvas ids and registrations name their view`.

### Task 2: The view registry in `useScrollFollow` and `WaveformFrame`'s cleanup

**Files:**
- Modify: `packages/browser/src/providerInternals/useScrollFollow.ts`
- Modify: `packages/browser/src/contexts/providerContexts.ts` (`PlaybackControls` fields)
- Modify: `packages/browser/src/WebAudioProvider.tsx`, `packages/browser/src/MediaElementProvider.tsx` (value wiring only; loop/anchor in Task 3)
- Modify: `packages/ui-components/src/components/WaveformFrame.tsx` (prop type and returned cleanup)
- Modify: `packages/browser/src/components/waveformFrame.tsx` (register through the public call; return the cleanup)
- Test: create `packages/browser/src/__tests__/scrollContainerRegistry.test.tsx`; extend `packages/ui-components/src/__tests__/waveformFrameClassName.test.tsx` or create `waveformFrameScrollRef.test.tsx`

**Interfaces:**
- Produces: `ScrollFollow { getScrollContainers(): readonly HTMLElement[]; registerScrollContainer(el: HTMLElement | null): (() => void) | undefined; containerDocuments: readonly Document[]; isAutomaticScroll; isAutomaticScrollRef; setAutomaticScroll }` (`scrollContainerRef`, `containerDocument`, `setScrollContainer` gone). `WaveformFrameProps.scrollContainerRef?: (el: HTMLDivElement | null) => void | (() => void)`.

- [ ] **Step 1: Failing tests** (renderHook / two mounted views under `renderWithArrangement` and under `MediaElementProvider`):
  - two `<WaveformRoot>` views → `getScrollContainers()` has both elements in mount order;
  - unmount the first → only the second remains; unmount both → `[]`;
  - registering the same element twice keeps one entry at its first place; calling a removal twice is harmless;
  - `registerScrollContainer(null)` returns `undefined`;
  - returned array is frozen and a new array each call;
  - `containerDocuments` does not change (same array identity, no provider render) when a second view in the same document registers;
  - a hand-built `<WaveformFrame scrollContainerRef={registerScrollContainer}>` registers and its unmount removes it;
  - `WaveformFrame`: a prop returning a cleanup gets the cleanup called once on unmount.
- [ ] **Step 2:** `(cd packages/browser && npx vitest run src/__tests__/scrollContainerRegistry.test.tsx)` → FAIL.
- [ ] **Step 3:** Implement. Order = a `Set` (insertion order). `containerDocuments`: state replaced only when the set of `ownerDocument`s changes; `[pageDocument]` when empty (none on the server). Drop the microtask path. `useWaveformFrame`'s ref callback calls `onScrollContainer?.(el)` and returns `registerScrollContainer(el)` combined with `onScrollContainer?.(null)` in the cleanup.
- [ ] **Step 4:** PASS; then `(cd packages/browser && npx vitest run)` — fix the readers that still use the old fields only enough to compile (Task 3 does them properly); build ui-components and browser.
- [ ] **Step 5:** Commit `feat(browser)!: views register their scroll element; getScrollContainers lists them`.

### Task 3: Follow and zoom anchor per view

**Files:**
- Modify: `packages/browser/src/WebAudioProvider.tsx:766`, `packages/browser/src/MediaElementProvider.tsx:765` (loop `centrePlayhead` over `getScrollContainers()`)
- Modify: `packages/browser/src/providerInternals/zoomAnchor.ts` (`useZoomAnchor({ getScrollContainers, containerDocuments, samplesPerPixel, sampleRate, getTimes })`)
- Test: `packages/browser/src/__tests__/zoomAnchor.test.tsx` (extend), create `packages/browser/src/__tests__/twoViewsFollow.test.tsx`

**Interfaces:**
- Consumes: Task 2's `ScrollFollow`.

- [ ] **Step 1: Failing tests:** two views, automatic scroll on, a frame of the loop at a time far right → both `scrollLeft` centred in their own `clientWidth` (mock widths 400 and 800); first view removed mid-play → next frame moves the second, no throw; a zoom with a hover point over view B → B keeps the time under the pointer, A anchors on the cursor (on screen) — numbers from `anchoredScrollLeft`; a zoom-out that clamps view A uses A's recorded position, not B's.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement: hover listeners per document in `containerDocuments` (each hover stored with the document it was heard in); scroll recorder `WeakMap<HTMLElement, number>`; the layout effect loops over `getScrollContainers()`.
- [ ] **Step 4:** PASS; whole browser suite.
- [ ] **Step 5:** Commit `fix(browser): every view follows playback and keeps its zoom anchor`.

### Task 4: Annotation keyboard scroll and `<KeyboardShortcuts>`

**Files:**
- Modify: `packages/browser/src/hooks/useAnnotationKeyboardControls.ts` (option `getScrollContainers?: () => readonly HTMLElement[]`)
- Modify: `packages/browser/src/components/KeyboardShortcuts.tsx:88-119`
- Test: `packages/browser/src/__tests__/useAnnotationKeyboardControls.scroll.test.ts`

- [ ] **Step 1: Failing tests:** two containers (widths 300, 1000): ArrowDown to an annotation fully visible in the wide one and not in the narrow → only the narrow one gets `scrollTo({ left: centre - 150, behavior: 'smooth' })`; no option → nothing scrolls; existing scroll tests ported to the new option.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** PASS. **Step 5:** Commit `feat(browser)!: annotation navigation scrolls every view (getScrollContainers option)`.

### Task 5: The view identity reaches spectrogram canvases (browser + ui-components)

**Files:**
- Create: `packages/browser/src/contexts/WaveformViewIdentityContext.ts` (`{ viewId: string; getScrollContainer: () => HTMLElement | null }`, internal, not exported; the value is created once per view)
- Modify: `packages/browser/src/components/waveformFrame.tsx` (`useId()`, a ref written by the frame's ref callback, provide the context), `packages/browser/src/components/TrackRows.tsx:183` (pass `spectrogramViewId`, `spectrogramGetScrollContainer`)
- Modify: `packages/ui-components/src/components/SmartChannel.tsx`, `SpectrogramChannel.tsx` (props `viewId?`, `getScrollContainer?: () => HTMLElement | null`; into the id and the registration; a new getter identity does not re-register canvases — read it through a ref at registration)
- Test: `packages/ui-components/src/__tests__/SpectrogramChannelView.test.tsx` (create)

- [ ] **Step 1: Failing tests:** a `SpectrogramChannel` with `viewId='_r_1_'` registers ids ending `@_r_1_` and passes `viewId` and `getScrollContainer`; the view identity context value keeps its identity across a re-render of the root and the element attaching; without them, ids and registration are as today (no `viewId` key).
- [ ] **Step 2–4:** run FAIL → implement → PASS; build ui-components.
- [ ] **Step 5:** Commit `feat(ui-components): a spectrogram channel registers with its view`.

### Task 6: `SpectrogramProvider` registry per view

**Files:**
- Modify: `packages/spectrogram/src/SpectrogramProvider.tsx` (registry `Map<clipId, Map<viewKey, { getScrollContainer?: () => HTMLElement | null; channels: Map<number, ChannelInfo> }>>`, `viewKey = viewId ?? ''`; one render item per (clip, view); `getVisibleChunkRange` calls the view's getter, else / on `null` `usePlaybackControls().getScrollContainers()[0]`)
- Modify: `packages/spectrogram/src/spectrogram-helpers.ts` (`parseCanvasId` returns `viewId`; `registeredClipRange` per view)
- Test: create `packages/spectrogram/src/__tests__/twoViews.test.tsx` (pattern: `registeredRange.test.tsx`)

- [ ] **Step 1: Failing tests:** same clip registered by two views (heights 60 and 120) → the worker's `renderChunks` is called for both views' canvas ids with `canvasHeight` 60 and 120 respectively; unregistering view A's canvases leaves view B's (a later pass still renders B); a view's chunk tiers use its own getter's element (`scrollLeft` 0 vs 5000 → different `viewportIndices` order of calls), including when the getter returned `null` at registration and the element at the pass.
- [ ] **Step 2–4:** FAIL → implement → PASS; whole spectrogram suite.
- [ ] **Step 5:** Commit `fix(spectrogram): every view under the provider draws its spectrogram`.

### Task 7: Recording example, changesets, docs

**Files:**
- Modify: `website/src/components/examples/RecordingExample.tsx:196,513` (loop over `getScrollContainers()`)
- Create: `.changeset/two-views-one-provider.md` (browser major, core/ui-components/spectrogram minor)
- Modify: the doc surface listed in the spec ("Doc surface"), `.changeset/shared-hooks-and-controls.md` if it names the removed fields
- [ ] **Step 1:** `grep -rn -E 'scrollContainerRef|setScrollContainer' packages website docs .changeset PROJECT_STRUCTURE.md README.md examples` → only upgrade-guide "Before" text remains.
- [ ] **Step 2:** upgrade entries: "`scrollContainerRef` and `setScrollContainer` are replaced by `getScrollContainers()` and `registerScrollContainer`" (Find: `grep -rnwE 'scrollContainerRef|setScrollContainer'`; one view `getScrollContainers()[0]`; hand-built view `scrollContainerRef={registerScrollContainer}`; `<Activity>` order line; leftover read is `undefined`), and "`useAnnotationKeyboardControls`: `scrollContainerRef` option → `getScrollContainers`".
- [ ] **Step 3:** `pnpm --filter website build` → success; heading ids checked in `website/build`.
- [ ] **Step 4:** Commit `docs: two views under one provider; upgrade entries`.

### Task 8: Example page `/examples/multiple-views` and e2e

**Files:**
- Create: `website/src/components/examples/MultipleViewsExample.tsx`, `website/src/pages/examples/multiple-views.tsx` (`createLazyExample`), `e2e/multiple-views.spec.ts`, `website/static/img/social/multiple-views.png` (1200x630, same pipeline as siblings)
- Modify: `website/src/pages/examples/index.tsx` (card), root `README.md` (table), `e2e/areas.ts` (route in `react` and `spectrogram` lists)

- [ ] **Step 1:** The page: tracks rendered as spectrogram under `WebAudioProvider` + `SpectrogramProvider`; view 1 = `WaveformRoot` composition of browser parts (as `FlexibleApiExample`); view 2 = hand-built from ui-components (`WaveformFrame` with `scrollContainerRef={registerScrollContainer}`, `WaveformViewInfoContext`, `ScrollViewportProvider`, `ClipViewportOriginProvider`, `SpectrogramChannel` rows with `viewId` from `useId()` and `getScrollContainer={() => ref.current}`, a `Playhead`, a click that calls `seekTo`) at another row height; zoom buttons, automatic-scroll checkbox, a "Remove first view"/"Restore" button. Each view root has `data-testid` via `className`-free wrappers (no literal ids).
- [ ] **Step 2: Spec** — zoomed in, play 6 s: both views' scroll elements `scrollLeft > 0`, each ≈ playhead px − clientWidth/2 (±2 px); remove view 1, play: view 2 still moves; spectrogram: a non-black pixel in a canvas of each view (pattern from existing spectrogram e2e); zoom with the mouse over view 2: time under the pointer kept (±1 px) while view 1 anchors on the cursor.
- [ ] **Step 3:** `E2E_AREA=spectrogram PORT=3077 pnpm test e2e/multiple-views.spec.ts` → PASS; prove it against `dev`'s browser/spectrogram src (spec must FAIL there).
- [ ] **Step 4:** Commit `docs(examples): multiple views under one provider, one built from ui-components parts`.
