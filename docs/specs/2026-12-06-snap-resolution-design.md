# A snap resolution the app chooses, in both editors (#1139)

## Intent

Both editors let an app choose a musical snap resolution but not a time one, the two editors' musical lists differ (React 3 values, dawcore 12), and React has two switches for one thing (`ClipInteractionProvider`'s `snap` and `BeatsAndBarsProvider`'s `snapTo`). The goal is one snap value, core's `SnapTo`, that both editors read and that decides alone whether a drag snaps and to what: the "Snap" dropdown of a DAW, with musical units, time units and a step that follows the zoom.

## Decisions (maintainer, 2026-12-06)

1. **React's one value lives on `ClipInteractionProvider`:** `snap?: SnapTo | SnapFunction`. `BeatsAndBarsProvider` loses `snapTo` (it keeps `bpm`, `timeSignature`, `scaleMode`). `'off'` replaces `false`; `true` goes.
2. **The default is `'off'` in both editors.** React: `snap` left out is inherited, `'off'` at the top. dawcore: `snapTo` stays `'off'`.
3. **The value decides, not the ruler.** A time unit snaps to time in beats mode too. A musical value snaps to the musical grid in time mode whenever a tempo exists (dawcore: always, its `bpm` or tempo map; React: under a `BeatsAndBarsProvider`, either `scaleMode`). A musical value with no tempo (React without a `BeatsAndBarsProvider`) does no snapping, with a development warning. `'smart'` is the one value that follows the ruler on screen.
4. **Time units are unit words:** `'second'`, `'decisecond'`, `'centisecond'`, `'millisecond'`, `'sample'`, and `'smart'`.
5. **No frame units** (video or CD).
6. **Finer musical values:** `'1/64'`, `'1/128'`, `'1/32T'`, `'1/64T'` join the list.
7. **dawcore's seek click snaps, with every value, in both modes** (it shares `_pxToTime` with the selection in `pointer-handler.ts`; today it snaps in beats mode only). React's seek stays unsnapped.
8. **An unknown snap value acts as `'off'`, with a warning naming it** (native enumerated-attribute rule). `null` and `undefined` are "not given" (the project's rule for optional values), not unknown: in dawcore (a removed `snap-to` attribute gives `null` through Lit's String converter) they mean `'off'` without a warning; in React `snap={null}` inherits, as a left-out `snap` does today through `??`, and `useSnapFunction(null)` returns `undefined` without a warning. The dawcore warning at the setter makes `snapTo` a custom accessor (`noAccessor`), returning the value as set. dawcore keeps the property as the page set it and writes no attribute back; React reads a value from plain JS that is neither a `SnapTo` nor a function the same way. Today dawcore turns an unknown value into NaN positions (`snapToTicks` has no `default` case, `musicalTicks.ts`).
9. **dawcore annotation edge drags snap, seconds-based and tick-based alike, in both modes, with every value.** Today only tick-based annotations in beats mode snap (`annotation-drag.ts`, `_tickResults`; `_secondsResults` has no snap).
10. **Browser exports `useSnapFunction(snap)`:** it takes a `SnapTo` (or a `SnapFunction`, returned as is) and returns the resolved `SnapFunction`, or `undefined` for no snap, reading the zoom, the rate and the beats provider itself. `ClipInteractionProvider` uses it, so a custom drag setup gets exactly the built-in snap. It reads only hooks both providers supply (`useZoom`, `useAudioSettings`) and `useBeatsAndBars`, so it works under `WebAudioProvider` and `MediaElementProvider` alike (snapping a position does not need clip drags) and throws outside a provider, as `useZoom` does.

Precedent, read in their source, not run: Ardour lists musical and time grid types in one grid setting (`gtk2_ardour/editing_syms.inc.h`: `GridTypeBar`, `GridTypeBeat`, `GridTypeBeatDiv2` … `GridTypeBeatDiv32`, triplets, `GridTypeTimecode`, `GridTypeMinSec`, `GridTypeCDFrame`, `GridTypeNone`).

## Goals

