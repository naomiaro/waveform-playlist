# Snap Resolution the App Chooses (#1139) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One snap value, core's `SnapTo` (musical units, time units, `'sample'`, `'smart'`, `'off'`), read by both editors, deciding alone whether a drag snaps and to what.

**Architecture:** Core owns the value list and every snap rule: `snapTick` (musical values and beats-mode `'smart'`, in ticks) and `snapSample` (every value, in samples, converting through a tempo where needed). React resolves a value to a `SnapFunction` in one exported hook, `useSnapFunction`, which `ClipInteractionProvider` uses; `BeatsAndBarsProvider` loses `snapTo`. dawcore routes its four snap sites through one internal helper that calls core.

**Tech Stack:** TypeScript, React 19, Lit, vitest (jsdom / happy-dom), Playwright.

**Spec:** `docs/specs/2026-12-06-snap-resolution-design.md` (decisions 1–10, Behaviour, consumer tables, Core shape). Read it first; this plan does not repeat its reasoning.

## Global Constraints

- Work in the worktree `/Users/naomiaro/Code/waveform-playlist-1139`, branch `feat/1139-snap-resolution`. Run `pnpm install` and `pnpm build` there once before the first test (unit tests resolve sibling packages through `dist`); rebuild an upstream package (`pnpm --filter @waveform-playlist/core build`) before typechecking or testing a package that consumes a change to it.
- `SnapTo` is exactly, in this order: `'off'`, `'smart'`, `'bar'`, `'beat'`, `'1/2'`, `'1/4'`, `'1/8'`, `'1/16'`, `'1/32'`, `'1/64'`, `'1/128'`, `'1/2T'`, `'1/4T'`, `'1/8T'`, `'1/16T'`, `'1/32T'`, `'1/64T'`, `'second'`, `'decisecond'`, `'centisecond'`, `'millisecond'`, `'sample'`.
- Default is `'off'` in both editors. `null` / `undefined` are "not given": dawcore `'off'` silently; React inherits.
- An unknown value acts as `'off'` and warns once per distinct value: React development-only (guard per root `CLAUDE.md`, "Development-Only Code Tests the Condition at the Site"); dawcore unconditional `console.warn` with the `[dawcore]` prefix.
- With no snap, every dawcore site computes exactly what it computes today (no detour through `clipTimeUnits` or a conversion).
- No cross-package re-exports; one owner per exported name (`oneOwnerPerExport.test.ts` must pass).
- Each check is its own Bash call; read the result before committing. Commit messages through `git commit -F - <<'EOF'`, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Check port 3000 (`lsof -nP -iTCP:3000 -sTCP:LISTEN`) before any build or e2e run; with a server of your own, `PORT=3077`.

## Review Focus

1. **A leftover `snap` boolean from plain JS** (stable usage `<ClipInteractionProvider snap>`): no snap, one development warning, no throw. Pinned in Task 5.
2. **A tick-based dawcore annotation under rounding tempo callbacks** (the beat-map example sets `secondsToTicks = transport.timeToTick`): a time unit lands on a whole tick, never NaN, never a fractional tick. Pinned in Task 6.
3. **A `snap-to` attribute removed, or set to a value from a newer build** (`snap-to="1/256"`): `'off'`, no NaN in any drag. Pinned in Task 6.
4. **`'smart'` at a zoom where the ruler draws nothing** (`timeRulerSteps` → `null`, an unusable zoom): no snap, no throw, in both editors. Pinned in Tasks 3 and 5.
5. **A meter change inside the range in dawcore beats mode with `'smart'`** (4/4 → 7/8): the snap lands on the 7/8 segment's drawn ticks, counted from that segment's first bar. Pinned in Task 2 (sweep includes a 4/4→7/8 map).

---

### Task 1: Core — the value list

**Files:**
- Modify: `packages/core/src/utils/musicalTicks.ts` (`SnapTo`, `snapToTicks`)
- Create: `packages/core/src/utils/snapValues.ts`
- Modify: `packages/core/src/utils/index.ts` (export the new file)
- Test: `packages/core/src/__tests__/snapValues.test.ts`, `packages/core/src/__tests__/musicalTicks.test.ts`

