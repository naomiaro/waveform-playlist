# Timeline Grid Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An optional timeline grid in both editors, in time mode and beats mode: `grid` on `<daw-editor>`, `<WaveformGrid />` inside React's `<WaveformTracks>`.

**Architecture:** The grid rules (stripe ranges, the forced-colours dash, when the grid counts as drawn) live in core. dawcore's `<daw-grid>` gains time mode and is rendered by `<daw-editor>` when `grid` is set. React gets a `SmartGrid` canvas in ui-components that shares `SmartScale`'s tick computation, drawn by `WaveformTracks` when it holds a `<WaveformGrid />` marker. While the grid is drawn, track rows go transparent and a selected row takes a see-through tint from a theme key / CSS variable.

**Tech Stack:** TypeScript, React 19 + styled-components 6, Lit 3, vitest (jsdom / happy-dom), Playwright.

**Spec:** `docs/specs/2026-12-08-timeline-grid-design.md` (read it first; this plan does not repeat its reasons).

## Global Constraints

- Root `CLAUDE.md` rules apply; in particular: one owner per exported name, development-only code guarded at the site (`try { if (process.env.NODE_ENV !== 'production') … } catch {}`), no literal element ids, `.attrs()` for per-render styles, `use(Context)`, every check its own Bash call, prettier on changed files only, `git commit -F - <<'EOF'` for messages with backticks.
- Work on branch `feat/react-beat-grid` (exists; the spec is committed there). Before running tests: `pnpm install` and `pnpm build` (check port 3000 first: `lsof -nP -iTCP:3000 -sTCP:LISTEN`; if something listens, do not build in this checkout, ask).
- After changing a package that others import (core, ui-components), rebuild it (`pnpm --filter @waveform-playlist/<pkg> build`) before testing a downstream package.
- Lines are 1 CSS pixel in both editors, no width setting (maintainer).
- Forced colours: lines in `FORCED_SYSTEM_COLORS.gridLine`, major solid, minor dashed with `FORCED_GRID_MINOR_DASH`, no stripes.
- Stripes: beats mode only, every other beat, beat from 12 px (inclusive) to 512 px (exclusive).
- Theme keys (optional in `WaveformTheme`, set in `defaultTheme` and `darkTheme`): `gridMajorLineColor`, `gridMinorLineColor`, `gridHighlightColor`, `gridSelectedTrackBackground`.
- dawcore CSS custom properties: `--daw-grid-major-line`, `--daw-grid-minor-line`, `--daw-grid-highlight` (unchanged), `--daw-grid-selected-row-background` (new, fallback `rgba(99, 199, 95, 0.08)`).
- No ready-made React composition includes the grid.
- Changesets: core, ui-components, browser `minor`; `@dawcore/components` `patch`.
- No other DAW's name in code comments, changesets, docs or PR text.

## Review Focus

1. **Grid on, beats mode, a zoom so far out that no tick step exists** (dawcore: `computeMusicalTicks` returns none; React: same). Expect: no lines, no stripes, no error; rows still transparent (the grid counts as drawn). Test in Task 2 and Task 5.
2. **Scale mode switched from code while the grid is on** (`editor.scaleMode = 'temporal'` with `scale-mode="beats"` still in the markup; React `scaleMode` prop flipped). Expect the grid to redraw in the new mode and row transparency to follow. Test in Task 3 and Task 6.
3. **The selected track removed, or selection moved, while the grid is on.** Expect the tint to follow the selection only (no stale tinted row). Test in Task 6 (React re-render with a new `selectedTrackId`) and Task 3 (dawcore `selectedTrackId` change).
4. **An app theme that sets only some grid keys, or a theme object without them** (typed against the old interface). Expect the missing ones to fall back to the default theme's values, no `undefined` reaching the canvas. Test in Task 5.
5. **A grid with a ruler hidden** (React view without `<WaveformTimescale />`; dawcore without `timescale`). Expect lines at the pixels the ruler would draw. Test in Task 5 (`SmartGrid` alone) and Task 2 (`<daw-grid>` alone).

---

### Task 1: Core grid rules

**Files:**