- `SnapTo` in core is the one list: `'off'`, `'smart'`, `'bar'`, `'beat'`, `'1/2'` … `'1/128'`, `'1/2T'` … `'1/64T'`, `'second'`, `'decisecond'`, `'centisecond'`, `'millisecond'`, `'sample'`. The list of valid values (and the "is this a `SnapTo`" check) exists once, in core, for both editors.
- Both editors snap with every value, in both scale modes, by one implementation in core.
- `'smart'` lands on the nearest tick the ruler draws, in both modes and both editors.
- The example "Snap" dropdowns (React website example; dawcore-native `beats-grid.html`, `beat-map-grid.html`; dawcore-tone `beats-grid.html`) list every value and start on `'smart'`; the React example's two dropdowns (beats list, time On/Off) become one.

## Non-goals

- Frame units, a frame-rate option.
- React's selection, seek and annotations stay unsnapped (React snaps clip moves and trims only).
- A snap toggle separate from the resolution (`'off'` is the toggle).
- Variable-tempo React: React's beats grid stays one meter, one bpm.

## Anti-goals

- Two values that both decide whether clips snap (the reason for the issue).
- A `'smart'` that lands between drawn ticks: the ruler and the snap must agree at every zoom, as `snapSampleToStep` and the time ruler agree today (both through `rulerTickSample`).
- A second copy of the step tables: `'smart'` reads `timeRulerSteps` and `beatRulerSteps`, never its own thresholds.

## State ownership

| Value | Owner | Who reads | Who writes |
| --- | --- | --- | --- |
| React snap value | the app (prop of `ClipInteractionProvider` or `ClipInteractionOptions`, inherited) | `ClipInteractionProvider` (inheritance, then `useSnapFunction` for the move modifier and trim snap); an app's own `useSnapFunction` call | the app only; the library never writes it |
| dawcore snap value | the page (`snapTo` property / `snap-to` attribute) | clip pointer handler, selection and seek pointer handler, annotation drag | the page only; the editor does not reflect or change it |
| Tempo, meter | React: `BeatsAndBarsProvider` props; dawcore: `bpm`, tempo callbacks, meter entries | the snap, at each pointer move | unchanged |
| Zoom (for `'smart'`) | React: provider's `samplesPerPixel`; dawcore: `samplesPerPixel` (time mode), `ticksPerPixel` (beats mode) | the snap, at each pointer move | unchanged |

No row has two places.

## Behaviour

What each value does, per mode. "Tempo" means a tempo exists (decision 3).

| Value | Time mode | Beats mode |
| --- | --- | --- |
| `'off'` | no snap | no snap |
| `'smart'` | the time ruler's smallest drawn step (`timeRulerSteps(...).minorMinor`); no snap where it draws none (`null`) | the beats ruler's smallest drawn step at the position's meter segment (`beatRulerSteps(pixelsPerBeat, numerator).stepBeats`); no snap where it draws none (`null`) |
| musical (`'bar'` … `'1/64T'`) | the musical grid of the tempo; React without a `BeatsAndBarsProvider`: no snap + development warning | the musical grid (`snapTickToGrid`, as today) |
| time (`'second'` … `'millisecond'`) | that step in seconds, ticks at its whole samples (`snapSampleToStep` with `{1,1}`, `{1,10}`, `{1,100}`, `{1,1000}`) | the same, whatever the ruler shows |
| `'sample'` | a rounding function: the nearest whole sample at the editor's rate (`snapSampleToStep` with `{1, sampleRate}`, which equals `Math.round`) | the same |

Notes:

- **Where each site works.** dawcore's clip move and trim, selection and seek end in seconds (`_snapDeltaToSeconds` in `clip-pointer-handler.ts`, `_pxToTime` in `pointer-handler.ts`), and a seconds-based annotation holds seconds: these take a time snap's result directly, never through ticks. Only a tick-based annotation holds ticks; a time unit there snaps the edge's time and converts back through the editor's `secondsToTicks`, and the boundary merge then rounds the edge to a whole tick (`boundary-merge.ts`; `<daw-annotation start-tick>` takes whole numbers), so it lands on the whole tick nearest that time, with or without rounding tempo callbacks. A musical value or beats-mode `'smart'` at a seconds-holding site converts the position to ticks, snaps in ticks, and converts back to seconds.
- **`'smart'` in beats mode** can be a group of beats or of bars (the ruler's coarse rows, e.g. every 4 bars), which `snapTickToGrid` cannot reach (run in the design review: no value matches a step longer than a bar, in seven meters at 192 and 960 PPQN). It needs its own snap over the segment, landing on the ticks `computeMusicalTicks` draws, which for groups of bars count from the segment's first bar. `MusicalTick` holds pixels, not ticks, so its test compares pixels: for a sweep of zooms and meters (4/4, 3/4, 7/8, 5/4, 6/8, a 4/4→7/8 map), the snapped position's pixel is the drawn tick NEAREST the input.
- **`'smart'` ticks can be fractional** (1/32 of a beat with a denominator of 16 is 7.5 ticks at 960 PPQN, 1.5 at 192; run in the design review). At the seconds-holding sites they are kept, not rounded, as `snapTickToGrid` already returns unrounded ticks, so the snap lands on the drawn tick. A tick-based annotation stores whole ticks, as today (the boundary merge rounds), so there it can land half a tick from the drawn line; the sweep test allows half a tick for that site only.
- **The sample-to-tick conversion of `'smart'` and the musical values is unrounded.** `samplesToTicks` rounds to a whole tick first (`beatsAndBars.ts`), which picks the other neighbouring line for inputs within half a tick of a midpoint (run in the design review: 8.4% of inputs at a 6-tick step, 16.5% at 1.5 ticks, at 192 PPQN); where the library converts itself (React, and dawcore's `bpm` conversion when the page set no tempo callbacks) the snap converts without that rounding, and the nearest-tick sweep has no tolerance there. Under dawcore's tempo callbacks the page's `secondsToTicks` does the conversion (the beat-map example's `transport.timeToTick` rounds to a whole tick), so in time mode the sweep allows half a tick there; dawcore's beats mode is unaffected, its positions start in ticks. `snapSampleToBeats` (exported, `dev`-only) changes to the same unrounded conversion, so the exported function and the built-in snap agree; React's `'beat'` and `'bar'` therefore differ from `dev`'s for inputs within half a tick of a midpoint, which its pending changeset text need not mention (never in a stable release).
- **React's beats mode `'smart'`** uses React's PPQN (192), the one meter of `BeatsAndBarsProvider` and the ticks per pixel `SmartScale` computes (`samplesPerPixel * bpm * PPQN / (60 * sampleRate)`); dawcore's uses its ppqn, `ticksPerPixel` and the meter segment at the position.
- **`'sample'` in React** (run in the design review): a move's delta is already whole samples, so a clip's fractional offset stays as with no snap; a trim rounds the edge to a whole sample, as every snap function does (`useClipDragHandlers.ts`). It is a function, never treated as no snap. In dawcore time mode a drag delta is already whole samples from the anchor; only the absolute position rounds.
- All new musical values are whole ticks at 192 and 960 PPQN (1/64 = 12/60, 1/128 = 6/30, 1/32T = 16/80, 1/64T = 8/40; run). `snapToTicks` keeps rounding triplets for any other ppqn.
- dawcore's selection start is snapped once, at the first move past the drag threshold, from the press pixel, and cached (`pointer-handler.ts`); each later pointer move snaps its end with the value and zoom current at that move. A change of `snapTo` mid-drag applies from the next move (builder's call, stated).
- `updateAnnotationBoundaries` still runs after the snap, as today.

### Warnings

- React: one development warning per distinct unknown value (and for a musical value with no tempo, once per mount), guarded as root `CLAUDE.md` says ("Development-Only Code Tests the Condition at the Site"), with its text added to `productionBundleDropsWarnings.test.ts`. Run through StrictMode and a remount (review-rounds skill) before shipping.
- dawcore: an unconditional `console.warn('[dawcore] daw-editor: snap-to "<value>" …')`, dawcore's own precedent for an ignored value (the `bpm` setter), once per distinct value per element, at the setter.

### What changes for consumers

React. On the stable line (`origin/main`): `snap?: boolean` on `ClipInteractionProvider` (beats grid under `BeatsAndBarsProvider` in beats mode with `snapTo` `bar`/`beat`, else the timescale grid, `snapTo="off"` included), required `snapTo: BeatsAndBarsSnapTo` on `BeatsAndBarsProvider`. On `dev` only (rulers PR): `SnapFunction`, `snap` on `ClipInteractionOptions`, `snapSampleToStep` / `snapSampleToBeats`, beats mode with `snapTo="off"` as no snap.