**Interfaces:**
- Produces: `type SnapTo` (the 22 values above); `SNAP_TO_VALUES: readonly SnapTo[]` (frozen, that order); `isSnapTo(value: unknown): value is SnapTo`; `isMusicalSnap(value: SnapTo): boolean` (`'bar'` … `'1/64T'`); `isTimeSnap(value: SnapTo): boolean` (`'second'` … `'sample'`); `snapsInTicks(value: SnapTo, scaleMode: 'temporal' | 'beats'): boolean` (musical, or `'smart'` in beats mode).

- [ ] **Step 1: Write the failing tests**

```ts
// snapValues.test.ts
expect(SNAP_TO_VALUES).toHaveLength(22);
expect(Object.isFrozen(SNAP_TO_VALUES)).toBe(true);
expect(isSnapTo('centisecond')).toBe(true);
for (const v of ['1/256', 'seconds', true, false, null, undefined, 3]) expect(isSnapTo(v)).toBe(false);
expect(snapsInTicks('bar', 'temporal')).toBe(true);
expect(snapsInTicks('smart', 'beats')).toBe(true);
expect(snapsInTicks('smart', 'temporal')).toBe(false);
expect(snapsInTicks('second', 'beats')).toBe(false);
expect(snapsInTicks('off', 'beats')).toBe(false);

// musicalTicks.test.ts, new cases
expect(snapToTicks('1/64', [4, 4], 960)).toBe(60);
expect(snapToTicks('1/128', [4, 4], 960)).toBe(30);
expect(snapToTicks('1/32T', [4, 4], 960)).toBe(80);
expect(snapToTicks('1/64T', [4, 4], 960)).toBe(40);
expect(snapToTicks('1/64', [4, 4], 192)).toBe(12);
expect(snapToTicks('1/128', [4, 4], 192)).toBe(6);
expect(snapToTicks('1/32T', [4, 4], 192)).toBe(16);
expect(snapToTicks('1/64T', [4, 4], 192)).toBe(8);
for (const v of ['smart', 'second', 'sample']) expect(snapToTicks(v as SnapTo, [4, 4], 960)).toBe(0);
expect(snapToTicks('nope' as SnapTo, [4, 4], 960)).toBe(0);
expect(snapTickToGrid(1000, 'nope' as SnapTo, [], 960)).toBe(1000); // was NaN
```