- Create: `packages/core/src/gridStripes.ts` (moved from `packages/dawcore/src/utils/grid-stripes.ts`)
- Create: `packages/core/src/gridDrawn.ts`
- Modify: `packages/core/src/forcedColors.ts` (add the dash; reword the `gridLine` comment to "the grid's lines, both modes")
- Modify: `packages/core/src/index.ts`
- Create: `packages/core/src/__tests__/gridStripes.test.ts` (moved from `packages/dawcore/src/__tests__/grid-stripes.test.ts`, imports changed)
- Create: `packages/core/src/__tests__/gridDrawn.test.ts`
- Modify: `packages/core/src/__tests__/forcedColors.test.ts`
- Delete: `packages/dawcore/src/utils/grid-stripes.ts`, `packages/dawcore/src/__tests__/grid-stripes.test.ts`
- Modify: `packages/dawcore/src/elements/daw-grid.ts` (import `beatStripeRanges` and `BeatStripeRange` from core instead; nothing else changes here)

**Interfaces:**

- Produces: `beatStripeRanges(params: BeatStripeRangeParams): BeatStripeRange[]` (same behaviour and doc comment as `stripeRanges`, "`<daw-grid>` stripes" reworded to "the grid's beat stripes"); `interface BeatStripeRange { start: number; end: number }`; `interface BeatStripeRangeParams` (same fields as `StripeRangeParams`, `pixelOf` optional).
- Produces: `FORCED_GRID_MINOR_DASH: readonly number[]` = `[3, 3]` (frozen).
- Produces: `isGridDrawn(state: { scaleMode: 'temporal' | 'beats'; hasTempo: boolean }): boolean` — `true` for `'temporal'`, `hasTempo` for `'beats'`. It is called only when the option is on.

- [ ] **Step 1: Move the stripe tests to core and write the new tests**

`gridStripes.test.ts`: the 18 existing cases with `stripeRanges` renamed to `beatStripeRanges`, plus:

```ts
it('places stripes with a pixelOf the caller gives', () => {
  const pixelOf = (tick: number) => Math.floor(tick / 9.6) + 3;
  expect(
    beatStripeRanges({
      ...AT_100_PX,
      meterEntries: FOUR_FOUR,
      startPixel: 0,
      endPixel: 400,
      pixelOf,
    })
  ).toEqual([
    { start: 3, end: 103 },
    { start: 203, end: 303 },
  ]);
});
```

`gridDrawn.test.ts`:

```ts
it.each([
  [{ scaleMode: 'temporal', hasTempo: false }, true],
  [{ scaleMode: 'temporal', hasTempo: true }, true],
  [{ scaleMode: 'beats', hasTempo: true }, true],
  [{ scaleMode: 'beats', hasTempo: false }, false],
] as const)('isGridDrawn(%o) is %s', (state, drawn) => {
  expect(isGridDrawn(state)).toBe(drawn);
});
```

`forcedColors.test.ts`: `expect(FORCED_GRID_MINOR_DASH).toEqual([3, 3]); expect(Object.isFrozen(FORCED_GRID_MINOR_DASH)).toBe(true);`

- [ ] **Step 2: Run them, expect FAIL** — `(cd packages/core && npx vitest run src/__tests__/gridStripes.test.ts src/__tests__/gridDrawn.test.ts src/__tests__/forcedColors.test.ts)`: unresolved imports.

- [ ] **Step 3: Implement** — move the file body, rename, export the three names from `index.ts` (`export * from './gridStripes'`, `'./gridDrawn'`; the dash from `forcedColors.ts`, already exported by `*`).

- [ ] **Step 4: Run the three files, expect PASS.** Then the whole core suite: `(cd packages/core && npx vitest run)`, expect all pass.

- [ ] **Step 5: Build core** — `pnpm --filter @waveform-playlist/core build`; then `grep -c 'beatStripeRanges\|FORCED_GRID_MINOR_DASH\|isGridDrawn' packages/core/dist/index.d.ts` prints a number above 0.

- [ ] **Step 6: Commit** — `feat(core): beatStripeRanges, FORCED_GRID_MINOR_DASH, isGridDrawn` (the files above).

---

### Task 2: `<daw-grid>` in both modes

**Files:**

