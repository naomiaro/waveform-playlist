# Two Views Under One Provider Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every view under one provider follows playback and zoom on its own, draws spectrograms, and can be hand-built from exported parts (#803).

**Architecture:** The provider keeps an ordered set of registered scroll elements and a number per element (`useScrollFollow`); views (ours and hand-built) join with `registerScrollContainer`, a React 19 ref callback with cleanup. Every provider reader of "the" element loops over the set. Spectrogram canvases carry their view's number and a getter for its element; the spectrogram registry gains a per-view level.

**Tech Stack:** React 19, TypeScript, styled-components, vitest (jsdom/happy-dom), Playwright, Docusaurus.

**Spec:** `docs/specs/2026-12-05-two-views-one-provider-design.md` (rulings 1-10 in issue #803).

## Global Constraints

- Removed from `usePlaybackControls()`: `scrollContainerRef`, `setScrollContainer`. Added: `getScrollContainers(): readonly HTMLElement[]`, `registerScrollContainer(element: HTMLElement | null): (() => void) | undefined`, `getViewNumber(element: HTMLElement | null): number | undefined`.
- Canvas id with a view: `${clipId}-ch${N}-chunk${M}@${viewNumber}`; without: unchanged. Parser `^(.+)-ch(\d+)-chunk(\d+)(?:@(\d+))?$`. Builder: `TypeError` for a `viewNumber` that is not a safe integer ≥ 1.
- Removed names do not throw (no guards, no throwing getters).
- Changeset for every package whose `src` changes (browser, core, ui-components, spectrogram).
- Lint rules: `use(Context)`, `<Context value>`, no `forwardRef`, no literal element ids, contexts named `…Context`.
- Each check is its own Bash call; `pnpm lint` from the repo root; check port 3000 before a build or test (own server on 3077, `PORT=3077`).

## Review Focus

1. A view removed while playing with automatic scroll on: the next frame follows the remaining view, no throw — Task 3.
2. A zoom with the pointer over view B: B anchors on the pointer, A on selection/cursor/centre — Task 3.
3. Two views at different row heights: each view's canvases drawn at their own height — Task 6.
4. Finishing (clip X, view A) while (X, view B) is queued, then a config change on another track: B's canvases of X still get drawn — Task 6.
5. A hand-built view whose rows' `getViewNumber` returns `undefined` (element not registered yet): ids without a view part, no throw — Task 5.

---

### Task 1: Canvas id with a view number (core)

**Files:**
- Modify: `packages/core/src/spectrogramCanvasId.ts`
- Test: `packages/core/src/__tests__/spectrogramCanvasId.test.ts`; `packages/dawcore-spectrogram/src/worker/__tests__/` (find the pool's routing test) for an `@` id

**Interfaces:**
- Produces: `SpectrogramCanvasIdParts { clipId; channelIndex; chunkIndex; viewNumber?: number }`; `buildSpectrogramCanvasId(parts)`; `parseSpectrogramCanvasId(id)` (no `viewNumber` key without one); `SpectrogramCanvasRegistration` gains `viewNumber?: number`, `getScrollContainer?: () => HTMLElement | null`.

- [ ] **Step 1: Failing tests** — `build({clipId:'c',channelIndex:1,chunkIndex:3,viewNumber:2})` is `'c-ch1-chunk3@2'` and round-trips; parse `'x-ch0-chunk1@5-ch0-chunk2'` → `{clipId:'x-ch0-chunk1@5',channelIndex:0,chunkIndex:2}` (no `viewNumber` key); parse `'a@b-ch1-chunk2'` → clipId `'a@b'`; build throws `TypeError` for `viewNumber` `0`, `-1`, `1.5`, `NaN`; the pool routes `'c-ch1-chunk3@2'` to channel 1's worker.
- [ ] **Step 2:** `(cd packages/core && npx vitest run src/__tests__/spectrogramCanvasId.test.ts)` → FAIL.
- [ ] **Step 3:** Implement; rewrite the header comment and the registration JSDoc (`viewNumber`; `getScrollContainer` is a getter because a canvas registers on mount before a value carried by state can reach it; absent/`null` = `getScrollContainers()[0]`).
- [ ] **Step 4:** PASS; `pnpm --filter @waveform-playlist/core build`.
- [ ] **Step 5:** Commit `feat(core): spectrogram canvas ids and registrations name their view`.

### Task 2: The registry, view numbers, and `WaveformFrame`'s cleanup

**Files:**
- Modify: `packages/browser/src/providerInternals/useScrollFollow.ts`, `packages/browser/src/contexts/providerContexts.ts`, `packages/browser/src/WebAudioProvider.tsx`, `packages/browser/src/MediaElementProvider.tsx` (value wiring), `packages/browser/src/components/waveformFrame.tsx`
- Modify: `packages/ui-components/src/components/WaveformFrame.tsx`
- Test: create `packages/browser/src/__tests__/scrollContainerRegistry.test.tsx`, `packages/ui-components/src/__tests__/waveformFrameScrollRef.test.tsx`

**Interfaces:**
- Produces: `ScrollFollow { getScrollContainers; registerScrollContainer; getViewNumber; forEachScrollContainer(fn: (el: HTMLElement) => void): void; containerDocuments: readonly Document[]; isAutomaticScroll; isAutomaticScrollRef; setAutomaticScroll }`; `PlaybackControls` gains the three public functions; `WaveformFrameProps.scrollContainerRef?: (el: HTMLDivElement | null) => void | (() => void)`.

- [ ] **Step 1: Failing tests** (under both providers):
  - two `<WaveformRoot>` views → `getScrollContainers()` both, mount order; `getViewNumber` 1 and 2;
  - unmount the first → only the second; both → `[]`; remount a view → last, number 3;
  - same element registered twice → one entry, first place; removal twice harmless;
  - `registerScrollContainer(null)` → `undefined`; `getViewNumber(null)` and of an unregistered element → `undefined`;
  - `getScrollContainers()` frozen, same array until the set changes;
  - provider render count unchanged when a second view in the same document registers (count with a child that calls `usePlaybackControls()`), and the context value keeps its identity;
  - a hand-built `<WaveformFrame scrollContainerRef={stableCallback}>` registers and its unmount removes it; an inline callback keeps its place and number across re-renders (ruling 10, revised);
  - `<StrictMode>` keeps the order; `<Activity mode="hidden">` removes it, `"visible"` re-adds it last with the same number;
  - `WaveformFrame`: a prop returning a cleanup → cleanup once on unmount and the prop not called with `null`; a prop returning nothing → called with `null` on unmount.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement per the spec ("Inside the providers"); a removal settles in a microtask (ruling 10, revised); update all compile-breaking readers minimally (Task 3 does them properly).
- [ ] **Step 4:** PASS; whole browser and ui-components suites; build both.
- [ ] **Step 5:** Commit `feat(browser)!: views register their scroll element; getScrollContainers lists them`.

### Task 3: Follow and zoom anchor per view

**Files:**
- Modify: `packages/browser/src/WebAudioProvider.tsx:766`, `packages/browser/src/MediaElementProvider.tsx:765`, `packages/browser/src/providerInternals/zoomAnchor.ts` (`useZoomAnchor({ forEachScrollContainer, containerDocuments, samplesPerPixel, sampleRate, getTimes })`)
- Test: `packages/browser/src/__tests__/zoomAnchor.test.tsx`, create `packages/browser/src/__tests__/twoViewsFollow.test.tsx`

- [ ] **Step 1: Failing tests:** two views (mock `clientWidth` 400 and 800), automatic scroll on, a loop frame at a far-right time → each centred in its own width; first view removed mid-play → next frame moves the second, no throw; zoom with hover over B → B keeps the time under the pointer, A anchors on the on-screen cursor (expected numbers from `anchoredScrollLeft`); a zoom-out that clamps A uses A's recorded position.
- [ ] **Step 2–4:** FAIL → implement → PASS; browser suite.
- [ ] **Step 5:** Commit `fix(browser): every view follows playback and keeps its zoom anchor`.

### Task 4: Annotation keyboard scroll

**Files:**
- Modify: `packages/browser/src/hooks/useAnnotationKeyboardControls.ts`, `packages/browser/src/components/KeyboardShortcuts.tsx:88-119`
- Test: `packages/browser/src/__tests__/useAnnotationKeyboardControls.scroll.test.ts`

- [ ] **Step 1: Failing tests:** containers 300 and 1000 wide: ArrowDown to an annotation visible only in the wide one → only the narrow gets `scrollTo({ left: centre - 150, behavior: 'smooth' })`; a `null` entry skipped; an inline `getScrollContainers` across re-renders keeps the `shortcuts` array identity; no option → nothing scrolls; existing tests ported.
- [ ] **Step 2–4:** FAIL → implement (latest-value ref in a layout effect) → PASS.
- [ ] **Step 5:** Commit `feat(browser)!: annotation navigation scrolls every view (getScrollContainers option)`.

### Task 5: The view reaches its spectrogram canvases

**Files:**
- Create: `packages/browser/src/contexts/WaveformViewIdentityContext.ts` (internal: `{ getViewNumber: () => number | undefined; getScrollContainer: () => HTMLElement | null }`)
- Modify: `packages/browser/src/components/waveformFrame.tsx`, `packages/browser/src/components/TrackRows.tsx:183`, `packages/ui-components/src/components/SmartChannel.tsx`, `SpectrogramChannel.tsx`
- Test: create `packages/ui-components/src/__tests__/SpectrogramChannelView.test.tsx`, `packages/browser/src/__tests__/viewIdentity.test.tsx`

- [ ] **Step 1: Failing tests:** `SpectrogramChannel` with `getViewNumber={() => 2}` registers ids ending `@2` with `viewNumber: 2` and the getter; `() => undefined` or no prop → today's ids and no `viewNumber` key; a new getter identity registers nothing again; under two `<WaveformRoot>` views the canvases of one clip register with view numbers 1 and 2; the identity context value keeps its identity across root re-renders.
- [ ] **Step 2–4:** FAIL → implement → PASS; build ui-components and browser.
- [ ] **Step 5:** Commit `feat(ui-components): a spectrogram channel registers with its view`.

### Task 6: `SpectrogramProvider` per view

**Files:**
- Modify: `packages/spectrogram/src/SpectrogramProvider.tsx`, `packages/spectrogram/src/spectrogram-helpers.ts` (`parseCanvasId` returns `viewNumber`; `registeredClipRange` per view)
- Test: create `packages/spectrogram/src/__tests__/twoViews.test.tsx` (patterns: `registeredRange.test.tsx`, `unfinishedPass.test.tsx`)

- [ ] **Step 1: Failing tests:** one clip in two views (heights 60, 120) → `renderChunks` for both views' ids with heights 60 and 120; unregistering view 1's canvases leaves view 2's; each view's tiers follow its own getter's element (`scrollLeft` 0 vs 5000), including a getter that returned `null` at registration; Review Focus 4 (unfinished per (clip, view)).
- [ ] **Step 2–4:** FAIL → implement → PASS; spectrogram suite.
- [ ] **Step 5:** Commit `fix(spectrogram): every view under the provider draws its spectrogram`.

### Task 7: Recording example, changesets, docs

**Files:**
- Modify: `website/src/components/examples/RecordingExample.tsx:196,513-523` (loop over `getScrollContainers()`; drop the controls-width subtraction after checking it in the browser)
- Create: `.changeset/two-views-one-provider.md`
- Modify: every file in the spec's "Doc surface"

- [ ] **Step 1:** `git grep -n -E 'scrollContainerRef|setScrollContainer|#803|mounted last' -- website packages docs .changeset PROJECT_STRUCTURE.md README.md examples` → only upgrade "Before" text remains.
- [ ] **Step 2:** Upgrade entries (Find: `grep -rnwE 'scrollContainerRef|setScrollContainer'`): one view `getScrollContainers()[0]`; a hand-built view's `scrollContainerRef`; leftover reads `undefined`; `<Activity>` line. Annotation option entry. `composing-the-view.md` section for several views and hand-built views.
- [ ] **Step 3:** `pnpm --filter website build` → success; heading ids checked in `website/build`.
- [ ] **Step 4:** Commit `docs: two views under one provider; upgrade entries`.

### Task 8: Example page `/examples/multiple-views` and e2e

**Files:**
- Create: `website/src/components/examples/MultipleViewsExample.tsx`, `website/src/pages/examples/multiple-views.tsx`, `e2e/multiple-views.spec.ts`, `website/static/img/social/example-multiple-views.png`
- Modify: `website/src/pages/examples/index.tsx`, root `README.md`, `e2e/areas.ts` (`react` and `spectrogram`)

- [ ] **Step 1:** The page per the spec's "Example page".
- [ ] **Step 2: Spec** — zoomed in, play 6 s: each view's `scrollLeft` ≈ playhead px − clientWidth/2 (±2 px); remove view 1, play: view 2 moves; a non-black pixel in a canvas of each view; zoom with the mouse over view 2: time under the pointer kept (±1 px), view 1 anchors on the cursor.
- [ ] **Step 3:** `PORT=3077 E2E_AREA=spectrogram pnpm test e2e/multiple-views.spec.ts` → PASS; against `dev`'s package sources → FAIL.
- [ ] **Step 4:** Commit `docs(examples): multiple views under one provider, one built from ui-components parts`.
