# Viewport-bounded rulers and grid: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Both editors' rulers and dawcore's grid compute and draw only the visible range, from one implementation in `@waveform-playlist/core`, with the time and beats tick models the design decided.

**Architecture:** Core gets three framework-free modules: viewport arithmetic (moved from engine and dawcore), the time ruler (rational steps, exact pixels, labels), and the beats ruler (a rewrite of `computeMusicalTicks` on new tiers, with a `pixelOf` rule per editor). React's `SmartScale` hands `TimeScale` a function of the chunk index; dawcore's `<daw-ruler>` renders only the visible chunks (#490) and `<daw-grid>` computes ticks only for them.

**Tech Stack:** TypeScript, vitest (happy-dom in dawcore, jsdom in ui-components), Lit 3, React 19 with styled-components 6, Playwright for the accessibility checks.

**Spec:** `docs/specs/2026-12-05-viewport-bounded-rulers-design.md` (commit `c48f102c`). Every "decided" in it is a maintainer ruling: do not change it. Read it before any task. This plan names files, signatures and tests; the spec says why.

## Global Constraints

- Worktree `/Users/naomiaro/Code/waveform-playlist-rulers`, branch `fix/viewport-bounded-rulers`. Run package commands in a subshell: `(cd packages/<pkg> && npx vitest run <file>)`.
- After changing `packages/core/src`, run `pnpm --filter @waveform-playlist/core build` before running dawcore, ui-components, browser or spectrogram tests or typecheck (they resolve core through `dist`).
- Before `pnpm build`, `pnpm test` or a checkout, check port 3000 as a command of its own: `lsof -nP -iTCP:3000 -sTCP:LISTEN`. If something you did not start is there, run e2e against your own server on 3077 (`PORT=3077`).
- One owner per exported name. The new core names must not exist in any other package after the PR: `timeRulerSteps`, `computeTimeTicks`, `formatRulerTime`, `beatRulerSteps`, `visibleChunkRange`, `getVisibleChunkIndices`, `initialVisibleRange`, `calculateViewportBounds`, `shouldUpdateViewport`, `VIEWPORT_OVERSCAN`, `VIEWPORT_SCROLL_THRESHOLD`, `RulerStep`, `TimeRulerSteps`, `TimeTick`, `TimeTickParams`, `BeatRulerSteps`. `packages/browser/src/__tests__/oneOwnerPerExport.test.ts` checks it. No re-exports across packages.
- Work per call is bounded by the visible range: every loop counts integer indices whose first and last are computed up front; no loop advances a floating value until it passes a bound.
- Values that are not a finite number above 0 (width, zoom, sample rate, ticks per pixel, ppqn, pixels per beat) give an empty result, never a throw or a hang.
- Label width estimate: `labelCharWidth * text.length + 8` px, `labelCharWidth` default 7 (decided, maintainer, 2026-12-05: each editor passes `0.625 ×` its label font size in px, read once per render, so enlarged text thins labels instead of colliding). Bar labels: at least 48 px apart. Time minorMinor gaps: at least 22 px (24 px on the day row). Beats ticks: at least 12 px apart inside a meter segment.
- Default visible range before one is measured: `[0, 2.5 * windowWidth)`, `windowWidth` = `window.innerWidth`, or 1024 where there is no `window`.
- Colours: `--daw-ruler-minor-tick-color` / `timeMinorTickColor` default to the major colour at 60 % opacity; `--daw-ruler-minor-label-color` / `timeMinorLabelColor` at 75 %. `--daw-grid-bar-highlight` is renamed `--daw-grid-highlight`.
- Public text (code comments, changesets, docs, PR text) describes other DAWs' behaviour without naming them or their source files. The spec may name them; nothing that ships may.
- Every `packages/*/src` change gets a changeset line: `@waveform-playlist/core` major, `@waveform-playlist/engine` major, `@waveform-playlist/ui-components` major, `@waveform-playlist/browser` major, `@waveform-playlist/spectrogram` patch, `@dawcore/components` patch.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Use `git commit -F - <<'EOF'` for messages with backticks.
- Lint before each commit: `pnpm lint` from the worktree root, 0 errors, and no new warning in a changed file.

## Review Focus

1. **A per-chunk call must give what one whole-range call gives.** React asks once per 1000 px chunk, dawcore once per visible range. A tick on a chunk boundary must not show up twice (duplicate React keys) or be lost. This includes labels and the meter-change drop. Tests in Tasks 2 and 3 compare chunked calls with one call, for both `pixelOf` rules.
2. **`visibleStart` / `visibleEnd` that are not finite (decided, maintainer, 2026-12-05: an empty range).** A page can set `Infinity` on `<daw-waveform>` or `<daw-ruler>`, and `getVisibleChunkIndices(1e300, 1000, -Infinity, Infinity)` would build 1e297 entries. Core returns an empty range for a bound that is not a finite number (Task 1 test). The elements' defaults are the initial range.
3. **A meter map with an entry that is not on a bar line** (hand-built). The partial bar is a bar, its label can fall under 48 px before the next segment's first bar, and that label is dropped. Task 3 test.
4. **An inline `renderTick` in React.** It must re-render labels without redrawing tick canvases. The ticks function's identity must not depend on `renderTick`. Task 7 test, extending `canvasDrawVersionStamping.test.tsx`.
5. **Zoom change while scrolled far right in dawcore.** The ruler's and grid's ticks must follow the new zoom: the single-entry tick cache is keyed on every input, the visible range included. Task 6 test.

---

### Task 1: Viewport arithmetic in core

**Files:**

- Create: `packages/core/src/viewport.ts`
- Modify: `packages/core/src/index.ts` (export it)
- Delete: `packages/engine/src/operations/viewportOperations.ts` and its export line in `packages/engine/src/operations/index.ts` (or wherever engine's barrel exports it)
- Move: `packages/engine/src/__tests__/viewportOperations.test.ts` → `packages/core/src/__tests__/viewport.test.ts` (keep its cases, update imports)
- Delete: `packages/dawcore/src/__tests__/viewport.test.ts` after moving its cases with `originX` into the core test (the `-Infinity, Infinity` cases change: see the tests below)

**Interfaces:**

- Produces:
  - `VIEWPORT_OVERSCAN = 1.5`
  - `VIEWPORT_SCROLL_THRESHOLD = 100`
  - `calculateViewportBounds(scrollLeft: number, containerWidth: number, bufferRatio = VIEWPORT_OVERSCAN): { visibleStart: number; visibleEnd: number }`, as in engine today, with `visibleStart` clamped at 0
  - `shouldUpdateViewport(oldScrollLeft: number, newScrollLeft: number, threshold = VIEWPORT_SCROLL_THRESHOLD): boolean`
  - `initialVisibleRange(windowWidth?: number): { visibleStart: number; visibleEnd: number }`: `[0, windowWidth * (1 + VIEWPORT_OVERSCAN))`. With no argument it uses `window.innerWidth`, or 1024 when there is no `window`.
  - `visibleChunkRange(totalWidth: number, chunkWidth: number, visibleStart: number, visibleEnd: number, originX = 0): { first: number; last: number } | null`: inclusive chunk indices, computed with `floor` and `ceil` and no loop. The last chunk ends at `totalWidth` (engine's rule, not dawcore's full-width rule). `null` when nothing is visible, or when any argument is not a finite number (also `±Infinity`), or when `totalWidth`/`chunkWidth` is not above 0.
  - `getVisibleChunkIndices(totalWidth, chunkWidth, visibleStart, visibleEnd, originX = 0): number[]`: the indices `first..last`

- [ ] **Step 1: Write the failing tests** in `packages/core/src/__tests__/viewport.test.ts`:
  - engine's existing `calculateViewportBounds`, `getVisibleChunkIndices` and `shouldUpdateViewport` cases, unchanged;
  - dawcore's `originX` cases;
  - `getVisibleChunkIndices(2500, 1000, 2400, 2900)` → `[2]` and `getVisibleChunkIndices(2500, 1000, 2500, 3000)` → `[]` (the last chunk ends at the width);
  - `visibleChunkRange(1e300, 1000, 5e299, 5e299 + 3000)` returns in under 50 ms with `last - first === 3`, or 4 (doubles near 5e299 are 2^940 apart, so assert `last - first <= 4`);
  - `getVisibleChunkIndices(3000, 1000, -Infinity, Infinity)` → `[]`, and the same for `NaN` bounds;
  - `initialVisibleRange(1000)` → `{ visibleStart: 0, visibleEnd: 2500 }`.
- [ ] **Step 2: Run it and see it fail:** `(cd packages/core && npx vitest run src/__tests__/viewport.test.ts)`. Expected: FAIL, module `../viewport` not found.
- [ ] **Step 3: Implement `packages/core/src/viewport.ts`** with the signatures above. Export it from core's `index.ts`. Delete engine's file and its export. Engine's own source has no other reader: `git grep -n -w -e calculateViewportBounds -e shouldUpdateViewport -e getVisibleChunkIndices -- packages/engine/src` must return nothing.
- [ ] **Step 4: Run the core test, the engine suite and engine's typecheck:** `(cd packages/core && npx vitest run src/__tests__/viewport.test.ts)`, then `pnpm --filter @waveform-playlist/core build`, then `(cd packages/engine && npx vitest run)` and `pnpm --filter @waveform-playlist/engine typecheck`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(core): viewport arithmetic in core, bounded by the visible range`.

### Task 2: The time ruler in core

**Files:**

- Create: `packages/core/src/utils/timeRuler.ts`, plus `packages/core/src/utils/rulerLabels.ts` (internal: NOT exported from `utils/index.ts`)
- Modify: `packages/core/src/utils/index.ts` (`export * from './timeRuler'`)
- Test: `packages/core/src/__tests__/timeRuler.test.ts`

**Interfaces:**

- Consumes: `TickType` from `./musicalTicks` (`'major' | 'minor' | 'minorMinor'`).
- Produces:
  - `interface RulerStep { num: number; den: number }`: seconds = `num / den`, reduced, both positive integers.
  - `interface TimeRulerSteps { major: RulerStep; minor: RulerStep; minorMinor: RulerStep; digits: number }`
  - `timeRulerSteps(pixelsPerSecond: number): TimeRulerSteps | null`: `null` unless `pixelsPerSecond` is a finite number above 0.
  - `formatRulerTime(seconds: number, digits: number): string`
  - `interface TimeTick { pixel: number; seconds: number; type: TickType; label?: string }`. Named `type` as in `MusicalTick`; the spec's sketch says `tier`.
  - `interface TimeTickParams { samplesPerPixel: number; sampleRate: number; width: number; startPixel: number; endPixel: number; labelCharWidth?: number }` (`labelCharWidth` default 7; a value that is not a finite number above 0 means 7)
  - `computeTimeTicks(params: TimeTickParams): TimeTick[]`, sorted by pixel, every pixel in `[max(0, startPixel), min(width, endPixel))`.
  - In `rulerLabels.ts`: `estimateLabelWidth(text: string, charWidth = 7): number` (`charWidth * text.length + 8`) and `labelStride(gapPx: number, minPx: number): number`. The latter is the smallest power of two `k` from 1 with `k * gapPx >= minPx`, found by doubling at most 1024 times, and 0 when none.

**The time table** (pick the first row whose threshold, in pixels per second, is at most `pixelsPerSecond`). The steps are in seconds; `digits` is the number of decimals of the minor step:

| threshold ≥ | major     | minor     | minorMinor | digits |
| ----------- | --------- | --------- | ---------- | ------ |
| 6,400,000   | 0.0001    | 0.00002   | 0.000005   | 5      |
| 2,800,000   | 0.0005    | 0.00005   | 0.00001    | 5      |
| 640,000     | 0.001     | 0.0002    | 0.00005    | 4      |
| 280,000     | 0.005     | 0.0005    | 0.0001     | 4      |
| 56,000      | 0.005     | 0.0025    | 0.0005     | 4      |
| 32,000      | 0.05      | 0.005     | 0.001      | 3      |
| 7,600       | 0.05      | 0.01      | 0.005      | 2      |
| 5,600       | 0.05      | 0.025     | 0.005      | 3      |
| 2,800       | 0.1       | 0.05      | 0.01       | 2      |
| 720         | 0.5       | 0.1       | 0.05       | 1      |
| 560         | 0.5       | 0.25      | 0.05       | 2      |
| 240         | 1         | 0.5       | 0.1        | 1      |
| 64          | 5         | 1         | 0.5        | 0      |
| 56          | 5         | 2.5       | 0.5        | 1      |
| 24          | 30        | 5         | 1          | 0      |
| 4.8         | 60        | 15        | 5          | 0      |
| 2.4         | 60        | 30        | 10         | 0      |
| 1.6         | 300       | 60        | 15         | 0      |
| 32/30       | 300       | 60        | 30         | 0      |
| 28/30       | 300       | 150       | 30         | 0      |
| 22/60       | 900       | 300       | 60         | 0      |
| 24/300      | 3600      | 900       | 300        | 0      |
| 24/600      | 3600      | 1800      | 600        | 0      |
| 24/900      | 18000     | 3600      | 900        | 0      |
| 32/1800     | 18000     | 3600      | 1800       | 0      |
| 24/1800     | 18000     | 9000      | 1800       | 0      |
| 24/3600     | 86400     | 21600     | 3600       | 0      |
| 24/21600    | 604800    | 86400     | 21600      | 0      |
| below       | `4f` days | `2f` days | `f` days   | 0      |

In the last row, `f` is the smallest power of two from 1 with `f * 86400 * pixelsPerSecond >= 24`. When `f` would pass `2^1023`, return `null`. Store each step as a reduced `RulerStep` (for example 0.0025 is `{ num: 1, den: 400 }` and 2.5 is `{ num: 5, den: 2 }`). Major and minor are whole multiples of minorMinor in every row.

**`computeTimeTicks`:** let `mm` be minorMinor. Tick `k` is at `Math.floor((k * mm.num * sampleRate) / (mm.den * samplesPerPixel))`. Compute `kFirst` and `kLast` from the pixel range with one tick of slack on each side, and keep a tick when `start <= pixel < end`. Its type is major when `k` is a multiple of `major / minorMinor`, otherwise minor when a multiple of `minor / minorMinor`, otherwise minorMinor. Its `seconds` is `k * mm.num / mm.den`.

Labels go on major and minor ticks only:

- **Major:** with `i` the major's index from time 0 and `k = labelStride(majorGapPx, estimateLabelWidth(text))`, the label is drawn when `k > 0 && i % k === 0`.
- **Minor:** drawn when its own text and the text of the major or minor tick before it each fit `estimateLabelWidth(text) <= minorGapPx`. Gaps are `step seconds * sampleRate / samplesPerPixel`.
- Label text is computed from the integer `k`, never from an accumulated float.

**`formatRulerTime(seconds, digits)`:**

- Round to `digits` decimals first: `units = Math.round(seconds * 10 ** digits)`.
- Below one hour the format is `m:ss`; from one hour, `h:mm:ss`. Seconds are always two digits, followed by `.` and `digits` digits when `digits > 0`.
- Hours keep counting past a day.
- Past `Number.MAX_SAFE_INTEGER` units, print hours as `BigInt(Math.floor(seconds / 3600)).toString()`: never exponent notation. Minutes and seconds there are unspecified.

- [ ] **Step 1: Write the failing tests** in `timeRuler.test.ts`:
  - `formatRulerTime`:
    - `(0, 0)` → `'0:00'`; `(2.5, 1)` → `'0:02.5'`; `(75.5, 1)` → `'1:15.5'`; `(3725.5, 1)` → `'1:02:05.5'`;
    - `(150, 0)` → `'2:30'`; `(604800, 0)` → `'168:00:00'`;
    - `(1e300, 0)` matches `/^\d+:\d\d:\d\d$/` and contains no `e`.
  - `timeRulerSteps`:
    - `(48000 / 1024)` gives minorMinor `{ num: 1, den: 1 }`, minor 5 s, major 30 s;
    - `(48000 / 256)` gives minorMinor `{ num: 1, den: 2 }`;
    - `(48000 / 2048)` gives minorMinor `{ num: 5, den: 1 }`;
    - `(0)`, `(NaN)` and `(Infinity)` give `null`;
    - `(24 / 86400 / 3)` (the day row) gives minorMinor 4 days, minor 8, major 16;
    - `(1e-320)` gives `null`.
  - `computeTimeTicks`:
    - **28 h file:** `{ samplesPerPixel: 600, sampleRate: 48000, width: 8_064_000, startPixel: 8_063_000, endPixel: 8_064_000 }` contains `{ pixel: 8_063_600, type: 'major', label: '27:59:55' }`. Every pixel is in range and `length` is between 24 and 26.
    - **1e300 s:** width `Math.ceil(1e300 * 48000 / 1024)`, range `[0, 1000)`, returns in under 50 ms with first tick `{ pixel: 0, type: 'major', label: '0:00' }`.
    - **One pixel wide:** `samplesPerPixel: 1e305`, 1e300 s, returns in under 50 ms.
    - **Corrected labels:** at `samplesPerPixel` 48000/60 (`{5, 2.5, 0.5}` row) a minor label `'0:02.5'` exists. At `samplesPerPixel` 48000 (1 px a second, the `{300, 150, 30}` row), `'2:30'` exists.
    - **Exact pixels:** for 2000 random `k`, step and whole-number `samplesPerPixel`, the pixel equals the BigInt floor `(k * num * rate) / (den * spp)`.
    - **Chunked:** for `samplesPerPixel` 1024, 600 and 128 over `[0, 20000)`, the concatenated results of calls per 1000 px chunk deep-equal one call.
    - **Major labels never collide:** over rows × start times `0`, `3599`, `359_999`, `3.6e8` s, consecutive drawn major labels are at least `estimateLabelWidth(left label)` apart.
    - **Enlarged text:** at `samplesPerPixel` 1024, `labelCharWidth: 14` draws no more labels than `labelCharWidth: 7`, never a minor label that `estimateLabelWidth(text, 14)` does not fit, and still collides nothing.
    - **The ported #1132 case:** a 10 hour timeline at 128 samples per pixel draws the tick at 35,998 s at `Math.floor(35998 * 48000 / 128)`.
    - Width, zoom or rate of `0`, `NaN`, `Infinity` → `[]`.
- [ ] **Step 2: Run them and see them fail:** `(cd packages/core && npx vitest run src/__tests__/timeRuler.test.ts)`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `rulerLabels.ts` and `timeRuler.ts` as specified above.
- [ ] **Step 4: Run them and see them pass,** then run core's whole suite: `(cd packages/core && npx vitest run)`.
- [ ] **Step 5: Mutation-check** (skill `mutation-testing`):
  - the slack on `kFirst`/`kLast`;
  - `<` against `<=` on the range end;
  - the minor fit test on the previous tick;
  - the `f` cap.

  Each mutant must fail a test.

- [ ] **Step 6: Commit** `feat(core): time ruler steps, exact tick pixels and labels for the visible range`.

### Task 3: The beats ruler in core

**Files:**

- Create: `packages/core/src/utils/beatRuler.ts` (`beatRulerSteps`, the per-segment tick and label code)
- Modify: `packages/core/src/utils/musicalTicks.ts`:
  - `computeMusicalTicks` delegates to `beatRuler.ts`;
  - remove `ZoomLevel`, `MIN_PIXELS_PER_UNIT` and `MIN_PIXELS_PER_LABEL`;
  - remove `MusicalTickData.zoomLevel` and `coarseQuarterNoteStep`;
  - keep the snap functions and `ticksToBarBeat` unchanged.
- Modify: `packages/core/src/utils/index.ts` (`export * from './beatRuler'`)
- Test: `packages/core/src/__tests__/beatRuler.test.ts`. Rewrite the `computeMusicalTicks` cases in `musicalTicks.test.ts` that assert zoom levels against the new tiers. Keep the snap parity tests: they test `snapTickToGrid`.

**Interfaces:**

- Consumes: `estimateLabelWidth`, `labelStride` from `./rulerLabels`; `ticksPerBeat`, `ticksPerBar` from `./beatsAndBars`.
- Produces:
  - `interface BeatRulerSteps { stepBeats: number; minorEvery: number; majorEvery: number; labelBeats: boolean }`.
    - `stepBeats` is the spacing of consecutive ticks in beats: `1/32` … `1`, `2`, `f / 2`, or `f' * numerator` in the bar-line-only case.
    - `minorEvery` and `majorEvery` are whole numbers of steps; `minorEvery` is 0 when there is no minor tier.
    - `labelBeats` means beat ticks carry `bar.beat` labels (pixels per beat ≥ 48).
  - `beatRulerSteps(pixelsPerBeat: number, numerator: number): BeatRulerSteps | null`.
    - The spec's tier table with its below-12-px rules: the minorMinor group is kept when it divides the bar or is a whole number of bars. Otherwise ticks fall on every `f'`-th bar line, `f'` the smallest power of two with `f' * numerator * pixelsPerBeat >= 12`, with major every 4 such ticks and no minor.
    - A minor step that is neither a divisor nor a multiple of the bar is drawn as minorMinor (`minorEvery: 0`).
    - `null` when an input is not a finite number above 0, or a power of two would pass `2^1023`.
  - `MusicalTick` gains `beat?: number`: the 0-based beat index within its meter segment, present when the tick is on a beat. `type`, `pixel`, `barIndex` and `label` stay.
  - `MusicalTickData` becomes `{ ticks: MusicalTick[]; pixelsPerQuarterNote: number }`.
  - `MusicalTickParams` gains `pixelOf?: (tick: number) => number`, default `(tick) => Math.round(tick / ticksPerPixel)`: dawcore's clip rule, so dawcore passes none. It also gains `labelCharWidth?: number` (default 7, as in `TimeTickParams`), passed to every `estimateLabelWidth` call.

**`computeMusicalTicks` algorithm:**

- **Segments:** find the first segment overlapping the tick range by binary search over `meterEntries`, which must not be walked from the start. The tick range is the pixel range times `ticksPerPixel`, padded by one pixel's worth of ticks (`ticksPerPixel`) on each side.
- **Bar offsets:** the cumulative bars before each segment come from a `WeakMap` cache keyed by the `meterEntries` array. A partial bar at a segment's end counts as a bar, as today.
- **Ticks:** in each segment, tick `n` is at `segStart + n * stepBeats * ticksPerBeat`. Compute `nFirst` and `nLast` from the padded range and the segment's end (exclusive). Keep a tick when `startPixel <= pixelOf(tick) < endPixel`.
- **Tiers:** major when `n % majorEvery === 0`; else minor when `minorEvery > 0 && n % minorEvery === 0`; else minorMinor. `beat` is `n * stepBeats` when that is a whole number.
- **Bar labels:** `${barIndex + 1}` on majors whose major index in the segment `m = n / majorEvery` satisfies `m % k === 0`. Here `k = labelStride(majorEvery * stepBeats * pixelsPerBeat, Math.max(48, estimateLabelWidth(text)))`.
- **Beat labels:** `${bar}.${beatInBar + 1}` on beat ticks that are not bar lines, when `labelBeats` holds and its text and the previous beat's (or bar's) text each fit one beat gap.
- **Meter change:** for every segment that is not the last, find its last drawn label: the later of its last drawn bar label and its last drawn beat label.
  - For the bar label, search per band of equal digit count, at most 16 bands: `k` is constant inside a band, so the last drawn one in a band is the largest multiple of `k` in it. No loop over bars.
  - Drop that label when `pixelOf(nextSegmentStart) - itsPixel < Math.max(48, estimateLabelWidth(itsText))`.
  - The next segment's first bar always keeps its label.

**Tests** for **Step 1** (`beatRuler.test.ts`), at ppqn 960 with `meterEntries` given per case:

- **`beatRulerSteps`:** one case per tier row in 4/4, and in 3/4, 5/4, 6/8 and 7/8 for the rows under 12 px:
  - `(100, 4)` → `{ stepBeats: 0.25, minorEvery: 4, majorEvery: 16, labelBeats: true }`;
  - `(8, 4)` → `{ stepBeats: 2, minorEvery: 2, majorEvery: 8, labelBeats: false }`;
  - `(8, 3)` → `{ stepBeats: 3, minorEvery: 0, majorEvery: 4, labelBeats: false }`;
  - `(8, 6)` → `{ stepBeats: 2, minorEvery: 0, majorEvery: 12, labelBeats: false }`;
  - `(2, 4)` → `stepBeats` 8 (two bars, kept);
  - `(0, 4)`, `(NaN, 4)`, `(Infinity, 4)` and `(1e-320, 1)` → `null`.
- **4/4 at 100 px a beat** (`ticksPerPixel: 9.6`), range `[0, 400)`:
  - 16 ticks at pixels 0, 25, …, 375;
  - labels exactly `{0: '1', 100: '1.2', 200: '1.3', 300: '1.4'}`.
- **3/4 at 8 px a beat** (`ticksPerPixel: 120`), range `[0, 300)`:
  - ticks every 24 px;
  - majors at 0, 96, 192, 288, labelled `'1'`, `'5'`, `'9'`, `'13'`.
- **Meter change, hand-built:** entries `[{ tick: 0, numerator: 4, denominator: 4 }, { tick: 17280, numerator: 3, denominator: 4 }]` at `ticksPerPixel: 76.8`, range `[0, 400)`:
  - no label at pixel 200;
  - a label at pixel 225.
- **Bars restart per segment:** a `4/4 → 7/8` map at 100 px a beat. Every major's tick is a bar line of its own segment (check with `ticksToBarBeat(...).beat === 1`).
- **Labels never collide:** sweep `ticksPerPixel` over 200 values from 0.5 to 1e6, with numerators 1 to 7 and a three-segment map. Consecutive drawn bar labels are at least `Math.max(48, estimateLabelWidth(left))` apart, and every label fits its gap.
- **Chunked equals whole:** for the default `pixelOf` and for React's `tick => Math.floor(ticksToSamples(tick, 120, 48000) / 1024)` (with the matching `ticksPerPixel = 1024 * 120 * 192 / (60 * 48000)` and ppqn 192):
  - over `[0, 20000)`, the concatenation of per-1000-px calls deep-equals one call;
  - no pixel repeats.
- **Bounded work:** 1e300 s worth of ticks, with range `[5e8, 5e8 + 1000)`, returns in under 50 ms; `ticksPerPixel` 1e305 returns in under 50 ms.
- **Ticks at least 12 px apart** inside a segment, over numerators 1–12 and pixels per beat 0.001–12 (the review's 12.08 px minimum).

- [ ] **Step 1: Write the failing tests** above.
- [ ] **Step 2: Run them and see them fail:** `(cd packages/core && npx vitest run src/__tests__/beatRuler.test.ts)`.
- [ ] **Step 3: Implement** `beatRuler.ts` and the `musicalTicks.ts` changes.
- [ ] **Step 4: Run core's whole suite**, `pnpm --filter @waveform-playlist/core typecheck` and `pnpm --filter @waveform-playlist/core build`. Then `git grep -n -w -e ZoomLevel -e MIN_PIXELS_PER_UNIT -e zoomLevel -e coarseQuarterNoteStep -- packages` lists only `daw-grid.ts` (Task 6 removes it) and docs (Task 9).
- [ ] **Step 5: Mutation-check:**
  - the one-pixel padding;
  - the half-open filter;
  - the meter-change drop;
  - the `48` floor;
  - "divides the bar or is a whole number of bars";
  - the `2^1023` cap.
- [ ] **Step 6: Commit** `feat(core): beats ruler tiers, per-editor pixel rule, labels that never collide`.

### Task 4: dawcore viewport, defaults and imports

**Files:**

- Modify: `packages/dawcore/src/controllers/viewport-controller.ts`:
  - use core's constants and `calculateViewportBounds`;
  - defaults from `initialVisibleRange()`;
  - add `get attached(): boolean`, true between attaching a scroll container and `hostDisconnected`;
  - remove the `export { getVisibleChunkIndices }` re-export.
- Modify: `packages/dawcore/src/elements/daw-editor.ts:2494`: test `this._viewport.attached` instead of `Number.isFinite(vs) && Number.isFinite(ve)`.
- Modify: `daw-waveform.ts`, `daw-piano-roll.ts`, `daw-grid.ts`:
  - `getVisibleChunkIndices` and `MAX_CANVAS_WIDTH` from `@waveform-playlist/core`; delete the local `MAX_CANVAS_WIDTH` constants;
  - `visibleStart`/`visibleEnd` defaults from `initialVisibleRange()`.
- Delete: `packages/dawcore/src/utils/viewport.ts`
- Test: `packages/dawcore/src/__tests__/viewport-controller.test.ts` (attached flag, defaults), `daw-grid.test.ts:54` (the defaults assertion becomes the initial range)

**Interfaces:**

- Consumes: Task 1's exports.
- Produces: `ViewportController.attached: boolean`.

- [ ] **Step 1: Write the failing tests:**
  - `ViewportController` before attach: `attached === false` and `visibleEnd === window.innerWidth * 2.5`;
  - after attach: `attached === true`; after `hostDisconnected`: `false`;
  - `<daw-grid>` default `visibleEnd` is `window.innerWidth * 2.5`;
  - the editor does not call the spectrogram controller's `setViewport` before attach (extend the existing spectrogram attach test, or add one with a spy).
- [ ] **Step 2: Run them and see them fail:** `(cd packages/dawcore && npx vitest run src/__tests__/viewport-controller.test.ts src/__tests__/daw-grid.test.ts)`.
- [ ] **Step 3: Implement** as listed under Files.
- [ ] **Step 4: Run dawcore's whole suite and typecheck:** `(cd packages/dawcore && npx vitest run)`, `pnpm --filter @dawcore/components typecheck`.
- [ ] **Step 5: Commit** `refactor(dawcore): viewport arithmetic and defaults from core; an attached flag for the spectrogram`.

### Task 5: `<daw-ruler>` draws the visible chunks (#490)

**Files:**

- Modify: `packages/dawcore/src/elements/daw-ruler.ts`
- Modify: `packages/dawcore/src/elements/daw-editor.ts` (pass `.visibleStart=${this._viewport.visibleStart}` and `.visibleEnd=${this._viewport.visibleEnd}` to `<daw-ruler>`)
- Delete: `packages/dawcore/src/utils/smart-scale.ts`, `packages/dawcore/src/utils/time-format.ts`, `packages/dawcore/src/__tests__/smart-scale.test.ts` (its cases move to Task 2's core tests; keep one through the element below)
- Test: `packages/dawcore/src/__tests__/daw-ruler.test.ts`

**Interfaces:**

- Consumes: `computeTimeTicks`, `getVisibleChunkIndices`, `MAX_CANVAS_WIDTH`, `initialVisibleRange` from core; `getCachedMusicalTicks` (dawcore).
- Produces: `<daw-ruler>` properties `visibleStart`, `visibleEnd` (`attribute: false`, defaults from `initialVisibleRange()`).

**Behaviour:**

- `widthX` is as today (temporal: `Math.ceil(effectiveDuration * sampleRate / samplesPerPixel)`; beats: `totalWidth`). The chunks are `getVisibleChunkIndices(widthX, MAX_CANVAS_WIDTH, visibleStart, visibleEnd)`.
- `labelCharWidth = 0.625 * 0.7 * rootFontPx` (`rootFontPx` from `getComputedStyle(document.documentElement).fontSize`, 16 when unreadable), read in `willUpdate` and passed to both tick functions. Ticks are computed once per update for `[first * MAX_CANVAS_WIDTH, min(widthX, (last + 1) * MAX_CANVAS_WIDTH))`: temporal through `computeTimeTicks`, beats through `getCachedMusicalTicks` with the same range.
- **Ticks** are drawn from the bottom of the chunk: major full height, minor `h / 4`, minorMinor `h / 8`, plus a 1 px line across the middle of every chunk.
  - Major ticks and the middle line use `--daw-ruler-color`.
  - Minor and minorMinor ticks use `--daw-ruler-minor-tick-color`, or `--daw-ruler-color` at `globalAlpha = 0.6` when that is unset.
- **Labels** are spans for labelled ticks in the range, at `left: pixel + 2px`, in the upper half.
  - Major: class `label major`, bold.
  - Minor: class `label minor`, coloured `var(--daw-ruler-minor-label-color, color-mix(in srgb, var(--daw-ruler-color, #c49a6c) 75%, transparent))`.
  - Remove the `centered` class.

- [ ] **Step 1: Write the failing tests:**
  - With `duration: 1e300` (default zoom) and with `samplesPerPixel: 1e305`, the element renders within the test timeout with at most 3 canvases (ported from #1132).
  - Duration 36,000 s at 128 samples per pixel, `visibleStart: 13_498_000`, `visibleEnd: 13_500_000`: the canvases are exactly `data-index` 13498 and 13499, and a span `'9:59:58.0'` is at `left: 13499252px` (pixel 13,499,250 plus 2).
  - Beats mode with `visibleStart: 5000`: no canvas with `data-index` below 5.
  - Major labels have class `major`; minor ticks are drawn with alpha 0.6 when no minor colour is set (spy on the 2D context's `globalAlpha` setter, or read `strokeStyle` when the variable is set).
- [ ] **Step 2: Run them and see them fail:** `(cd packages/dawcore && npx vitest run src/__tests__/daw-ruler.test.ts)`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run dawcore's whole suite and typecheck.**
- [ ] **Step 5: Mutation-check** the chunk filter and the range passed to the tick functions.
- [ ] **Step 6: Commit** `feat(dawcore): the ruler draws only the visible chunks, with the new ticks and labels`.

### Task 6: `<daw-grid>` follows the ruler

**Files:**

- Create: `packages/dawcore/src/utils/grid-stripes.ts`
- Modify: `packages/dawcore/src/elements/daw-grid.ts`, `packages/dawcore/src/utils/musical-tick-cache.ts` (`paramsMatch` also compares `pixelOf` by identity)
- Test: `packages/dawcore/src/__tests__/daw-grid.test.ts`, `grid-stripes.test.ts`, `musical-tick-cache.test.ts`

**Interfaces:**

- Consumes: `getCachedMusicalTicks`; `ticksPerBeat` from core.
- Produces: `stripeRanges(params: { meterEntries: MeterEntry[]; ticksPerPixel: number; ppqn: number; startPixel: number; endPixel: number; pixelOf?: (tick: number) => number }): Array<{ start: number; end: number }>`, in pixels.

**Behaviour:**

- **Ticks** come from the visible chunks' range, the same range `<daw-ruler>` uses, so the single-entry cache serves both.
- **Lines** at every tick: major in `--daw-grid-major-line`, minor and minorMinor in `--daw-grid-minor-line`. The defaults stay `rgba(255,255,255,0.1)` / `rgba(255,255,255,0.06)`.
- **Stripes** are drawn in `--daw-grid-highlight` (default `rgba(255,255,255,0.02)`), only in segments whose pixels per beat are in `[12, 512)`:
  - `stripeRanges` gives one range from each even beat of a segment (counted from the segment's first beat) to the next beat, clipped at the segment end;
  - it starts from the even beat at or before `startPixel`, found by arithmetic and not by walking;
  - the work is bounded by the range.
- Drop the `MIN_PIXELS_PER_UNIT` import.

- [ ] **Step 1: Write the failing tests:**
  - **`stripeRanges`:**
    - 4/4 at 100 px a beat over `[0, 800)` → `[{0,100},{200,300},{400,500},{600,700}]`;
    - 3/4 at 100 px a beat over `[0, 600)` → starts 0, 200, 400 (the second bar starts on an unstriped beat);
    - range `[150, 450)` in 4/4 → first `{start: 0, end: 100}` is NOT included, and `{200,300}` is;
    - a 3-beat segment followed by a 4/4 one → stripes at the segment's beats 0 and 2, then at the new segment's beat 0, so two striped beats touch;
    - 4/4 at 600 px a beat or at 11 px a beat → `[]`.
  - **`<daw-grid>`:**
    - at 100 px a beat it strokes a line at the minorMinor tick pixel 25 (spy on `lineTo` or `moveTo`);
    - it reads `--daw-grid-highlight`, not `--daw-grid-bar-highlight`.
  - **Cache:** after a call with `startPixel: 0`, a call with `startPixel: 5000` recomputes; a different `pixelOf` recomputes.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run dawcore's whole suite, typecheck, and `pnpm lint`.**
- [ ] **Step 5: Commit** `feat(dawcore): the grid draws every ruler tick and per-beat stripes for the visible range`.

### Task 7: React's ruler: `SmartScale` and `TimeScale` per chunk

**Files:**

- Modify: `packages/ui-components/src/components/TimeScale.tsx`, `SmartScale.tsx`
- Modify: `packages/ui-components/src/contexts/ScrollViewport.tsx`:
  - `ViewportStore` uses `VIEWPORT_OVERSCAN`, `VIEWPORT_SCROLL_THRESHOLD`, `calculateViewportBounds` and `initialVisibleRange(width)`;
  - `useVisibleChunkIndices` uses `visibleChunkRange`, with `initialVisibleRange()` when there is no provider (viewport `null`).
- Modify: `packages/ui-components/src/wfpl-theme.ts`: optional `timeMinorTickColor?: string` and `timeMinorLabelColor?: string` on `WaveformTheme`, NOT set in the two default themes.
- Modify: `packages/ui-components/src/stories/TimeScale.stories.tsx` (new props; check it with the temporary storycheck config described in root `CLAUDE.md`)
- Test: `smartScaleTemporalTickPixels.test.tsx` (rewrite against the new table), `canvasDrawVersionStamping.test.tsx`, `ScrollViewport.test.tsx` (the "returns all chunks when no ScrollViewportProvider with originX" case becomes the initial range)

**Interfaces:**

- Consumes: `computeTimeTicks`, `computeMusicalTicks`, `ticksToSamples`, `PPQN`, `visibleChunkRange`, `initialVisibleRange`, `calculateViewportBounds`, `VIEWPORT_*`, `MAX_CANVAS_WIDTH`, `TickType` from core.
- Produces:
  - `interface RulerTick { pixel: number; type: TickType }`
  - `TimeScaleProps` becomes `{ theme?: DefaultTheme; widthX: number; chunkTicks: (chunkIndex: number) => ReadonlyArray<RulerTick>; renderChunkLabels: (chunkIndex: number) => ReactNode }`. `PrecomputedTickData` is removed.
  - `SmartScaleProps` gains `labelCharWidth?: number` for an app whose `renderTick` labels are a different size; otherwise unchanged (`durationMs`, `renderTick?: (label: string, pixelPosition: number) => ReactNode`). Without the prop, `SmartScale` passes `0.625 * 0.75 * rootFontPx`, `rootFontPx = parseFloat(getComputedStyle(document.documentElement).fontSize)` (16 when unreadable), read during render.
  - `getScaleInfo` removed.

**Behaviour:**

- **`SmartScale` builds two memoised functions.**
  - `chunkTicks` depends on width, zoom, sample rate, height, bpm, meter, scale mode and the three colours. It does not depend on `renderTick` or on the duration beyond the width.
  - `renderChunkLabels` depends on `chunkTicks` and `renderTick`.
  - Each calls core for `[i * MAX_CANVAS_WIDTH, min(widthX, (i + 1) * MAX_CANVAS_WIDTH))`.
  - Beats mode passes `pixelOf = (tick) => Math.floor(ticksToSamples(tick, bpm, sampleRate) / samplesPerPixel)`, `ticksPerPixel = samplesPerPixel * bpm * PPQN / (60 * sampleRate)`, `meterEntries: [{ tick: 0, numerator, denominator }]` and `ppqn: PPQN`.
  - Labels: `renderTick(text, pixel)` when given. Otherwise a styled label at `left: pixel + 2px`, bold for majors, minor in `timeMinorLabelColor ?? timeColor` with opacity 0.75 when the key is unset.
  - The React key is `` `${mode}-${pixel}` ``.
- **`TimeScale`:**
  - draws each visible chunk from `chunkTicks(i)` with the heights and colours of Task 5 (`timeMinorTickColor ?? timeColor`, alpha 0.6 when unset), plus the middle line;
  - renders `renderChunkLabels(i)` for each visible chunk;
  - its draw-version stamp is built from `useIdentityVersion(chunkTicks)`, `widthX`, `devicePixelRatio`, the three colours and the height.

- [ ] **Step 1: Write the failing tests:**
  - **`SmartScale`:**
    - 1e300 s at the default zoom and at `samplesPerPixel: 1e305` renders without hanging (ported from #1132's `smartScaleTemporalTickPixels` cases);
    - 10 h at 128 samples per pixel, with `useVisibleChunkIndices` mocked to `[13499]` (as the stamp test does), renders a label `'9:59:58.0'` at `left: 13499252px`;
    - beats mode at 1e12 s renders without hanging.
  - **Stamp:** with an inline `renderTick` re-created on every render, `clearRect` is called 0 times on the chunks already drawn after a re-render; after a bpm change it is called once per chunk.
  - **`useVisibleChunkIndices`** without a provider, at `window.innerWidth` 1000 and a width of 10,000 → `[0, 1, 2]`.
  - **Theme keys:**
    - minor ticks drawn with `globalAlpha` 0.6 when `timeMinorTickColor` is unset, and `fillStyle` equal to it when set;
    - a minor label's opacity is 0.75 when `timeMinorLabelColor` is unset.
- [ ] **Step 2: Run them and see them fail:** `(cd packages/ui-components && npx vitest run src/__tests__/smartScaleTemporalTickPixels.test.tsx src/__tests__/canvasDrawVersionStamping.test.tsx src/__tests__/ScrollViewport.test.tsx)`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run ui-components' whole suite and typecheck,** then `pnpm --filter @waveform-playlist/ui-components build`, and check the built `dist/index.d.ts` no longer has `getScaleInfo` or `PrecomputedTickData`.
- [ ] **Step 5: Mutation-check:**
  - the stamp's dependence on `chunkTicks` and not on `renderTick`;
  - the no-provider initial range.
- [ ] **Step 6: Commit** `feat(ui-components): the timescale computes and draws only the visible chunks`.

### Task 8: React's timescale snap and the spectrogram's viewport

**Files:**

- Modify: `packages/browser/src/components/ClipInteractionProvider.tsx` (lines 13, 81, 216)
- Modify: `packages/spectrogram/src/spectrogram-helpers.ts`:
  - `classifyChunkTiers` uses `VIEWPORT_OVERSCAN`;
  - a `null` viewport is treated as `{ scrollLeft: 0, viewportWidth: initialVisibleRange().visibleEnd / (1 + VIEWPORT_OVERSCAN) }`, so viewport, buffer and remaining tiers apply.
- Test: the existing ClipInteractionProvider snap test (find it with `git grep -n "timescale" packages/browser/src/__tests__`), `packages/spectrogram/src/__tests__/` for `classifyChunkTiers`

**Interfaces:**

- Consumes: `timeRulerSteps` from core.
- Produces: `gridSamples = Math.round((mm.num * sampleRate) / mm.den)` with `mm = timeRulerSteps(sampleRate / samplesPerPixel)?.minorMinor`, and no snap (the mode treated as `'off'`) when that is `null`.

- [ ] **Step 1: Write the failing tests:**
  - timescale snap at 48000 Hz uses 24,000 samples at 256 samples per pixel, 48,000 at 1024 and 240,000 at 2048;
  - `classifyChunkTiers(info with 10 chunks of 1000 px, null)` at `window.innerWidth` 1000 gives `viewportIndices` `[0]`, `bufferIndices` `[1, 2]` and the rest `remainingIndices`.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both packages' suites and typecheck,** then the full `pnpm typecheck` from the root (first-fail: re-run after each fix).
- [ ] **Step 5: Commit** `feat(browser,spectrogram): snap to the ruler's smallest step; viewport arithmetic from core`.

### Task 9: Docs, changesets, upgrade entries

**Files:**

- `.changeset/*.md`: one per package from Global Constraints, describing behaviour without naming other DAWs. Grep `.changeset/` for every removed name (`getScaleInfo`, `PrecomputedTickData`, `ZoomLevel`, `zoomLevel`, `coarseQuarterNoteStep`, `MIN_PIXELS_PER_UNIT`, `calculateViewportBounds`, `shouldUpdateViewport`, `getVisibleChunkIndices`, `--daw-grid-bar-highlight`) and correct pending changesets that name them.
- `website/docs/react/upgrading.md`: a "Rename first" table is not needed (nothing is a rename with the same shape). One entry each, with **Find** and **Replace with**, for:
  - `getScaleInfo` removed: use `timeRulerSteps(sampleRate / samplesPerPixel).minorMinor`; snap code doing `smallStep * sampleRate / 1000` changes;
  - engine's three viewport functions: import from `@waveform-playlist/core`;
  - `TimeScale`'s props;
  - a view with no `ScrollViewportProvider` draws only the first 2.5 window widths;
  - the new ruler ticks and labels;
  - the timescale snap step;
  - `computeMusicalTicks`'s removed fields and the default `pixelOf`.
- `packages/dawcore/README.md`, "Upgrading":
  - the ruler draws the visible chunks and takes `visibleStart`/`visibleEnd`;
  - the new labels and ticks;
  - the grid lines and stripes;
  - `--daw-grid-bar-highlight` → `--daw-grid-highlight`;
  - beats ticks at the clips' rounded pixel;
  - visual elements' default visible range;
  - a non-finite `visibleStart`/`visibleEnd` draws nothing.
- `packages/dawcore/COMPONENTS.md`: `<daw-ruler>` properties; the two new ruler variables; `--daw-grid-highlight` (a new line).
- `website/docs/llm-reference.md`: every new core export with its JSDoc; `TimeScaleProps`, `RulerTick`, `MusicalTick.beat`, `MusicalTickParams.pixelOf`; the two theme keys.
- `website/static/llms.txt`: one line on viewport-bounded rulers in core.
- `website/docs/framework-agnostic/engine.md:860-880`: import the three functions from core.
- `packages/engine/README.md:501`: remove `calculateViewportBounds`, `getVisibleChunkIndices` from the list.
- The theming guide (find it with `git grep -ln timeColor website/docs`): the two new theme keys and ruler variables, with their defaults.
- `PROJECT_STRUCTURE.md`, edited by hand (not prettier): core gains `viewport.ts`, `utils/timeRuler.ts`, `utils/beatRuler.ts`; dawcore loses `utils/smart-scale.ts`, `utils/time-format.ts`, `utils/viewport.ts`; engine loses `operations/viewportOperations.ts`.
- `packages/core/CLAUDE.md`: the utils table row; the "Multi-meter grid" and "Musical ticks" paragraphs (no `coarse` level; the new tiers; `pixelOf`).
- `packages/core/README.md:83` and `packages/ui-components/CLAUDE.md`:
  - core README: the musicalTicks row;
  - ui-components `CLAUDE.md`: line 98 (stamp from `chunkTicks`), line 213 (the `TimeScale` architecture), line 221 (`getScaleInfo` gone), line 225 (`formatTime` gone from `SmartScale`).
- `packages/dawcore/CLAUDE.md:196` (the `smart-scale.ts` line); `packages/dawcore/notes/tracks-and-loading.md:36-38` (`getVisibleChunkIndices` from core; the defaults); `packages/browser/notes/clip-drag-and-snap.md:65`; `packages/spectrogram/CLAUDE.md` (the 1.5× rule from core).
- `website/docs/react/guides/custom-drag-setup.md`, or wherever `getScaleInfo` appears in `website/docs` (`git grep -n getScaleInfo website`).

- [ ] **Step 1:** Make the edits. Then run `git grep -n -w -e getScaleInfo -e PrecomputedTickData -e ZoomLevel -e coarseQuarterNoteStep -e MIN_PIXELS_PER_UNIT -e daw-grid-bar-highlight -- . ':!CHANGELOG.md' ':!TODO.md' ':!website/blog' ':!docs/specs' ':!docs/plans'`. Expected: hits only in upgrade entries that name the old API on purpose.
- [ ] **Step 2:** Run `pnpm --filter website build`. Expected: success, no broken links.
- [ ] **Step 3:** Run `pnpm lint`. Expected: exit 0.
- [ ] **Step 4: Commit** `docs: rulers and grid bounded by the visible range; upgrade entries and changesets`.

### Task 10: Accessibility and browser checks

**Files:**

- Test: a new `e2e/ruler-contrast.spec.ts` tagged `['@react', '@accessibility']` and `['@webcomponents', '@accessibility']`, with routes added to the matching areas in `e2e/areas.ts` if new pages are opened (skill `e2e-playwright`).

- [ ] **Step 1: Write the spec.** It checks:
  - **Contrast:** on a React example in both themes and on a dawcore-native page, sample a rendered minor tick pixel and a minor label against the ruler background (screenshot drawn into a canvas, `getImageData`; skill `accessibility`). Minor ticks must be at least 3:1 and minor labels at least 4.5:1.
  - **Forced colours:** with `emulateMedia({ forcedColors: 'active' })`, every tier still draws.
    - If a canvas `fillStyle = 'CanvasText'` does not resolve to the forced palette in Chromium, read `getComputedStyle(label).color` instead. Use that colour for every tier when `matchMedia('(forced-colors: active)').matches`.
    - Put the result in the spec's comment and the PR text.
  - **1e300 s:** a dawcore page with a 1e300 s duration renders its ruler within 2 s and has at most 3 ruler canvases.
  - **200 % text:** with the root font size set to 32 px (`page.addStyleTag({ content: 'html { font-size: 32px }' })`), no two ruler labels' bounding boxes overlap, on a React example and a dawcore-native page, in time and beats mode.
- [ ] **Step 2:** Run `E2E_AREA=accessibility pnpm test` (with `PORT=3077` if 3000 is taken). Expected: pass. Implement the forced-colours branch in `TimeScale` and `<daw-ruler>` if the run shows it is needed, and re-run.
- [ ] **Step 3:** Run `pnpm test:areas` and the full `pnpm test` once with a clean tree, after the review rounds. Expected: all green.
- [ ] **Step 4: Commit** `test: ruler contrast, forced colours and a 1e300 s timeline in the browser`.

---

## After the tasks (not tasks: the PR)

- Before the merge: `git rm docs/specs/2026-12-05-viewport-bounded-rulers-design.md docs/plans/2026-12-05-viewport-bounded-rulers.md`.
- **PR text:**
  - `Closes #1018` and `Closes #490`, each with its own keyword; #1139 is mentioned without one;
  - the accessibility table;
  - the list of which doc took which learning.
- **Squash message:** `Co-authored-by: jseiden12 <101155957+jseiden12@users.noreply.github.com>`.
- **After the merge:**
  - close #1132 with a note signed `— Naomi's Claude` that names the merged PR, has no closing keyword, and says its tests were ported;
  - `git worktree remove ../waveform-playlist-pr1132`, and delete the local branches `pr-1132` and `pr-1132-ref`.