- Modify: `packages/dawcore/src/elements/daw-grid.ts`
- Modify: `packages/dawcore/src/__tests__/daw-grid.test.ts`

**Interfaces:**

- Consumes: `beatStripeRanges`, `FORCED_GRID_MINOR_DASH` (Task 1).
- Produces: `<daw-grid>` properties, all `attribute: false` like its others: `scaleMode: 'temporal' | 'beats'` (default `'temporal'`), `samplesPerPixel` (default `DEFAULT_SAMPLES_PER_PIXEL`), `sampleRate` (default `DEFAULT_SAMPLE_RATE`). `length` stays the drawn width in both modes: the editor passes the ruler's width (Task 3). Beats mode is exactly today's drawing; time mode draws `computeTimeTicks({ samplesPerPixel, sampleRate, width: length, startPixel, endPixel, labelCharWidth: labelCharWidth() })` lines and no stripes.

- [ ] **Step 1: Write the failing tests** in `daw-grid.test.ts` (fake 2D context as the file already does; it records `stroke` x positions, `fillRect` calls and `setLineDash` arguments):
  - `'defaults to time mode'`: a fresh `<daw-grid>` has `scaleMode === 'temporal'`.
  - `'draws a line at every computeTimeTicks pixel in time mode, and no stripes'`: `samplesPerPixel = 1000`, `sampleRate = 48000`, `length = 2000`, height 100; the x of every `moveTo` equals `computeTimeTicks({...same, startPixel: 0, endPixel: 1000, labelCharWidth: labelCharWidth()}).map(t => t.pixel + 0.5)` for chunk 0; zero `fillRect` calls with the highlight colour.
  - `'beats mode draws as before'`: the existing beats tests set `scaleMode = 'beats'` and keep their expectations.
  - `'draws nothing and throws nothing at a beats zoom with no tick step'`: `scaleMode = 'beats'`, `ticksPerPixel = 1e9`; no `stroke`, no `fillRect` with the highlight.
  - `'dashes minor lines with core's dash in forced colours'`: `setLineDash` receives `FORCED_GRID_MINOR_DASH` for a minor tick, in time mode.
  - `'redraws when scaleMode changes'`: switch `'beats'` → `'temporal'` after a draw; the second draw's lines equal the time ticks.

- [ ] **Step 2: Run** `(cd packages/dawcore && npx vitest run src/__tests__/daw-grid.test.ts)` — the new cases FAIL.

