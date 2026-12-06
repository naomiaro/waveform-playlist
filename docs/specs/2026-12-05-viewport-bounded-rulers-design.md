# Rulers and grids do work in proportion to the screen

Closes #1018 and #490. Replaces contributor PR #1132 (its tests are ported, the
contributor is credited with `Co-authored-by:`; their PR is closed with a note
after this one merges).

## The problem

Every ruler and grid computes its ticks, and works out its visible chunks, by
walking the WHOLE timeline, from pixel 0 to the end:

| Code                                                                                                      | Walks                                                                    | Measured / read                                                                                      |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| dawcore `computeTemporalTicks` (`<daw-ruler>`, temporal)                                                  | every tick step of the duration                                          | 1e300 s does not return (run, #1132's tests on `dev`)                                                |
| ui-components `SmartScale` temporal loop                                                                  | the same, a copy                                                         | same                                                                                                 |
| ui-components `SmartScale` beats loop                                                                     | every beat or bar of the width                                           | 1e300 s and 1e12 s do not return (run: over 2,000,000 `Math.floor` calls)                            |
| `<daw-ruler>` beats, `<daw-grid>`                                                                         | core `computeMusicalTicks` with `startPixel: 0, endPixel: <whole width>` | read: the loop is bounded only by `Number.MAX_SAFE_INTEGER` ticks                                    |
| dawcore `getVisibleChunkIndices`, engine `getVisibleChunkIndices`, ui-components `useVisibleChunkIndices` | every chunk of the width                                                 | read: one turn per 1000 px; the React test comment already says it does not end for an endless width |
| `<daw-ruler>`                                                                                             | renders a canvas for every chunk (#490)                                  | read                                                                                                 |

A tick count cap (#1132) stops the hang but empties the ruler of a 28 h file at
600 samples per pixel (8,064,000 px; `dev` draws it in 55 ms, measured).

## The rule this PR establishes

**Work per frame is bounded by the visible range, never by the timeline's length.**

- Every loop that produces ticks or chunks runs over an integer count computed
  up front from the visible pixel range (at most one turn per visible pixel),
  never over a floating counter compared with an end. A counter past 2^53 that
  stops advancing, or a step under a pixel, then cannot hang it.
- The timeline's width only clamps the range: `[max(0, visibleStart), min(width, visibleEnd))`.

## One implementation, in core

| New in `@waveform-playlist/core`                                                                                                                                  | Replaces                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `getScaleInfo(samplesPerPixel)` and the step table                                                                                                                | the copies in ui-components (public) and dawcore (internal)                           |
| `formatTime(ms)` → `m:ss` (temporal label text)                                                                                                                   | the copies in `SmartScale.tsx` and dawcore `utils/time-format.ts`                     |
| `computeTemporalTicks({ samplesPerPixel, sampleRate, startPixel, endPixel, width })` → ticks `{ pixel, ms, kind: 'marker' \| 'big' \| 'small' }`                  | the two temporal loops                                                                |
| `visibleChunkRange(width, chunkWidth, visibleStart, visibleEnd, originX?)` → `{ first, last }` computed with floor/ceil, and `getVisibleChunkIndices` built on it | dawcore's and engine's `getVisibleChunkIndices`, the loop in `useVisibleChunkIndices` |
| `computeMusicalTicks` gains `pixelOf?: (tick) => number` (default `tick / ticksPerPixel`), and its own loop gets the integer-count bound                          | React's own beats loop (choice (a) of 2026-12-05)                                     |

Temporal ticks keep #722's arithmetic exactly: the pixel of a tick is
`Math.floor((ms * sampleRate) / (1000 * samplesPerPixel))`, one division. The
existing exact-pixel tests in both packages move to core and stay green, plus
each editor keeps one test through its own surface.

**When a step is under a pixel** (a zoom above five times the rate): the range
is walked by pixel instead of by step, and each pixel gets the first tick that
falls in it. Today the last tick to land on a pixel sets its height
(`Map.set` overwrites); first-tick-wins keeps a marker at its marker height.

### The beats ruler in React

React keeps its tick-to-pixel rule through `pixelOf`:
`tick => Math.floor(ticksToSamples(tick, bpm, sampleRate) / samplesPerPixel)`,
the rule its clips are drawn with. `ticksPerPixel` is
`samplesPerPixel * bpm * PPQN / (60 * sampleRate)`, `meterEntries` is
`[{ tick: 0, numerator, denominator }]`, `ppqn` is core's `PPQN` (192).
Heights: major (bar) full, minor half, minorMinor a fifth, as React draws now.

**Correction to what was said on 2026-12-05:** dawcore does not floor. Its clips
and annotations in beats mode sit at `Math.round(tick / ticksPerPixel)`
(`daw-editor.ts`, `annotation-controller.ts`), and its ruler and grid draw at
the fractional `tick / ticksPerPixel`. "Ticks line up with clips" is kept as the
goal; each editor passes its own clip rule, so dawcore passes
`tick => Math.round(tick / ticksPerPixel)`: its ticks move by up to half a
pixel, React's beats ticks do not move.

### Label spacing (a bug found on the way): Audacity 4's beats model

`computeMusicalTicks` labels every bar line it emits. Run against core's dist
(not seen in a browser): at 400 ticks per pixel (960 ppqn, 4/4) two labels are
9.6 px apart, at 960 ticks per pixel 8 px. React's own loop keeps labels at
least 30 px apart.

**Decided (maintainer, 2026-12-05): the beats ruler spaces ticks and labels as
Audacity 4 does.** From `src/projectscene/view/timeline/beatsmeasuresformat.cpp`
and `timelineruler.cpp` (master `20f2d58974`; read in their source, not run).
`p` is pixels per beat (the denominator's note):

| `p`        | major (labelled)                                                                 | minor                            | minorMinor (never labelled) |
| ---------- | -------------------------------------------------------------------------------- | -------------------------------- | --------------------------- |
| over 896   | bar                                                                              | 1/8 beat, labelled on beats only | 1/32 beat                   |
| 512 to 896 | bar                                                                              | 1/4 beat, labelled on beats only | 1/16 beat                   |
| 256 to 512 | bar                                                                              | 1/2 beat, labelled on beats only | 1/8 beat                    |
| 96 to 256  | bar                                                                              | beat, labelled `bar.beat`        | 1/4 beat                    |
| 48 to 96   | bar                                                                              | beat, labelled `bar.beat`        | 1/2 beat                    |
| 12 to 48   | bar                                                                              | none                             | beat                        |
| 6 to 12    | every 4 bars                                                                     | every 4 beats, no label          | every 2 beats               |
| under 6    | every `f` bars, `f` the smallest power of two from 8 with `f/2` beats over 12 px | none                             | every `f/2` beats           |

The smallest tick gap is 12 to 32 px; bar labels are at least 48 px apart in
4/4 (12 px a beat), beat labels at least 48 px, labels every `f` bars at least
96 px. Labels: `N` on a bar, `N.b` on a beat. Audacity also walks only the
visible range (from 100 px left of the view to its right edge), the rule this
design sets. The thresholds are written in pixels per beat, so a meter change
keeps them per segment.

**Decided (maintainer, 2026-12-05): ticks restart at every bar line, as
`computeMusicalTicks` does now; Audacity's groups are counted from each bar
line and from the first bar of each meter segment.** Audacity has one meter
for the whole project and steps from time 0, so in 5/4 at 6 to 12 px a beat it
leaves the bars at beats 5 and 15 without a tick; we support meter changes, and
the ruler matches `snapTickToGrid` and transport's `quantizeTick`. Same as
Audacity in 4/4, different in odd meters.

### `<daw-grid>` follows the ruler

**Decided (maintainer, 2026-12-05): the grid draws as Audacity 4's does**
(`src/projectscene/view/timeline/gridlines.cpp`; read, not run): a line at every
ruler tick, subdivisions included, the major lines stronger; in beats mode a
stripe on every other beat (from an even beat to the next), shown only between
the 1/4 and 1/32 tiers. Today's grid (`daw-grid.ts`) draws bars and beats only
and stripes alternate bars, which the new tiers break (no beat lines at 12 to
48 px a beat, "beat" lines on subdivisions above 256, no stripes below 12).
`--daw-grid-major-line` and `--daw-grid-minor-line` stay;
`--daw-grid-bar-highlight` colours beat stripes now and is renamed
`--daw-grid-highlight` (dawcore README "Upgrading"). The stripe that starts left
of the visible range is still drawn (the range is widened to the previous even
beat).

### The time ruler: Audacity 4's model too

**Decided (maintainer, 2026-12-05): the time ruler follows Audacity 4 as well**
(`src/projectscene/view/timeline/timeformat.cpp`, same commit; read, not run).
Its table maps pixels per second (`sampleRate / samplesPerPixel`) to
`{ major, minor, minorMinor, digits }`, from 5 µs ticks to 6 h ticks, the
smallest gap always 22 to 38 px. Labels on major and minor ticks: decimal seconds
with `digits` places below a second (`12.5`), `m:ss`, `h:mm:ss` from an hour,
`m:00` / `h:mm:00` when the minor step is a minute / an hour.

- Core's table replaces `getScaleInfo`'s (`{ marker, bigStep, smallStep }` in
  ms): a new name and shape, in seconds (upgrade entry).
- **Decided (maintainer, 2026-12-05): React's "timescale" snap is the smallest
  tick step drawn on the ruler at the current zoom** (the time table's
  `minorMinor`). At 48 kHz: 0.5 s at 256 and 512 samples per pixel, 1 s at 1024
  (0.2 s today), 5 s at 2048 to 8192 (computed from the table). No new API. The
  same step becomes the `smart` value of a snap resolution the app chooses, in
  seconds or in ticks, in #1139.
- #722's exactness is kept with steps below a millisecond: each step is a
  rational number of seconds `n / d` (5 µs = 1/200000, 15 min = 900/1), tick `k`
  is at `Math.floor((k * n * sampleRate) / (d * samplesPerPixel))`, exact while
  `k * n * sampleRate` is below 2^53.
- Our labels change: `599:59` becomes `9:59:59`, and labels appear on the minor
  tier.

### Drawing: Audacity 4's layout, colours from variables

**Decided (maintainer, 2026-12-05): mostly as Audacity 4 draws, but every tier's
colour is a variable whose default is the base colour at an opacity, so a page
can set solid colours for sharper contrast.** From Audacity's `timelineruler.cpp`:

- Ticks from the bottom: major full height, minor a quarter, minorMinor an
  eighth; a one-pixel line across the middle of the ruler.
- Labels 2 px right of their tick, in the upper half; a major label bold.
- Both editors draw this, for beats and time alike (today dawcore centres beat
  labels and uses 60 / 35 / 15 % heights; React uses full / half / fifth).

Colours, each editor through its existing mechanism (dawcore CSS custom
properties, React theme keys, optional with the fallback in the component):

| Tier                                       | dawcore                         | React                 | Default                  |
| ------------------------------------------ | ------------------------------- | --------------------- | ------------------------ |
| major ticks, the middle line, major labels | `--daw-ruler-color` (exists)    | `timeColor` (exists)  | as now                   |
| minor and minorMinor ticks                 | `--daw-ruler-minor-tick-color`  | `timeMinorTickColor`  | the major colour at 60 % |
| minor labels                               | `--daw-ruler-minor-label-color` | `timeMinorLabelColor` | the major colour at 75 % |

Audacity draws minor ticks at 50 %. Computed by script against each default
background (composited, not measured on screen), 50 % gives 2.68:1 in dawcore
(`#c49a6c` on `#0f0f1a`), under the 3:1 of WCAG 1.4.11; 60 % gives 3.36 (dawcore),
4.47 (React dark), 5.74 (React light). Minor labels at 75 %: 4.62, 6.3, 10.37,
over 4.5:1 (1.4.3). The PR measures the rendered pixels (skill `accessibility`).

## Each editor

**React (ui-components):** `SmartScale` reads the visible chunks
(`useVisibleChunkIndices`) and computes ticks and labels for those chunks only;
`renderTick` is called only for visible labels. `TimeScale` draws each chunk from
that chunk's ticks, and a chunk already on screen is not redrawn when the set of
visible chunks changes (the draw-version stamp, `canvasDrawVersionStamping.test.tsx`).

**dawcore:** the editor passes `.visibleStart` / `.visibleEnd` to `<daw-ruler>`
as it does to `<daw-grid>`; `<daw-ruler>` renders only the visible chunks (#490)
and computes ticks per visible range. `<daw-grid>` passes the visible range to
`computeMusicalTicks` instead of `[0, length]`.

## Who owns what (skill `state-ownership`)

| Value                  | Owner                                      | Readers                                   | Second copy?                               |
| ---------------------- | ------------------------------------------ | ----------------------------------------- | ------------------------------------------ |
| Visible range, React   | `ViewportStore` (`ScrollViewportProvider`) | channels, `TimeScale`, `SmartScale` (new) | no                                         |
| Visible range, dawcore | the editor's `ViewportController`          | waveform, piano roll, grid, ruler (new)   | no: passed down as properties              |
| Ticks                  | none: computed from zoom, rate and range   | the drawing                               | `getCachedMusicalTicks` is a one-way cache |

No new state.

## Public changes (upgrade entries)

| Change                                                                                                                                                               | Package                               | Entry                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `getScaleInfo` (ms `{ marker, bigStep, smallStep }`) removed; core gains Audacity 4's time table under a new name, in seconds `{ major, minor, minorMinor, digits }` | ui-components (removed), core (added) | React guide; `custom-drag-setup.md`, browser's `ClipInteractionProvider`, `llm-reference.md`, browser notes |
| React "timescale" snap snaps to the new smallest time step                                                                                                           | browser                               | React guide, behaviour                                                                                      |
| `getVisibleChunkIndices` moves to core                                                                                                                               | engine (removed), core (added)        | React guide (engine is used under React); `engine/README.md`                                                |
| `computeTemporalTicks`, `formatTime`, `visibleChunkRange`, the beats interval rule                                                                                   | core (added)                          | `llm-reference.md`                                                                                          |
| `computeMusicalTicks`: `pixelOf` option; Audacity 4's tiers and label rules replace its zoom levels                                                                  | core                                  | `llm-reference.md`; dawcore README "Upgrading"                                                              |
| `TimeScale`'s `tickData` becomes a function of the chunk index                                                                                                       | ui-components                         | React guide                                                                                                 |
| Both rulers: Audacity 4's ticks, labels (`h:mm:ss`, decimal seconds, minor labels) and drawing                                                                       | ui-components, dawcore                | React guide and dawcore README "Upgrading", behaviour                                                       |
| New colour per tier: `--daw-ruler-minor-tick-color`, `--daw-ruler-minor-label-color`; `timeMinorTickColor`, `timeMinorLabelColor`                                    | dawcore, ui-components                | `COMPONENTS.md` / theming guide; `llm-reference.md`                                                         |
| dawcore beats ticks at its clips' `Math.round` pixel                                                                                                                 | dawcore                               | dawcore README "Upgrading"                                                                                  |
| `<daw-ruler>` takes `visibleStart` / `visibleEnd` (set by the editor) and draws only visible chunks                                                                  | dawcore                               | `COMPONENTS.md`                                                                                             |
| A timeline of any length draws its ruler; 1e300 s returns                                                                                                            | both                                  | changeset only (a fix)                                                                                      |

## Questions asked (all decided)

1. **What is the visible range when none is known?** dawcore before its scroll
   container attaches: `-Infinity..Infinity` ("render everything"). React with no
   `ScrollViewportProvider` above (a hand-built view): `null`, all chunks. Inside
   a provider React already starts at `[0, 2.5 × window width)`. Bounded work
   needs a finite range.
   **Decided (maintainer, 2026-12-05): the first 2.5 window widths from pixel 0**,
   in both editors and in a React view with no provider (React's store's start).
2. **`TimeScale`'s prop.** Today `tickData: { widthX, canvasInfo, timeMarkersWithPositions }`
   for the whole timeline. For per-chunk drawing without redrawing chunks
   already on screen, it needs the ticks of a chunk by index.
   **Decided (maintainer, 2026-12-05): a function of the chunk index.** `TimeScale`
   takes the width and a function returning chunk `i`'s ticks and labels, whose
   identity changes only with zoom, rate or height; #699's stamp keeps chunks on
   screen from redrawing. `PrecomputedTickData` changes shape (React upgrade entry).

## Tests

- Ported from #1132: the `1e300` cases (default zoom and one pixel wide) in both
  packages, the 10 hour timeline at the finest step.
- New: the 28 h file at 600 samples per pixel draws (the case a cap empties);
  beats at 1e300 s returns in both editors; chunk range at 1e300 px width
  returns; a counter past 2^53 returns; a step under a pixel keeps marker heights.
- Existing exact-pixel tests (#722) move with the code and stay green.
- Each new guard mutation-checked (skill `mutation-testing`).