| # | Before (stable) | After |
| --- | --- | --- |
| R1 | `<ClipInteractionProvider snap>`, no `BeatsAndBarsProvider` | `snap="smart"` (the ruler's smallest step, already a pending entry) |
| R2 | `snap` under `BeatsAndBarsProvider snapTo="beat"` / `"bar"` in beats mode | `snap="beat"` / `"bar"`, `snapTo` removed from the provider |
| R3 | `snap` under `BeatsAndBarsProvider snapTo="off"` in beats mode: the timescale grid | a time unit (`snap="decisecond"` …) for a fixed step; `"smart"` now gives the beats ruler's step there |
| R4 | `snap` under `BeatsAndBarsProvider` in `'temporal'` mode: the timescale grid | `snap="smart"` (time step); `snap="beat"` now snaps to beats there (new) |
| R5 | `snap={false}` / left out | `"off"` / left out |
| R6 | leftover `snap` (`true`) from plain JS | an unknown value: no snap and a development warning, silent in production. The upgrade entry says a leftover `snap` stops snapping |
| R7 | leftover `snap={false}` from plain JS | no snap, and the warning (it is not a `SnapTo`) |
| R8 | leftover `snapTo` on `BeatsAndBarsProvider` from plain JS | ignored without a word (removed names do not throw); together with R6 the app stops snapping |
| R9 | `useBeatsAndBars().snapTo` | `undefined`: read the app's own value |
| R10 | `BeatsAndBarsSnapTo` type | core's `SnapTo` |
| R11 | nested `ClipInteractionProvider` without `snap` (did not snap) | inherits the outer value (pending entry, rewritten for `'off'`) |
| R12 | a custom drag setup with `SnapToGridModifier` (dev: `snapSampleToBeats` / `snapSampleToStep`) | `useSnapFunction(snap)` gives the built-in snap for any value |
| R13 | TypeScript: `snapTo` prop, `BeatsAndBarsSnapTo`, boolean `snap` | compile errors pointing at the change |

dawcore:

| # | Before | After |
| --- | --- | --- |
| D1 | beats mode, musical value: clip, selection, seek, tick-based annotation | unchanged |
| D2 | time mode, musical value: no snap anywhere | snaps to the grid of `bpm` (120 and 4/4 when the page set neither) or the tempo map: clips, selection, seek, annotations |
| D3 | time units, `'smart'`, `'sample'` | new, in both modes, at every site |
| D4 | seek click in time mode: never snapped | snaps (decision 7) |
| D5 | seconds-based annotation edges: never snapped | snap with every value (decision 9) |
| D6 | tick-based annotation edges in time mode: never snapped | snap (decision 9) |
| D7 | unknown value: NaN positions | `'off'` plus a warning (decision 8) |
| D8 | TypeScript: an exhaustive `switch` or `Record<SnapTo, …>` | needs the new cases |

D2, D4, D5 and D6 get entries in the "Upgrading" section of `packages/dawcore/README.md`.

### Versions and changesets

- Semver: `@waveform-playlist/browser` and `@waveform-playlist/ui-components` major (removed prop, removed type, changed prop type); `@waveform-playlist/core` minor (values added to `SnapTo`, a type consumers pass in; the changeset says an exhaustive `switch` over `SnapTo` needs the new cases); `@dawcore/components` patch (zerover).
- New changesets for core, browser, ui-components and dawcore. The rulers changesets (`viewport-bounded-rulers-browser`, `-core`) are listed in `.changeset/pre.json`: correct their text so the stable changelog describes the final API, and know that the correction publishes nothing to `@next`.
- dawcore's peer range on core (`>=14.0.0-next.0 <15.0.0-0`) gets a floor at the core prerelease that has the new function: read `origin/dev`'s manifest and `npm view @waveform-playlist/core dist-tags` before naming it.
- The pending React upgrade entries about `snap` ("`snap` is inherited like `touchOptimized`…", "The timescale snap is the ruler's smallest step", "`SnapToGridModifier` takes a `snap` function") are rewritten to the final API (`SnapTo | SnapFunction`, `useSnapFunction`), not left beside a new entry. A rename/removal entry for `BeatsAndBarsSnapTo` → `SnapTo` and `snapTo` → `snap` goes first, per root `CLAUDE.md`.

## Core shape

Core gets one function each editor calls at each pointer move, so neither editor holds a snap rule of its own. It is exported (dawcore and browser both call it), documented in `packages/core/README.md` and `llm-reference.md`. Its exact name and signature are the builder's, within these constraints:

- **Musical values and beats-mode `'smart'` work in ticks, with the zoom in ticks per pixel.** dawcore's beats-mode zoom is `ticksPerPixel` (`daw-editor.ts`), its ruler takes `pixelsPerBeat = ticksPerBeat / ticksPerPixel`, and its only samples-per-pixel figure in beats mode (`_renderSpp`) is rounded with `Math.ceil` from a `bpm` that is display-only under tempo callbacks: `'smart'` derived from it would pick another step than the ruler draws. Today's beats-mode snaps work on ticks and a tick-based annotation stores the snapped tick, so the tick path stays as exact as today.
- **Time units, time-mode `'smart'` and `'sample'` work in samples, with the zoom in samples per pixel**, through `snapSampleToStep`. A site that holds seconds takes the result as seconds; only a tick-holding site converts back (Behaviour, "Where each site works").
- Output: the snapped position, or the input unchanged for `'off'`, for an unknown value, for no grid (`null` step) and for a musical value with no tempo.
- `snapSampleToStep` and `snapSampleToBeats` stay exported (they are `dev`-only, kept because the guides compose with them for a custom grid). `snapToTicks` gains the new musical values and returns 0 for the non-musical ones, as for `'off'`, with a `default` case.
- A helper that maps a time unit to its `RulerStep` (`'decisecond'` → `{ num: 1, den: 10 }`; `'sample'` → `{ num: 1, den: sampleRate }`) is internal unless a doc needs it.

## Doc surface

- React guides and API: `website/docs/react/guides/beats-and-bars.md` (Snap-to-Grid section, props tables), `website/docs/react/guides/custom-drag-setup.md` (`useSnapFunction`), `website/docs/react/api/components.md`, `website/docs/react/api/hooks.md` or the page that lists browser hooks (`useSnapFunction`)
- `website/docs/llm-reference.md`, `website/static/llms.txt`, `website/docs/react/upgrading.md`
- `packages/browser/README.md`, `packages/core/README.md`, root `README.md` where it shows snap
- Package notes: `packages/browser/notes/clip-drag-and-snap.md`, `packages/core/CLAUDE.md` (module map rows for `musicalTicks.ts` and `snap.ts`, the musical-ticks pattern), `packages/ui-components/CLAUDE.md` (BeatsAndBars), `packages/dawcore/notes/tempo-and-midi.md` and `notes/testing.md` (host mocks), `PROJECT_STRUCTURE.md` (by hand, not prettier)
- dawcore: `packages/dawcore/README.md` (the `snap-to` row, which today lists `'1/2'`…`'1/16'` and "in beats mode": correct it; Upgrading), `packages/dawcore/COMPONENTS.md` (add a `snap-to` row), `docs/specs/web-components-migration.md` (the attribute table, the Snap Subdivisions section, the "in beats mode" sentences)
- Examples: `website/src/components/examples/BeatsAndBarsExample.tsx`, `website/src/pages/examples/beats-and-bars.tsx` (page text), `examples/dawcore-native/beats-grid.html` (today it omits `1/2T`), `beat-map-grid.html`, `index.html`, `examples/dawcore-tone/beats-grid.html`, `index.html`; `packages/ui-components/src/stories/SmartScale.stories.tsx` (drops `snapTo`)
- Every changeset that names `snapTo`, `BeatsAndBarsSnapTo`, `snap` as a boolean, or "in beats mode" snapping (grep `.changeset/` for names and for the behaviour's words)

## Left to the builder

- The core function's name and signature (above constraints).
- The dropdown labels and grouping in the examples (e.g. `<optgroup>` Musical / Time).
- The warnings' text.
- Test layout, beyond: the `'smart'` nearest-tick sweep, a table test of every value in both modes per editor and per dawcore site (clip, selection, seek, seconds- and tick-based annotation), the "no tempo" case, the unknown-value case (booleans included in React), and a tick-based annotation under rounding tempo callbacks.