- [ ] **Step 3: Implement** — `willUpdate()` picks the tick source by `scaleMode`; stripes only in beats mode via `beatStripeRanges` (no `pixelOf`: dawcore's default rounding); the local `FORCED_MINOR_DASH` is replaced by core's. Update the class doc comment (both modes; stripes beats-only).

- [ ] **Step 4: Run the file, expect PASS**; then `(cd packages/dawcore && npx vitest run)`, expect all pass (the editor still renders `<daw-grid>` in beats mode until Task 3: it must now set `scaleMode = 'beats'` on it; add `.scaleMode=${this.scaleMode}` to the existing template in this task so nothing regresses).

- [ ] **Step 5: Commit** — `feat(dawcore): <daw-grid> draws time-mode lines`.

---

### Task 3: `grid` on `<daw-editor>`, transparent rows, selected-row tint

**Files:**

- Modify: `packages/dawcore/src/elements/daw-editor.ts` (property near `timescale` at `:448`; render near `:5920`; styles near `:1581-1589`; `rendersOnHeightChange` at `:1469`)
- Test: `packages/dawcore/src/__tests__/daw-editor-grid.test.ts` (new)
- Modify: `examples/dawcore-native/beats-grid.html`, `examples/dawcore-native/beat-map-grid.html`, `examples/dawcore-tone/beats-grid.html`, and every other example page with `scale-mode="beats"` (`grep -rlE 'scale-mode="beats"|scaleMode = .beats.' examples`): add `grid`. `beats-grid.html` also gets a "Grid" checkbox that sets `editor.grid`.
- Modify: `e2e/forced-colors.spec.ts`, `e2e/dawcore-annotation-lane-height.spec.ts`, `e2e/ruler-contrast.spec.ts`, `e2e/snap-resolution.spec.ts` where they open a dawcore page in beats mode and query `daw-grid` (the pages now carry `grid`; check each still finds it).

**Interfaces:**

- Consumes: `isGridDrawn` (Task 1); `<daw-grid>` properties (Task 2).
- Produces: `@property({ type: Boolean }) grid = false` on `DawEditorElement` (public; checklist answers are in the spec). A private getter `_gridDrawn` = `this.grid && isGridDrawn({ scaleMode: this.scaleMode, hasTempo: true })` (dawcore's tempo is always valid: its setters refuse a bad `bpm` or meter). `.timeline` gets class `grid-drawn` when `_gridDrawn`.

- [ ] **Step 1: Write the failing tests** (`daw-editor-grid.test.ts`, mounting the editor as `daw-editor-layout.test.ts` does):
  - `'renders no <daw-grid> without grid, in either mode'`.
  - `'renders <daw-grid> with grid in time mode, with the ruler's width'`: `scaleMode` temporal, `grid` set; `daw-grid.scaleMode === 'temporal'`, and its `length` equals the width `<daw-ruler>` computes (read the ruler's `_widthX` through a cast, or compare with the documented formula: `Math.ceil(max(duration, totalWidth·spp/sr)·sr/spp)`).
  - `'renders <daw-grid> with grid in beats mode'`: `scaleMode = 'beats'` set FROM CODE while the attribute says `temporal` (Review Focus 2); `daw-grid.scaleMode === 'beats'` and `.timeline` has `grid-drawn`.
  - `'rows are transparent only while the grid is drawn'`: read the adopted stylesheet text (as other editor style tests do) for `.timeline.grid-drawn .track-row { background: transparent` and assert no rule starts with `:host([scale-mode='beats']) .track-row` any more; `.timeline` lacks `grid-drawn` with `grid` off in beats mode.
  - `'the selected row takes --daw-grid-selected-row-background over the grid'`: the stylesheet has `.timeline.grid-drawn .track-row.selected { background: var(--daw-grid-selected-row-background, rgba(99, 199, 95, 0.08))`; after `selectedTrackId` moves to another track, only that row has `selected` (Review Focus 3).
  - `'the empty grid follows the area height in time mode too'`: no tracks, `grid` set, temporal: `<daw-grid>.height === _emptyGridHeight`; `_viewport.rendersOnHeightChange()` is `true`; with `grid` off it is `false`.

- [ ] **Step 2: Run** `(cd packages/dawcore && npx vitest run src/__tests__/daw-editor-grid.test.ts)` — FAIL.

- [ ] **Step 3: Implement** — the property; the render condition `this._gridDrawn` (pass `.scaleMode`, `.samplesPerPixel=${this.samplesPerPixel}`, `.sampleRate=${this.effectiveSampleRate}`, and `.length` = the ruler's width in time mode, `_totalWidth` in beats mode; compute the time-mode width with the same formula as `daw-ruler.ts` `_computeWidth`, from the values the editor passes the ruler); `rendersOnHeightChange` → `this._gridDrawn && this._getOrderedTracks().length === 0`; replace the three `:host([scale-mode='beats'])` rules with `.timeline.grid-drawn …` equivalents and add the selected-row rule (keep the clip-container inset tint).

- [ ] **Step 4: Run the file, expect PASS**; then the whole dawcore suite, expect all pass.

- [ ] **Step 5: Edit the example pages** (add `grid`; the checkbox on `beats-grid.html`). Start the example server (`pnpm exec vite --config examples/dawcore-native/vite.config.ts --port 5191 --strictPort`), open `beats-grid.html` in the Playwright MCP browser, toggle the grid and the scale mode, take a screenshot of each state into `.playwright-mcp/`; stop the server.

- [ ] **Step 6: Commit** — `feat(dawcore): grid attribute in both scale modes; rows follow the drawn grid` (body notes the `scale-mode` attribute-selector bug this fixes).

---

### Task 4: Theme keys and `Track`'s selected background

**Files:**

- Modify: `packages/ui-components/src/wfpl-theme.ts`
- Modify: `packages/ui-components/src/components/Track.tsx`
- Test: `packages/ui-components/src/__tests__/trackSelectedBackground.test.tsx` (new), `packages/ui-components/src/__tests__/themeContrast.test.tsx` (only if it enumerates keys)

**Interfaces:**

- Produces: in `WaveformTheme`, optional `gridMajorLineColor?: string`, `gridMinorLineColor?: string`, `gridHighlightColor?: string`, `gridSelectedTrackBackground?: string`, each with a one-line doc comment (what it colours; `transparent` turns the stripes / the tint off). Starting values (tune in Task 7's screenshot check):
  - `defaultTheme` (white behind the grid): major `rgba(0, 0, 0, 0.14)`, minor `rgba(0, 0, 0, 0.07)`, highlight `rgba(0, 0, 0, 0.03)`, selected `rgba(0, 112, 224, 0.08)`.
  - `darkTheme` (amber `#c49a6c` behind the grid): major `rgba(0, 0, 0, 0.24)`, minor `rgba(0, 0, 0, 0.12)`, highlight `rgba(0, 0, 0, 0.05)`, selected `rgba(255, 255, 255, 0.16)`.
- Produces: `TrackProps.selectedBackgroundColor?: string`: when given, a selected track's background is it instead of `theme.selectedTrackBackground`.

- [ ] **Step 1: Write the failing test** — render `<Track isSelected selectedBackgroundColor="rgba(1, 2, 3, 0.5)" backgroundColor="transparent">` under the default theme: the channel container's computed background is `rgba(1, 2, 3, 0.5)`; without the prop it is `selectedTrackBackground` (today's behaviour); not selected with the prop: `transparent`. And: `defaultTheme` and `darkTheme` each define all four keys as non-empty strings.

- [ ] **Step 2: Run** `(cd packages/ui-components && npx vitest run src/__tests__/trackSelectedBackground.test.tsx)` — FAIL.

- [ ] **Step 3: Implement** the keys, the values and the prop (transient `$selectedBackgroundColor` on `ChannelContainer`).

- [ ] **Step 4: Run, expect PASS**; then the whole ui-components suite.

- [ ] **Step 5: Commit** — `feat(ui-components): grid theme keys; Track selectedBackgroundColor`.

---

### Task 5: `SmartGrid` and the shared ruler ticks

**Files:**

- Create: `packages/ui-components/src/hooks/useRulerChunkTicks.ts` (internal, not exported)
- Modify: `packages/ui-components/src/components/SmartScale.tsx` (use the hook; no behaviour change)
- Create: `packages/ui-components/src/components/SmartGrid.tsx`
- Modify: `packages/ui-components/src/components/index.tsx` (`export * from './SmartGrid'`)
- Modify: `packages/ui-components/src/contexts/ScrollViewport.tsx` (optional `containerHeight`)
- Create: `packages/ui-components/src/stories/SmartGrid.stories.tsx`
- Test: `packages/ui-components/src/__tests__/smartGrid.test.tsx` (new); the existing `smartScale*.test.tsx`, `canvasDrawVersionStamping.test.tsx` must stay green

**Interfaces:**

- Produces (internal): `useRulerChunkTicks(widthX: number, labelCharWidth: number): { mode: 'beats' | 'temporal'; chunkTicks: (chunkIndex: number) => ReadonlyArray<LabelledTick> }` — exactly the body of `SmartScale`'s `chunkTicks` memo (reads `WaveformViewInfoContext`, `useBeatsAndBars()`); also `useBeatStripes(widthX: number): (chunkIndex: number) => ReadonlyArray<BeatStripeRange>` in the same file, calling core's `beatStripeRanges` with the same `meterEntries`, `ticksPerPixel`, `PPQN` and `pixelOf` as the beats ticks, and returning `[]` in time mode or without a tempo.
- Produces (public): `SmartGrid: FunctionComponent<SmartGridProps>`, `interface SmartGridProps { readonly durationMs: number; readonly height: number }`. Width as `SmartScale` computes it from `durationMs`. `aria-hidden`, `pointer-events: none`, absolutely positioned at top 0, left 0. Colours from the theme keys with fallback to `defaultTheme`'s values (Review Focus 4); forced colours per Global Constraints. Chunked canvases, `useVisibleChunkIndices`, `useChunkedCanvasRefs`, `canvasPixels` / `scaleToCanvas`, draw-version stamp over: `useIdentityVersion(chunkTicks)`, `useIdentityVersion(stripes)`, `height`, `widthX`, the three colours, `forcedColors`, dpr. Label width passed to the hook: the `SmartScale` default (`0.625 × 0.75rem × root font size`), since it only spaces labels.
- Produces: `ScrollViewport.containerHeight?: number`, set by the provider's ResizeObserver alongside `containerWidth` (`update(scrollLeft, containerWidth, containerHeight)`, the threshold check also compares the height).

- [ ] **Step 1: Write the failing tests** (`smartGrid.test.tsx`, mocking the canvas context as `canvasDrawVersionStamping.test.tsx` does):
  - `'draws a line at each SmartScale tick pixel in time mode, no stripes'`: render `SmartGrid` (no `SmartScale` on the page, Review Focus 5) and compare the `moveTo` x positions of chunk 0 with `computeTimeTicks` at the same zoom, rate and width, each `+ 0.5`.
  - `'draws the beats ticks and every-other-beat stripes in beats mode'`: under `BeatsAndBarsProvider bpm={120} timeSignature={[4, 4]} scaleMode="beats"`; lines at `computeMusicalTicks` pixels with SmartScale's `pixelOf`; `fillRect` calls equal `beatStripeRanges` with that `pixelOf`.
  - `'draws nothing without a tempo'` (`bpm={0}`, the provider warns): no strokes, no fills.
  - `'draws nothing and throws nothing when no tick step exists'` (Review Focus 1): zoom `samplesPerPixel = 1e9`.
  - `'falls back to the default theme for missing keys'` (Review Focus 4): a `ThemeProvider` theme with only `gridMajorLineColor: 'red'`: major strokes `red`, minor strokes `defaultTheme.gridMinorLineColor`.
  - `'forced colours: GrayText lines, minor dashed, no stripes'`, with the helper in `__tests__/helpers/forcedColors.ts`.
  - `'redraws a chunk only when an input changes'`: re-render with the same props → no second `clearRect` for chunk 0; change `height` → one.
  - `'is hidden from assistive technology'`: the wrapper has `aria-hidden="true"`.

- [ ] **Step 2: Run** `(cd packages/ui-components && npx vitest run src/__tests__/smartGrid.test.tsx)` — FAIL.

- [ ] **Step 3: Implement** the hook (move the memo out of `SmartScale` unchanged), `SmartGrid`, the export, the viewport height. Then run the existing scale tests: `(cd packages/ui-components && npx vitest run src/__tests__/smartScaleNoTempo.test.tsx src/__tests__/smartScaleTemporalTickPixels.test.tsx src/__tests__/canvasDrawVersionStamping.test.tsx)`, expect PASS (proves the move changed nothing).

- [ ] **Step 4: Run `smartGrid.test.tsx`, expect PASS**; then the whole suite; then typecheck the story with a temporary `tsconfig.storycheck.json` (root `CLAUDE.md`), delete it.

- [ ] **Step 5: Build** `pnpm --filter @waveform-playlist/ui-components build`; `grep -c 'SmartGrid' packages/ui-components/dist/index.d.ts` > 0; `grep -c 'useRulerChunkTicks' packages/ui-components/dist/index.d.ts` = 0.

- [ ] **Step 6: Commit** — `feat(ui-components): SmartGrid, sharing SmartScale's ticks`.

---

### Task 6: `<WaveformGrid />` in the tracks part

**Files:**

- Modify: `packages/browser/src/components/TrackRows.tsx` (marker, `TracksMarkers.showGrid`, `scanTracksParts`, `WaveformTracks` draws the grid, `TrackRow` gets `gridDrawn`)
- Modify: `packages/browser/src/components/waveformParts.tsx` (re-export `WaveformGrid` beside the other markers)
- Modify: `packages/browser/src/components/index.tsx` / `packages/browser/src/index.tsx` (export `WaveformGrid`, as `WaveformClipHeaders` is)
- Test: `packages/browser/src/__tests__/waveformGrid.test.tsx` (new, with `renderWithArrangement` from `__tests__/helpers/arrangementProvider.tsx`)

**Interfaces:**

- Consumes: `SmartGrid` (Task 5), `isGridDrawn` (Task 1), `TrackProps.selectedBackgroundColor` and the theme keys (Task 4).
- Produces: `WaveformGrid: React.FC` marker (renders `null`, warns `MARKER_OUTSIDE_TRACKS('WaveformGrid')` when rendered). `TracksMarkers.showGrid: boolean`. In `WaveformTracks`: `gridDrawn = scanned.showGrid && !underMediaElement && isGridDrawn({ scaleMode: beats?.scaleMode ?? 'temporal', hasTempo: beats?.hasTempo ?? false })` where `beats = useBeatsAndBars()` (time mode when there is no provider) and `underMediaElement = use(MediaElementTrackContext) != null`. When `scanned.showGrid && underMediaElement`, warn once (guarded): `<WaveformGrid> draws nothing under MediaElementProvider: its one clip fills the row.` When drawn, `<SmartGrid durationMs={displayDuration * 1000} height={rows.length ? trackLayout.totalHeight : emptyHeight} />` is the first child of `TracksLayout`, where `emptyHeight` is the viewport's `containerHeight` (0 when unknown). `TrackRow` with `gridDrawn` passes `backgroundColor="transparent"` for every kind and `selectedBackgroundColor={theme.gridSelectedTrackBackground ?? defaultTheme.gridSelectedTrackBackground}`.

- [ ] **Step 1: Write the failing tests** (`waveformGrid.test.tsx`; mock the canvas context):
  - `'draws no grid without the marker'`: no `[data-waveform-grid]` (give `SmartGrid`'s wrapper this data attribute in Task 5, or query its `aria-hidden` canvas wrapper).
  - `'draws the grid with <WaveformGrid /> in time mode, without a BeatsAndBarsProvider'`.
  - `'draws no grid in beats mode without a tempo, and rows keep their background'`.
  - `'rows are transparent only while the grid is drawn'`: a track row's channel container background is `transparent` with the marker, `waveOutlineColor` without it; a MIDI row likewise (`pianoRollBackgroundColor` without).
  - `'a selected row takes gridSelectedTrackBackground while the grid is drawn'`, and after re-rendering with another selected track only the new one has it (Review Focus 3).
  - `'switching scaleMode redraws the grid and keeps the rows transparent'` (Review Focus 2).
  - `'warns and draws nothing under MediaElementProvider'`.
  - `'warns when <WaveformGrid /> is rendered outside <WaveformTracks>'` (as the existing marker tests do).
  - `'no ready-made composition draws a grid'`: `<Waveform />`, `<WaveformEditor />` render no grid.

- [ ] **Step 2: Run** `(cd packages/browser && npx vitest run src/__tests__/waveformGrid.test.tsx)` — FAIL.

- [ ] **Step 3: Implement** as in Interfaces. Update `scanTracksParts`' "ignores a child that is not …" warning text and `WaveformTracksProps.children`'s doc to name `WaveformGrid`.

- [ ] **Step 4: Run, expect PASS**; then the whole browser suite (it includes `oneOwnerPerExport.test.ts` and `productionBundleDropsWarnings.test.ts`: add the new warning's text to the latter's list).

- [ ] **Step 5: Commit** — `feat(browser): <WaveformGrid /> marker draws the grid under the rows`.

---

### Task 7: Example, screenshots for the maintainer

**Files:**

- Modify: `website/src/components/examples/BeatsAndBarsExample.tsx` (hand composition: the `<WaveformEditor />` parts with `<WaveformGrid />` inside `<WaveformTracks>`, and a "Grid" checkbox, on by default; match the file's existing style by hand, no prettier `--write` on it)
- Create: `e2e/waveform-grid.spec.ts` (tags: the areas `e2e/areas.ts` gives `/examples/beats-and-bars` and the dawcore page; `pnpm test:areas` must pass)

- [ ] **Step 1: Write the e2e spec** — React page: grid canvas present with the checkbox on, absent off; in both scale modes. dawcore `beats-grid.html`: `daw-grid` present with the checkbox on, absent off; `.timeline.grid-drawn` follows.
- [ ] **Step 2: Run it against the current branch** (port rules of root `CLAUDE.md`; `E2E_AREA=<area> pnpm test e2e/waveform-grid.spec.ts`), expect PASS.
- [ ] **Step 3: Screenshots** — on the React Beats & Bars example, light and dark site theme, beats and time mode: a track with clips and gaps, a selected EMPTY track (add one with the example's controls or a temporary local edit not committed), a MIDI track if the page has one (otherwise the MIDI example with a temporary local composition, not committed). Save into `.playwright-mcp/`. Tune the Task 4 colour values if lines are invisible or harsh, rerun Task 4's test.
- [ ] **Step 4: STOP and send the screenshots to the maintainer** (spec: "before the first review"). Continue only after they answer.
- [ ] **Step 5: Commit** — `feat(website): grid toggle on the Beats & Bars example; e2e for the grid`.

---

### Task 8: Docs, changesets, upgrade notes

**Files** (all from the spec's "Docs" and "Versions and changesets"):

- React: `website/docs/react/guides/composing-the-view.md`, `theming.md`, `beats-and-bars.md`, `website/docs/llm-reference.md`, `website/static/llms.txt`, the API page that lists the parts (`grep -rln WaveformClipHeaders website/docs/react/api`), `packages/browser/src/components/Waveform.tsx` JSDoc, `packages/browser/notes/view-parts.md`, `packages/ui-components/CLAUDE.md` (Timescale section), `packages/ui-components/README.md`.
- dawcore: `packages/dawcore/COMPONENTS.md`, `packages/dawcore/README.md` (attribute table, theming list, standalone `<daw-grid>` section, "Upgrading" entry counted from `main`: beats grid now needs `grid`; stripes per beat; `--daw-grid-bar-highlight` → `--daw-grid-highlight`; standalone `<daw-grid>` defaults to time mode), `packages/dawcore/CLAUDE.md` (CSS theming list), `packages/dawcore/notes/tempo-and-midi.md`, `docs/specs/web-components-migration.md` attribute tables.
- Core: `packages/core/README.md` export table, `packages/core/CLAUDE.md`.
- `PROJECT_STRUCTURE.md`.
- Changesets (new): `timeline-grid-core.md` (minor), `timeline-grid-ui-components.md` (minor), `timeline-grid-browser.md` (minor), `timeline-grid-dawcore.md` (patch, says the behaviour change). Correct the pending ones that describe an always-on beats grid: `grep -rln 'daw-grid\|beats grid\|grid' .changeset/*.md`, at least `viewport-bounded-rulers-dawcore.md`, `forced-colors-dawcore.md`, `forced-colors-core.md`; those listed in `.changeset/pre.json` also get a line in the new dawcore/core changeset.

- [ ] **Step 1: Write the docs.** Every name and default checked against the source line (root `CLAUDE.md`, "Common Doc Drift").
- [ ] **Step 2: Check the CSS / markup examples render** (inject a theme snippet on the example page and screenshot, root `CLAUDE.md`).
- [ ] **Step 3: `npx prettier --write` the changed `.md` files** (not `website/src`).
- [ ] **Step 4: `pnpm --filter website build`** — passes (CSS calc warnings are pre-existing); broken links none.
- [ ] **Step 5: Commit** — `docs: the timeline grid in both editors`.

---

### Task 9: Final checks

- [ ] `pnpm build` — passes.
- [ ] `pnpm typecheck` — passes (re-run fully after any fix: it is first-fail).
- [ ] `pnpm -w lint` — `0 errors`; none of the changed files among the warning paths.
- [ ] `npx vitest run` in core, ui-components, browser, dawcore — all pass (one Bash call each).
- [ ] `pnpm test:areas` — passes.
- [ ] Mutation check of the new regression tests (skill `mutation-testing`): break `isGridDrawn`'s beats branch, `SmartGrid`'s stripe condition, the dawcore `grid-drawn` class condition, the `selectedBackgroundColor` branch; each must turn a test red.
- [ ] `git rm docs/specs/2026-12-08-timeline-grid-design.md docs/plans/2026-12-08-timeline-grid.md` before the PR merges (root `CLAUDE.md`).