- [ ] **Step 2: Run** `(cd packages/core && npx vitest run src/__tests__/snapValues.test.ts src/__tests__/musicalTicks.test.ts)` — expect FAIL (module missing, new cases fail).
- [ ] **Step 3: Implement.** Extend `SnapTo`; `snapToTicks` gets `'1/64'` = `ppqn / 16`, `'1/128'` = `ppqn / 32`, `'1/32T'` = `Math.round((ppqn * 2) / 24)`, `'1/64T'` = `Math.round((ppqn * 2) / 48)`, and a `default` returning 0 (covers non-musical and unknown). `snapValues.ts` holds the list and predicates (`SNAP_TO_VALUES` frozen with `Object.freeze`, per core's frozen-constant pattern).
- [ ] **Step 4: Run** the same command — expect PASS. Then `(cd packages/core && npx vitest run)` — all pass.
- [ ] **Step 5: Commit** `feat(core): SnapTo gains time units, smart and finer subdivisions`.

### Task 2: Core — `snapTick` and the beats-ruler `'smart'` snap

**Files:**
- Modify: `packages/core/src/utils/snap.ts`
- Test: `packages/core/src/__tests__/snap.test.ts`

**Interfaces:**
- Consumes: Task 1; `beatRulerSteps`, `meterSegmentsInRange`, `ticksPerBeat`, `ticksPerBar`, `snapTickToGrid`.
- Produces: `interface TickSnapGrid { meterEntries: readonly MeterEntry[]; ppqn: number; ticksPerPixel: number }`; `snapTick(tick: number, snapTo: SnapTo, grid: TickSnapGrid): number` — musical values through `snapTickToGrid`; `'smart'` through the beats ruler's step at the tick's meter segment; every other value, an unknown one, or a `null` ruler step returns `tick` unchanged. Unrounded; `+ 0` on the result (no `-0`).

- [ ] **Step 1: Write the failing tests**

```ts
expect(snapTick(44, 'smart', { meterEntries: [], ppqn: 960, ticksPerPixel: 0.96 })).toBe(30); // 1000 px/beat → 1/32 beat = 30 ticks
expect(snapTick(40000, 'smart', { meterEntries: [], ppqn: 960, ticksPerPixel: 3200 })).toBe(61440); // 0.3 px/beat → 16-bar groups
expect(snapTick(1000, 'beat', { meterEntries: [], ppqn: 960, ticksPerPixel: 10 })).toBe(960);
expect(snapTick(1000, 'centisecond', { meterEntries: [], ppqn: 960, ticksPerPixel: 10 })).toBe(1000);
expect(snapTick(1000, 'smart', { meterEntries: [], ppqn: 960, ticksPerPixel: NaN })).toBe(1000);
// test('smart lands on the nearest drawn tick'): for meters 4/4, 3/4, 7/8, 5/4, 6/8 and the map
// [{tick:0,4/4},{tick:15360,7/8}], ppqn 960 and 192, pixelsPerBeat in
// [0.05, 0.3, 1, 3, 7, 13, 50, 100, 300, 600, 1000], 200 seeded positions each:
// const px = Math.round(snapped / tpp) is in the pixel set computeMusicalTicks draws over
// [floor(input/tpp) - 3000, floor(input/tpp) + 3000), and no drawn pixel is more than one
// pixel closer to input / tpp than px.
```

- [ ] **Step 2: Run** `(cd packages/core && npx vitest run src/__tests__/snap.test.ts)` — expect FAIL.
- [ ] **Step 3: Implement `snapTick` in `snap.ts`.** For `'smart'`: take the segment containing `tick` (`meterSegmentsInRange(entries, tick, tick + 1)[0]`), `pixelsPerBeat = ticksPerBeat(meter) / ticksPerPixel`, `steps = beatRulerSteps(pixelsPerBeat, numerator)`; `null` → unchanged. Step in ticks = `stepBeats * ticksPerBeat`. A step no longer than a bar: lines restart at each bar line within the segment (as `snapTickToGrid`, next line capped at the bar end and the next segment). A step of whole bars: lines at `segment.start + n * step`, capped at the segment's end. Nearest line, an exact tie snaps up.
- [ ] **Step 4: Run** — expect PASS, including the sweep.
- [ ] **Step 5: Commit** `feat(core): snapTick, with smart on the beats ruler's drawn step`.

### Task 3: Core — `snapSample`, tempos, `snapSampleToBeats` unrounded

**Files:**
- Modify: `packages/core/src/utils/snap.ts`, `packages/core/src/utils/beatsAndBars.ts` only if a helper is needed (do not change `samplesToTicks`)
- Test: `packages/core/src/__tests__/snap.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2; `snapSampleToStep`, `timeRulerSteps`.
- Produces:
  - `interface SnapTempo { ppqn: number; meterEntries: readonly MeterEntry[]; secondsToTicks(seconds: number): number; ticksToSeconds(ticks: number): number }`
  - `interface SampleSnapGrid { scaleMode: 'temporal' | 'beats'; sampleRate: number; samplesPerPixel: number; ticksPerPixel?: number; tempo?: SnapTempo }`
  - `constantTempo(bpm: number, timeSignature: [number, number], ppqn?: number): SnapTempo` — `ppqn` defaults to `PPQN` (192); conversions unrounded (`seconds * bpm * ppqn / 60` and its inverse); one meter entry at tick 0.
  - `snapSample(sample: number, snapTo: SnapTo, grid: SampleSnapGrid): number` — time units: `snapSampleToStep` with `{1,1}`, `{1,10}`, `{1,100}`, `{1,1000}`; `'sample'`: `{1, sampleRate}`; `'smart'` in `'temporal'`: `timeRulerSteps(sampleRate / samplesPerPixel, sampleRate)?.minorMinor`, `null` → unchanged; musical and `'smart'` in `'beats'`: needs `tempo` (and `ticksPerPixel` for `'smart'`), else unchanged; converts `tempo.secondsToTicks(sample / sampleRate)`, `snapTick`, `tempo.ticksToSeconds(t) * sampleRate`, all unrounded. `'off'` / unknown → unchanged.
  - `snapSampleToBeats` keeps its signature; it now returns `Math.round(snapSample(...))` with `constantTempo(bpm, [num, den], ppqn)` and the given `meterEntries` (musical values; any other value returns `samplePos`).

- [ ] **Step 1: Write the failing tests** (48000 Hz; `T = { scaleMode: 'temporal', sampleRate: 48000, samplesPerPixel: 1024 }`)

```ts
expect(snapSample(30000, 'second', T)).toBe(48000);
expect(snapSample(7000, 'decisecond', T)).toBe(4800);
expect(snapSample(1234, 'centisecond', T)).toBe(1440);
expect(snapSample(1234, 'millisecond', T)).toBe(1248);
expect(snapSample(1234.4, 'sample', T)).toBe(1234);
expect(snapSample(1234.6, 'sample', T)).toBe(1235);
expect(snapSample(30000, 'smart', T)).toBe(48000); // minorMinor is 1 s at 1024 spp
expect(snapSample(30000, 'smart', { ...T, samplesPerPixel: NaN })).toBe(30000);
expect(snapSample(30000, 'beat', T)).toBe(30000); // no tempo
const tempo = constantTempo(120, [4, 4]);
expect(snapSample(30000, 'beat', { ...T, tempo })).toBe(24000);
expect(snapSample(36000, 'beat', { ...T, tempo })).toBe(48000); // tie snaps up
expect(snapSample(1440, '1/32', { ...T, tempo })).toBe(0); // 11.52 ticks: unrounded, not 12
expect(snapSample(1440, 'off', T)).toBe(1440);
expect(snapSample(1440, 'nope' as SnapTo, T)).toBe(1440);
expect(snapSample(30000, 'smart', { ...T, scaleMode: 'beats', ticksPerPixel: 8.192, tempo })).toBe(24000); // 23.4 px/beat → 1 beat
expect(
  snapSampleToBeats(1440, { snapTo: '1/32', bpm: 120, sampleRate: 48000, meterEntries: [{ tick: 0, numerator: 4, denominator: 4 }] })
).toBe(0); // was 3000
```

Update any existing `snapSampleToBeats` case in `snap.test.ts` that pinned the rounded-first result, and say which in the commit message.

- [ ] **Step 2: Run** `(cd packages/core && npx vitest run src/__tests__/snap.test.ts)` — expect FAIL.
- [ ] **Step 3: Implement** the four names in `snap.ts`; update the file's JSDoc.
- [ ] **Step 4: Run** — expect PASS; then the whole core suite; then `pnpm --filter @waveform-playlist/core build` and `pnpm --filter @waveform-playlist/core typecheck`.
- [ ] **Step 5: Commit** `feat(core): snapSample for every snap value, unrounded tick conversion`.

### Task 4: ui-components — `BeatsAndBarsProvider` without `snapTo`

**Files:**
- Modify: `packages/ui-components/src/contexts/BeatsAndBars.tsx`, `packages/ui-components/src/contexts/index.tsx`, `packages/ui-components/src/stories/SmartScale.stories.tsx`, and any ui-components test that passes `snapTo` (grep `snapTo` under `packages/ui-components/src`)

**Interfaces:**
- Produces: `BeatsAndBarsContextValue` = `{ bpm, timeSignature, scaleMode, ticksPerBeat, ticksPerBar }`; `BeatsAndBarsProviderProps` = `{ bpm, timeSignature, scaleMode?, children }`. `BeatsAndBarsSnapTo` no longer exists. Fix the `scaleMode` JSDoc ("keeping snap-to-grid active" is wrong): `'temporal'` draws minutes:seconds; the tempo stays available to musical snap values.

- [ ] **Step 1:** Remove the type, prop and context field; drop `snapTo` from every story and test.
- [ ] **Step 2: Run** `(cd packages/ui-components && npx vitest run)` — PASS; `pnpm --filter @waveform-playlist/ui-components typecheck` — PASS (stories are outside typecheck: check the changed story with a temporary `tsconfig.storycheck.json`, per root `CLAUDE.md`).
- [ ] **Step 3:** `pnpm --filter @waveform-playlist/ui-components build`.
- [ ] **Step 4: Commit** `feat(ui-components)!: BeatsAndBarsProvider no longer takes snapTo`.

### Task 5: browser — `useSnapFunction` and the one `snap` value

**Files:**
- Create: `packages/browser/src/hooks/useSnapFunction.ts`
- Modify: `packages/browser/src/components/ClipInteractionProvider.tsx`, `packages/browser/src/contexts/ClipInteractionContext.tsx`, `packages/browser/src/index.tsx`
- Modify: `packages/browser/src/__tests__/productionBundleDropsWarnings.test.ts`, `packages/browser/src/__tests__/timescaleSnapGrid.test.tsx` (`snap` → `snap="smart"`; beats cases `snap="beat"` with no `snapTo` on the provider)
- Test: `packages/browser/src/__tests__/useSnapFunction.test.tsx`

**Interfaces:**
- Consumes: core `snapSample`, `constantTempo`, `isSnapTo`, `isMusicalSnap`, `timeRulerSteps`, `PPQN`; `useBeatsAndBars`, `useZoom`, `useAudioSettings`.
- Produces: `useSnapFunction(snap: SnapTo | SnapFunction | null | undefined): SnapFunction | undefined` (exported from the package entry). `ClipInteractionOptionsProps.snap` and `ClipInteractionProviderProps.snap`: `SnapTo | SnapFunction` (optional; `null` or left out inherits; `'off'` at the top). Context value `snap: SnapTo | SnapFunction`.
- Behaviour of the hook: a function is returned as is; `null` / `undefined` / `'off'` → `undefined`, silently; not `isSnapTo` → `undefined` + warning; musical with no `BeatsAndBarsProvider` → `undefined` + warning; `'smart'` where the drawn step is `null` (time mode: `timeRulerSteps` null; beats mode: `beatRulerSteps` null) → `undefined`; otherwise `(pos) => Math.round(snapSample(pos, snap, grid))` with `scaleMode` `'beats'` only when the provider is in beats mode, `tempo = constantTempo(bpm, timeSignature)` whenever a `BeatsAndBarsProvider` is present, `ticksPerPixel = samplesPerPixel * bpm * PPQN / (60 * sampleRate)`. Memoized on `snap`, the beats context, `sampleRate`, `samplesPerPixel`. Warnings fire from an effect, once per distinct value per hook instance (a ref `Set`), with this copy:
  - `useSnapFunction: "<value>" is not a snap value (core's SnapTo); snapping is off. A boolean snap was replaced by a SnapTo value: see the upgrade guide.`
  - `useSnapFunction: "<value>" is a musical snap value and needs a BeatsAndBarsProvider for its tempo; snapping is off.`

- [ ] **Step 1: Write the failing tests** (mount under `TestProvider` from `__tests__/helpers/arrangementProvider.tsx`, 48000 Hz, 1024 spp; spy `console.warn`)

```ts
expect(hook('off')).toBeUndefined();
const own = (p: number) => p; expect(hook(own)).toBe(own);
expect(hook('decisecond')!(7000)).toBe(4800);
expect(hook('sample')!(1234.4)).toBe(1234);
expect(hook('beat')).toBeUndefined(); // + one warning containing 'needs a BeatsAndBarsProvider'
expect(hookUnderBeats('beat', { bpm: 120, timeSignature: [4, 4], scaleMode: 'temporal' })!(30000)).toBe(24000);
expect(hookUnderBeats('smart', { bpm: 120, timeSignature: [4, 4], scaleMode: 'beats' })!(30000)).toBe(24000);
expect(hook('smart')!(30000)).toBe(48000);
expect(hook('nope' as SnapTo)).toBeUndefined(); // one warning 'is not a snap value', not repeated on rerender
expect(hook(true as unknown as SnapTo)).toBeUndefined(); // warning
expect(hook(null)).toBeUndefined(); // no warning
// test('a nested ClipInteractionProvider inherits the outer snap; null inherits; top is off')
// test('the warnings fire once under StrictMode')
```

- [ ] **Step 2: Run** `(cd packages/browser && npx vitest run src/__tests__/useSnapFunction.test.tsx)` — expect FAIL.
- [ ] **Step 3: Implement** the hook; `ClipInteractionProvider` replaces its `timescaleStep` / `snapFn` memos with `useSnapFunction(snap)`; context default `snap: 'off'`; update the three JSDoc blocks; export the hook. Add one piece of each warning (`is not a snap value`, `needs a BeatsAndBarsProvider`) to `productionBundleDropsWarnings.test.ts`.
- [ ] **Step 4: Run** the new test, then `(cd packages/browser && npx vitest run)` (whole suite: removed props through non-literal objects only show here), then `pnpm --filter @waveform-playlist/browser typecheck`.
- [ ] **Step 5: Commit** `feat(browser)!: one snap value, SnapTo or a function; useSnapFunction`.

### Task 6: dawcore — every site, both modes

**Files:**
- Create: `packages/dawcore/src/interactions/snap-position.ts`
- Modify: `packages/dawcore/src/elements/daw-editor.ts` (`snapTo` accessor, `snap-to` warning), `packages/dawcore/src/interactions/clip-pointer-handler.ts` (`_snapDeltaToSeconds`), `packages/dawcore/src/interactions/pointer-handler.ts` (`_pxToTime`, so selection and seek), `packages/dawcore/src/interactions/annotation-drag.ts` (`_tickResults`, `_secondsResults`; add `samplesPerPixel` to `AnnotationDragHost` and narrow its `scaleMode: string` to `'temporal' | 'beats'`)
- Modify: `packages/dawcore/package.json` (core peer floor)
- Test: `packages/dawcore/src/__tests__/snap-position.test.ts`, and new cases in `pointer-handler.test.ts`, `clip-pointer-handler.test.ts`, `annotation-drag.test.ts`, `daw-editor.test.ts` (host mocks per `packages/dawcore/notes/testing.md`)

**Interfaces:**
- Consumes: core `snapSample`, `snapTick`, `snapsInTicks`, `isSnapTo`.
- Produces (internal, not exported):
  - `type SnapHost = Pick<…, 'snapTo' | 'scaleMode' | 'effectiveSampleRate' | 'samplesPerPixel' | 'ticksPerPixel' | 'ppqn' | '_meterEntries' | '_secondsToTicks' | '_ticksToSeconds'>`
  - `isSnapping(host: SnapHost): boolean` — `isSnapTo(snapTo) && snapTo !== 'off'`.
  - `snapSecondsAt(host: SnapHost, seconds: number, tick?: number): number` — for sites holding seconds. Tick-space values (`snapsInTicks`): `_ticksToSeconds(snapTick(tick ?? _secondsToTicks(seconds), …))`; others: `snapSample(seconds * rate, …) / rate`, never through ticks. The grid: `samplesPerPixel` for time-mode `'smart'` (what `<daw-ruler>` passes to `computeTimeTicks`), `ticksPerPixel` for beats mode, tempo `{ ppqn, meterEntries: _meterEntries, secondsToTicks: _secondsToTicks, ticksToSeconds: _ticksToSeconds }`.
  - `snapTickAt(host: SnapHost, tick: number): number` — for tick-based annotations: tick-space values through `snapTick`; others snap `_ticksToSeconds(tick)` in samples and return `_secondsToTicks` of the result (the boundary merge then rounds to a whole tick).
- Editor: `snapTo` becomes a custom accessor (`@property({ attribute: 'snap-to', noAccessor: true })`, as `bpm`): `null` / `undefined` store `'off'` silently; an unknown value is stored as given (the getter returns it), and warns once per distinct value per element: `[dawcore] daw-editor: snap-to "<value>" is not a snap value; snapping is off.`
- Sites: each one first checks `isSnapping(host)`; if false it runs today's code unchanged. Clip move/trim: target seconds through `snapSecondsAt` (beats mode passes the target tick), delta = `clipTimeSeconds(clipTimeUnits(target) - clipTimeUnits(anchor))`. `_pxToTime`: `snapSecondsAt(host, seconds, tick?)`. `_tickResults`: `snapTickAt` in both modes (drop the `scaleMode === 'beats'` condition). `_secondsResults`: `newTime = snapSecondsAt(host, edgeStart.seconds + deltaSeconds)`.

- [ ] **Step 1: Write the failing tests** (48000 Hz unless said)

```ts
// snap-position.test.ts, fake host
expect(snapSecondsAt(host({ scaleMode: 'temporal', snapTo: 'centisecond' }), 1.234)).toBeCloseTo(1.23, 12);
expect(snapSecondsAt(host({ scaleMode: 'temporal', snapTo: 'beat', bpm: 120 }), 1.3)).toBe(1.5); // tempo fallback
expect(snapSecondsAt(host({ scaleMode: 'beats', snapTo: 'decisecond' }), 1.234, 2369.28)).toBeCloseTo(1.2, 12); // seconds, not via ticks
expect(snapSecondsAt(host({ snapTo: 'nope' }), 1.234)).toBe(1.234);
const rounding = host({ scaleMode: 'beats', snapTo: 'millisecond', secondsToTicks: (s) => Math.round(s * 1920) });
expect(Number.isInteger(snapTickAt(rounding, 2369.7))).toBe(true);
// pointer-handler: seek click at a pixel in time mode with 'decisecond' lands on a multiple of 0.1 s;
//   with 'off' the time equals pixelsToSeconds(px, spp, rate) exactly
// clip-pointer-handler: time-mode move with 'centisecond' puts the start on a multiple of 0.01 s;
//   with 'off' the delta equals Math.round(px * spp) / rate exactly (today's value)
// annotation-drag: a seconds-based edge with 'decisecond' snaps; a tick-based edge in time mode with 'beat' snaps
// daw-editor: el.snapTo = 'nope' → one warning, el.snapTo === 'nope', a drag gives finite times;
//   el.setAttribute('snap-to','beat'); el.removeAttribute('snap-to') → el.snapTo === 'off', no warning
```

- [ ] **Step 2: Run** `(cd packages/dawcore && npx vitest run src/__tests__/snap-position.test.ts src/__tests__/pointer-handler.test.ts src/__tests__/clip-pointer-handler.test.ts src/__tests__/annotation-drag.test.ts src/__tests__/daw-editor.test.ts)` — expect FAIL.
- [ ] **Step 3: Implement** as in Interfaces. Peer floor: read `git show origin/dev:packages/core/package.json` and `npm view @waveform-playlist/core dist-tags`; the floor of `@waveform-playlist/core` in dawcore's `peerDependencies` becomes the core prerelease this PR's publish produces (the next `-next.N`); write that reasoning in the commit message.
- [ ] **Step 4: Run** the same command, then `(cd packages/dawcore && npx vitest run)`, then `pnpm --filter @dawcore/components typecheck`.
- [ ] **Step 5: Commit** `feat(dawcore): snap-to takes every SnapTo value in both modes, at every snap site`.

### Task 7: Examples and an e2e spec

**Files:**
- Modify: `website/src/components/examples/BeatsAndBarsExample.tsx` (one "Snap" dropdown typed `SnapTo`, every value, `<optgroup>` Musical / Time, starting `'smart'`, passed as `<ClipInteractionProvider snap={snap}>`; `BeatsAndBarsProvider` without `snapTo`; the time-mode On/Off dropdown goes), `website/src/pages/examples/beats-and-bars.tsx` (page text)
- Modify: `examples/dawcore-native/beats-grid.html`, `beat-map-grid.html`, `index.html`, `examples/dawcore-tone/beats-grid.html`, `index.html` (dropdowns list every value, start on `'smart'`; match each file's style by hand, no prettier)
- Create: `e2e/snap-resolution.spec.ts`, with its area tags; add routes to `e2e/areas.ts` only if a new page is opened (none expected)

- [ ] **Step 1: Write the spec** (load the `e2e-playwright` skill first): React `beats-and-bars`, beats mode, Snap "Beat": drag the first clip about 37 px right; its start in seconds is a multiple of `60 / 126` within one sample. dawcore-native `beats-grid.html`, Snap "1/16", drag a clip: its start is on a 1/16 line. dawcore-native `index.html` (time mode), Snap "Centisecond", drag a clip: start is a multiple of 0.01 s within one sample. Also confirm `e2e/ruler-contrast.spec.ts` still selects by the `Scale` combobox only.
- [ ] **Step 2: Run** against the old example (before Step 3) — expect FAIL on the new dropdown values.
- [ ] **Step 3: Update the examples.**
- [ ] **Step 4: Run** `E2E_AREA=<areas of the spec> pnpm test` (with `PORT=3077` if you started the server) — PASS; also `ruler-contrast.spec.ts` and `axe.spec.ts` for the React page.
- [ ] **Step 5: Commit** `feat(examples): one Snap dropdown with every value; e2e for snapping`.

### Task 8: Docs, notes and changesets

**Files:** every path under "Doc surface" in the spec, plus `.changeset/`.

- [ ] **Step 1: Docs.** Rewrite the React guides (`beats-and-bars.md` Snap-to-Grid section and props tables; `custom-drag-setup.md` with `useSnapFunction`), `components.md`, the hooks page, `llm-reference.md` (copy the new interfaces from source), `llms.txt`, READMEs (browser, core, dawcore — correct its `snap-to` row), `COMPONENTS.md` (add `snap-to`), `web-components-migration.md` (attribute table, Snap Subdivisions section, "in beats mode" sentences), package notes (`packages/browser/notes/clip-drag-and-snap.md` incl. line ~62's old conversion path, `packages/core/CLAUDE.md` module rows for `musicalTicks.ts`, `snap.ts`, new `snapValues.ts`, `packages/ui-components/CLAUDE.md`, `packages/dawcore/notes/tempo-and-midi.md`, `notes/testing.md`), `PROJECT_STRUCTURE.md` by hand.
- [ ] **Step 2: Upgrade guides.** React `upgrading.md`: a rename entry first (`BeatsAndBarsSnapTo` → `SnapTo`, `snapTo` on `BeatsAndBarsProvider` → `snap` on `ClipInteractionProvider`) with a `grep -rnwE` Find; rewrite the three pending `snap` entries to the final API; rows R1–R13 of the spec, with R6 (a leftover `snap` stops snapping, silently in production) stated. dawcore README "Upgrading": D2, D4, D5, D6.
- [ ] **Step 3: Changesets.** New: core minor, browser major, ui-components major, dawcore patch. Correct the text of `viewport-bounded-rulers-browser.md` and `-core.md` to the final API. Grep `.changeset/` for `snapTo`, `BeatsAndBarsSnapTo`, `snap?: boolean`, `boolean | SnapFunction`, "in beats mode".
- [ ] **Step 4: Verify.** `pnpm --filter website build` (heading ids per root `CLAUDE.md`); run each upgrade entry's Find on a scratch file with its own "Before" sample.
- [ ] **Step 5: Commit** `docs: snap values in both editors (#1139)`.

### Task 9: Whole-branch checks

- [ ] `pnpm build`, `pnpm typecheck`, `pnpm lint` (0 errors; no changed file among warning paths), each its own call.
- [ ] Full unit suites of core, browser, ui-components, dawcore.
- [ ] Full `pnpm test` e2e run, after the reviews, on a clean tree.
- [ ] Before the merge is asked for: `git rm` this plan and the spec; learnings into CLAUDE.md files, skills and notes, listed in the PR text.
