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

### The time ruler: Audacity 4's model too

**Decided (maintainer, 2026-12-05): the time ruler follows Audacity 4 as well**
(`src/projectscene/view/timeline/timeformat.cpp`, same commit; read, not run).
Its table maps pixels per second (`sampleRate / samplesPerPixel`) to
`{ major, minor, minorMinor, digits }`, from 5 µs ticks to 6 h ticks, the
smallest gap always 22 to 38 px. Labels on major and minor ticks: decimal seconds
with `digits` places below a second (`12.5`), `m:ss`, `h:mm:ss` from an hour,
`m:00` / `h:mm:00` when the minor step is a minute / an hour.

- Core's table replaces `getScaleInfo`'s (`{ marker, bigStep, smallStep }` in
  ms): a new name and shape, in seconds (upgrade entry). React's "timescale"
  snap (`ClipInteractionProvider`) snaps to the new `minorMinor`.
- #722's exactness is kept with steps below a millisecond: each step is a
  rational number of seconds `n / d` (5 µs = 1/200000, 15 min = 900/1), tick `k`
  is at `Math.floor((k * n * sampleRate) / (d * samplesPerPixel))`, exact while
  `k * n * sampleRate` is below 2^53.
- Our labels change: `599:59` becomes `9:59:59`, and labels appear on the minor
  tier.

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

| Change                                                                     | Package                               | Entry                                                                                                                              |
| -------------------------------------------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `getScaleInfo` moves to core                                               | ui-components (removed), core (added) | React guide: import from core; also `custom-drag-setup.md`, browser's `ClipInteractionProvider`, `llm-reference.md`, browser notes |
| `getVisibleChunkIndices` moves to core                                     | engine (removed), core (added)        | React guide (engine is used under React); `engine/README.md`                                                                       |
| `computeTemporalTicks`, `formatTime`, `visibleChunkRange`                  | core (added)                          | `llm-reference.md`                                                                                                                 |
| `computeMusicalTicks` option `pixelOf`                                     | core (added, optional)                | `llm-reference.md`                                                                                                                 |
| `TimeScale`'s `tickData` prop shape                                        | ui-components                         | question 2                                                                                                                         |
| React beats ruler: subdivisions when zoomed in, labels as core spaces them | ui-components                         | React guide, behaviour section                                                                                                     |
| dawcore beats ticks rounded; fewer bar labels at coarse zoom               | dawcore                               | dawcore README "Upgrading"                                                                                                         |
| A timeline of any length draws its ruler; 1e300 s returns                  | both                                  | changeset only (a fix)                                                                                                             |

## Open questions (asked one at a time)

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
