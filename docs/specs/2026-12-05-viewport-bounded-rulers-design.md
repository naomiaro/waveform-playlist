# Rulers and grids do work in proportion to the screen

Closes #1018 and #490. Replaces contributor PR #1132: its tests are ported, the
contributor is credited with `Co-authored-by:`, and their PR is closed with a
note after this one merges. A snap resolution the app chooses is #1139, built
after this PR.

This is a working document, deleted before the merge. It names the reference
DAWs whose source was read; public text (PR, changesets, comments, docs)
describes their behaviour without naming them.

## The problem

Every ruler and grid computes its ticks, and works out its visible chunks, by
walking the whole timeline from pixel 0:

| Code                                                                                     | Walks                                                                    | Measured / read                                       |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------- |
| dawcore `computeTemporalTicks` (`<daw-ruler>`, time)                                     | every tick step of the duration                                          | 1e300 s does not return (run: #1132's tests on `dev`) |
| ui-components `SmartScale` time loop                                                     | the same, a copy                                                         | same                                                  |
| ui-components `SmartScale` beats loop                                                    | every beat or bar of the width                                           | 1e300 s and 1e12 s do not return (run)                |
| `<daw-ruler>` beats, `<daw-grid>`                                                        | core `computeMusicalTicks` with `startPixel: 0, endPixel: <whole width>` | read: bounded only by `Number.MAX_SAFE_INTEGER` ticks |
| dawcore's and engine's `getVisibleChunkIndices`, ui-components' `useVisibleChunkIndices` | every chunk of the width                                                 | read: one turn per 1000 px                            |
| `<daw-ruler>`                                                                            | a canvas for every chunk (#490)                                          | read                                                  |

A tick-count cap (#1132) stops the hang but empties the ruler of a 28 h file at
600 samples per pixel (8,064,000 px; `dev` draws it in 55 ms, measured).

## The rule this PR establishes

**Work per frame is bounded by the visible range, never by the timeline's length.**

- Each tick loop runs over integer indices whose first and last are computed up
  front from the visible range; every tier guarantees a minimum gap on screen
  (time: 22 px, beats: 12 px inside a meter segment), so a range of `w`
  pixels takes at most `w / 12 + 2` turns, plus one per meter entry in view. A chunk range is computed with `floor`/`ceil`, no loop.
- The range is `[max(0, visibleStart), min(width, visibleEnd))`. A width, a zoom
  or a rate that is not a finite number above 0 gives an empty ruler (as today,
  `smartScaleTemporalTickPixels.test.tsx`); a `visibleStart` or `visibleEnd` that is not a finite number (`NaN`, `±Infinity`) gives an empty range (decided, maintainer, 2026-12-05: today `Infinity` means every chunk, which on a 1e300 s timeline is 1e297 canvases); the visual elements' defaults are the initial range.
- Past 2^53 an index no longer advances by one (`k + 1 === k`): the loop still
  ends (it counts turns, not values), and what it draws there is unspecified. A
  scroll position of tens of millions of pixels stays exact (the review ran
  33 million px).
- Beats: the loop also visits each meter segment that overlaps the range; the
  work is the larger of the visible ticks and the meter entries in view
  (entries the app supplied), plus one pass over the whole meter list that
  compares it with the bar counts cached for it (no ticks, no pixels; about
  1 ms for 200,000 entries), so a list changed in place is never read stale. The last segment ends at `Number.MAX_SAFE_INTEGER`
  ticks; past it the ruler is empty.

## One implementation, in core

| New in `@waveform-playlist/core`                                                                                                                                                                                                                                                                                             | Replaces                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `timeRulerSteps(pixelsPerSecond, sampleRate)` → `{ major, minor, minorMinor, digits }`, each step a fraction of a second `{ num, den }` (the time table below)                                                                                                                                                                           | `getScaleInfo` and its table in ui-components (public) and dawcore (internal)                                                                                                                                                           |
| `computeTimeTicks({ samplesPerPixel, sampleRate, width, startPixel, endPixel })` → `{ pixel, seconds, tier: 'major' \| 'minor' \| 'minorMinor', label? }[]`                                                                                                                                                                  | the two time loops                                                                                                                                                                                                                      |
| `formatRulerTime(seconds, digits)` → `m:ss`, `h:mm:ss`, with `.d…` when the step has a fraction                                                                                                                                                                                                                              | the two `formatTime(ms)` copies (`SmartScale.tsx`, dawcore `utils/time-format.ts`). Not named `formatTime`: ui-components exports `formatTime(seconds, format)`                                                                         |
| `beatRulerSteps(pixelsPerBeat, numerator)` → the beats tiers below                                                                                                                                                                                                                                                           | `computeMusicalTicks`'s zoom levels, React's own beats loop                                                                                                                                                                             |
| `computeMusicalTicks` rewritten on those tiers, with a `pixelOf?: (tick) => number` option                                                                                                                                                                                                                                   | —                                                                                                                                                                                                                                       |
| `visibleChunkRange(width, chunkWidth, visibleStart, visibleEnd, originX?)` → `{ first, last }`, `getVisibleChunkIndices` on it, `VIEWPORT_OVERSCAN` (1.5), `VIEWPORT_SCROLL_THRESHOLD` (100), `initialVisibleRange(windowWidth)` (`[0, 2.5 × windowWidth)`), and engine's `calculateViewportBounds` / `shouldUpdateViewport` | dawcore's and engine's `getVisibleChunkIndices`, the loop in `useVisibleChunkIndices`, the 1.5 and the 100 written in dawcore's `ViewportController`, ui-components' `ViewportStore`, engine and spectrogram (`spectrogram-helpers.ts`) |

dawcore's own `MAX_CANVAS_WIDTH` constants are replaced by core's, and
`viewport-controller.ts`'s re-export of `getVisibleChunkIndices` goes (no
cross-package re-exports).

### Time ticks: the steps and their pixels

**Decided (maintainer, 2026-12-05): the time ruler follows Audacity 4**
(`src/projectscene/view/timeline/timeformat.cpp`, master `20f2d58974`; read, not
run). Its table maps pixels per second (`sampleRate / samplesPerPixel`) to
`{ major, minor, minorMinor, digits }`, from 5 µs ticks to 6 h ticks; each row's
threshold keeps the smallest gap at least 22 to 38 px (at most a few times that,
for example 117 px at 2048 samples per pixel).

Corrected, not copied (a label names its tick's time):

- Rows whose minor step has a fraction, or is not a whole minute where minutes
  are shown (`{5, 2.5, 0.5}`, `{300, 150, 30}`): Audacity rounds the label
  (`0:03` for 2.5 s, `3:00` for 150 s). Ours prints the exact time.
- The last row (`{86401, 604800, 86400}`, a major smaller than its minor): ours
  doubles a whole number of days, `f`, from 1 until `f` days are 24 px or more,
  with `{ major: 4f, minor: 2f, minorMinor: f }` days. No time step is ever under
  a pixel, so the loop needs no per-pixel fallback.

**Decided (maintainer, 2026-12-05): labels are minutes and seconds with the
fraction after them**: `0:02.5`, `1:15.5`, `1:02:05.5`, with as many decimals as
the minor step needs (`digits`), the same format at every length. Labels are on
major and minor ticks; hours keep counting past a day (`168:00:00`).

**Decided (maintainer, 2026-12-06): a time tick is drawn at the pixel a clip
starting at its time is drawn at.** Tick `k` of a step `num / den` seconds is at
`Math.floor(S_k / samplesPerPixel)`, where `S_k` is the tick's whole sample:
inside the clip-time range, the `startSample` core's `clipTimelineSamples` gives a
clip at `k * num / den` seconds, at every rate (odd ones included); past that
range, `Math.round((k * num * sampleRate) / den)`, exact below 2^53. One internal
core helper computes `S_k` for the ruler and for `snapSampleToStep`, so a snapped
clip and its tick are on one pixel. Measured against the exact position: 0 or
+1 px at whole-number samples per pixel, -1 to +1 px at fractional zooms, within
half a sample below one sample per pixel (up to about a thousandth of a sample
more at rates that do not divide the clip-time grid: 0.50113 samples measured
up to 768 kHz).

**Decided (maintainer, 2026-12-06): no time-ruler step is finer than one
sample.** `timeRulerSteps(pixelsPerSecond, sampleRate)` keeps the finest row whose
`minorMinor` is at least one whole sample at the rate (1/20000 s at 44.1, 48 and
96 kHz; 1/100000 s at 192 kHz), so every tick is a sample a clip can start at, and
the timescale snap, which reads the same steps, snaps at every zoom. Label
spacing is counted in whole samples, then whole pixels, so labels never sit inside
the next label's padding (labels are only removed by this, never added).

The #722 tests' expected labels change with
the table (`0:02` at 1000 samples per pixel no longer exists), so they are
rewritten in core as pure-function tests over the same arithmetic, and each
editor keeps one test through its own surface.

**Decided (maintainer, 2026-12-05): React's "timescale" snap is the smallest
tick step drawn on the ruler at the current zoom** (`minorMinor`). At 48 kHz,
computed from the table: 0.5 s at 256 and 512 samples per pixel, 1 s at 1024
(0.2 s today), 5 s at 2048 to 8192. No new API; #1139 makes it the `smart` value
of a chosen snap resolution.

### Beats ticks: Audacity 4's tiers, restarting at each bar

**Decided (maintainer, 2026-12-05): the beats ruler spaces ticks and labels as
Audacity 4 does** (`beatsmeasuresformat.cpp`, `timelineruler.cpp`; read, not
run; the review derived every row for 3/4, 5/4, 6/8 and 7/8 as well). `p` is
pixels per beat (the denominator's note):

| `p`        | major (labelled)                                                                      | minor                            | minorMinor (no label) |
| ---------- | ------------------------------------------------------------------------------------- | -------------------------------- | --------------------- |
| over 896   | bar                                                                                   | 1/8 beat, labelled on beats only | 1/32 beat             |
| 512 to 896 | bar                                                                                   | 1/4 beat, labelled on beats only | 1/16 beat             |
| 256 to 512 | bar                                                                                   | 1/2 beat, labelled on beats only | 1/8 beat              |
| 96 to 256  | bar                                                                                   | beat, labelled `bar.beat`        | 1/4 beat              |
| 48 to 96   | bar                                                                                   | beat, labelled `bar.beat`        | 1/2 beat              |
| 12 to 48   | bar                                                                                   | none                             | beat                  |
| 6 to 12    | every 4 bars                                                                          | every 4 beats, no label          | every 2 beats         |
| under 6    | every `f` bars, `f` the smallest power of two from 8 with `f / 2` beats 12 px or more | none                             | every `f / 2` beats   |

Audacity caps `f` (`MAX_BEATS_ZOOM_OUT`); ours stops doubling at `2^1023` and a
`p` that is not a finite number above 0 gives an empty ruler (a copy without the
cap does not end at `p` = 0 or NaN, run by the review).

**Decided (maintainer, 2026-12-05): ticks restart at every bar line, as
`computeMusicalTicks` does now; the groups are counted from each bar line and
from the first bar of each meter segment.** Audacity has one meter and steps
from time 0, so in 5/4 at 6 to 12 px a beat the bars at beats 5 and 15 get no
tick; we support meter changes, and the ruler matches `snapTickToGrid` and
transport's `quantizeTick`. Thresholds apply per segment, from that segment's
`p`.

**Decided (maintainer, 2026-12-06): an empty meter list draws 4/4 from tick
0**, the meter `ticksToBarBeat` and `snapTickToGrid` already assume for it (the
old code drew nothing).

**Labels never overlap, and whether a label is drawn depends only on that
label and the zoom.** A label's width is estimated from its own text: a character width times its length, plus 8 px of space. **Decided (maintainer, 2026-12-05): the character width follows the real font size**, so enlarged text (a larger default font size, a minimum font size, text-only zoom; WCAG 1.4.4 asks for 200 %) thins the labels by the same rules instead of letting them collide: minor labels drop where they no longer fit and major labels space out. Each editor reads its label font size once per render (the root font size times the label's `rem`: 0.7 in `<daw-ruler>`, 0.75 in `SmartScale`) and passes `labelCharWidth = 0.625 × font size` (7 px at the default 11.2 px); an app drawing its own labels through `renderTick` can pass `labelCharWidth` to `SmartScale`. Browser zoom scales text and ticks together and changes nothing.

- **Major labels** (bars, or every `4f` bars in the bar-line-only case, where `k` counts those majors; major time ticks) are drawn on every `k`-th major,
  counted from the segment's first bar or from time 0, `k` the smallest power of
  two for which `k` major gaps are at least the label's own width, and for bars
  at least 48 px (the 4/4 spacing the tiers give at 12 px a beat; bar labels
  `numerator × p` apart fall to 24 px in 2/4 and 12 px in 1/4 otherwise). Major label widths never shrink along a segment (beat labels can: `3.10` to `4.1` in 12/8, which the minor rule below does not rely on) (more bar or hour digits further right), so `k`
  never shrinks, and a drawn label's next drawn neighbour is at least its own
  `k` gaps away.
- **Minor labels** (beats; minor time ticks) are drawn only when their own text
  and the text of the labelled tick before them each fit in one minor gap; the
  tick stays either way. A major label is never skipped in favour of a minor. Decided (maintainer, 2026-12-05): a minor time label that does not fit is left out, rather than switching to a coarser row, so tick spacing and the snap step never depend on label text; at the review's estimate this drops the minor labels past 1:00:00 of a 2 h timeline at the 0.01 s row (`1:00:00.01`, 78 px by the estimate, 76 px apart; at the 0.1 s row `1:00:00.1` is 71 px and still fits its 72 px gap), and on longer timelines at the 1 s, 1 min and 1 h rows.
- Neither depends on where a range starts or on the timeline's length: a walk
  that drops labels relative to the last one drawn gives different labels per
  chunk, and a `k` taken from the end time thins the whole ruler for a far end
  (both run by the review). The React chunk function's identity does not
  depend on the duration.
- At a meter change the new segment's first bar always keeps its label
  (decided, maintainer, 2026-12-05). The old segment's last drawn label, bar or beat (a segment can end off the beat grid in a hand-built meter map), is dropped when it starts less than 48 px, or its own width, before that bar,
  tested against each next segment unconditionally; in a run of short segments
  this can drop a segment's only label. Both are known from the meter entries,
  so every chunk draws the same. Only one label per segment can be dropped: the one before it is a drawn neighbour under the rules above (`k` majors back, or one minor gap for a beat label), at least 48 px and its own width away.
- `formatRulerTime` prints hours as the exact integer of the double
  (`BigInt(Math.floor(hours))`), never in exponent notation; at 1e300 s a label
  is about 297 digits and `k` grows to fit.

This fixes the overlap in `<daw-ruler>` today: run against core's dist, labels
9.6 px apart at 400 ticks per pixel (960 ppqn, 4/4) and 8 px at 960.

**Pixels: each editor passes its clip rule as `pixelOf`.** dawcore's clips and
annotations in beats mode sit at `Math.round(tick / ticksPerPixel)`
(`daw-editor.ts:5284`, `annotation-controller.ts:261`); its ruler and grid draw
at the fractional `tick / ticksPerPixel` today, so its ticks move by up to half a
pixel. React passes `tick => Math.floor(ticksToSamples(tick, bpm, sampleRate) /
samplesPerPixel)`, its clip rule, with `ticksPerPixel = samplesPerPixel * bpm *
PPQN / (60 * sampleRate)`, `meterEntries: [{ tick: 0, numerator, denominator }]`
and core's `PPQN` (192). Core turns the pixel range into a tick range padded by
one pixel's worth of ticks on each side and keeps a tick when `startPixel <=
pixelOf(tick) < endPixel` (half-open). Without the padding, per-chunk calls with
`Math.round` lost 38 of 77,340 ticks (run by the review); today's filter is
inclusive at both ends and returns a tick on a chunk boundary in both chunks,
which would give duplicate React keys. dawcore's selection and playhead stay
fractional (`daw-editor.ts:1588`, `5572`), so they can sit half a pixel off a
rounded tick; unchanged by this PR.

**Decided (maintainer, 2026-12-05): below 12 px a beat (the two coarsest
tiers), a group step that divides the bar is kept, and otherwise ticks fall on
bar lines only.** The rows "6 to 12" and "under 6" above are Audacity's; ours
apply them per meter segment as follows:

- The group is the minorMinor step (2 beats, or `f / 2` beats). It is kept when
  it divides the bar or is a whole number of bars (Audacity's 8-beat step in
  4/4 under 3 px a beat is two bars), with the row's minor and major as in the
  table; a minor or major step that is neither is not drawn as that tier (in
  6/8 at 6 to 12 px a beat the 4-beat minor ticks are minorMinor ticks). In 4/4
  the result is Audacity's.
- Otherwise (3/4, 5/4, 7/8; 1/4 and 2/4 keep their group, a whole number of bars) ticks fall on every `f`-th bar line counted
  from the segment's first bar, `f` the smallest power of two keeping them 12 px
  or more apart; each is a minorMinor tick, every fourth (`4f` bars) a major
  tick, labelled by the 48 px rule; no minor tier.
- Inside a segment every gap is 12 px or more (run by the review over numerators
  1 to 12 and 0.001 to 12 px a beat: smallest 12.08 px). A segment shorter than
  `f` bars draws its first bar line only. At a meter change both ticks stay, even when the old segment's last tick is under 12 px before the new segment's first (0.9 px in 3/4 at 0.3 px a beat after a one-bar segment): two lines that close read as one, and the work bound counts one extra tick per meter entry in view.
- `f` stops at `2^1023`; a gap still under 12 px there gives an empty ruler. The
  review had shown that restarting a 2- or 4-beat group at each bar puts bars
  6.5 px apart in 3/4 at 6.5 px a beat and 0.01 px apart in 1/4 at 0.01 px.

### `<daw-grid>` follows the ruler

**Decided (maintainer, 2026-12-05): the grid draws as Audacity 4's does**
(`gridlines.cpp`; read, not run): a line at every ruler tick, subdivisions
included, the major lines stronger; in beats mode a stripe on every other beat,
as decided below. Today's grid draws bars and beats only and stripes alternate
bars (`daw-grid.ts:135-170`), which the new tiers break. `--daw-grid-major-line`
and `--daw-grid-minor-line` stay; `--daw-grid-bar-highlight` colours beat
stripes now and is renamed `--daw-grid-highlight`. The grid widens its range to
the previous even beat of the segment the range starts in, so a stripe that
starts off screen is drawn, and clips a stripe at its segment's end. A segment
with an odd number of beats ends on a striped beat and the next starts with
one, so two striped beats touch at that change.

**Decided (maintainer, 2026-12-05): stripes on every other beat (the time
signature's beat), alternating straight through each meter segment and starting
again at a meter change, shown from 12 to 512 px a beat** (Audacity's range in
x/4, `gridlines.cpp:108-110`, where its unit is the quarter note and its parity
runs from time 0). Same as Audacity in 4/4; in 3/4 consecutive bars start on a
striped and an unstriped beat, and the alternation never breaks.

## Drawing

**Decided (maintainer, 2026-12-05): as Audacity 4 draws, with every tier's
colour a variable whose default is the base colour at an opacity, so a page can
set solid colours for sharper contrast.** From `timelineruler.cpp:9-16, 79, 165-169`:

- Ticks from the bottom: major full height, minor a quarter, minorMinor an
  eighth; a one-pixel line across the middle of the ruler.
- Labels 2 px right of their tick, in the upper half; a major label bold.
- Labels stay DOM elements in both editors (spans in `<daw-ruler>`, React
  elements in `SmartScale`), so a label is not clipped at a chunk's edge; each
  label belongs to its tick's chunk.

| Tier                                       | dawcore                         | React                 | Default                  |
| ------------------------------------------ | ------------------------------- | --------------------- | ------------------------ |
| major ticks, the middle line, major labels | `--daw-ruler-color` (exists)    | `timeColor` (exists)  | as now                   |
| minor and minorMinor ticks                 | `--daw-ruler-minor-tick-color`  | `timeMinorTickColor`  | the major colour at 60 % |
| minor labels                               | `--daw-ruler-minor-label-color` | `timeMinorLabelColor` | the major colour at 75 % |

The React keys are optional in `WaveformTheme`, with the fallback in the
component. Audacity draws minor ticks in its text colour at 50 %. Composited by
script against each default background (recomputed by the review): at 50 %
dawcore's `#c49a6c` on `#0f0f1a` is 2.71:1, under the 3:1 of WCAG 1.4.11; at
60 %, 3.36 (dawcore), 4.47 (React dark), 5.74 (React light); minor labels at
75 %, 4.62, 6.32, 10.37, over 4.5:1 (1.4.3). 4.62 for text at 0.7rem leaves
little margin: the PR measures the rendered pixels (skill `accessibility`).
**Forced colours:** a canvas keeps its colours, so with `forced-colors: active`
both editors draw every tier and the middle line in `CanvasText`, solid, and
React's minor labels are not faded; both rulers redraw when forced colours turn
on or off. Run in Chromium (Task 10): a canvas `fillStyle` of `CanvasText`
resolves to the forced palette, and every tier measures 21:1; without the
branch, dawcore's ticks kept #c49a6c on the forced white (2.57:1 major, 1.7:1
minor). `<daw-grid>` and the waveforms keep their own colours in forced colours
(outside this PR).

## Each editor

**React (ui-components):** `SmartScale` builds a function of the chunk index
that returns that chunk's ticks and labels (core, with the chunk's range).
**Decided (maintainer, 2026-12-05): `TimeScale` takes the width and that
function** instead of `PrecomputedTickData` for the whole timeline. Its
identity changes only when the drawing changes: zoom, sample rate, height, bpm,
meter, scale mode, and the three colours, which also enter #699's draw-version
stamp. A chunk already on screen is not redrawn when the visible set changes
(`canvasDrawVersionStamping.test.tsx`). `renderTick` is called for the labels of
the visible chunks, on each render of the scale, which now includes a change of
the visible set.

**dawcore:** the editor passes `.visibleStart` / `.visibleEnd` to `<daw-ruler>`
as to `<daw-grid>`; `<daw-ruler>` renders only the visible chunks (#490) and
computes each one's ticks. `<daw-grid>` computes ticks for the visible range,
not `[0, length]`.

**Before the visible range is known.** **Decided (maintainer, 2026-12-05): the
first 2.5 window widths from pixel 0** (`initialVisibleRange`), in both editors:

- dawcore: `ViewportController`'s defaults, and the `visibleStart` /
  `visibleEnd` defaults of `<daw-waveform>`, `<daw-piano-roll>`, `<daw-grid>` and
  `<daw-ruler>` used outside an editor. `daw-editor.ts:2494` tests
  `Number.isFinite(vs)` to mean "the scroll container is not attached yet"; it
  gets an `attached` flag from the controller instead, so the spectrogram is
  not given a guessed viewport.
- React: `useVisibleChunkIndices` with no `ScrollViewportProvider` above, and
  `spectrogram-helpers.ts:120`'s `null` viewport. A hand-built view with no
  provider then never draws past 2.5 window widths: an upgrade entry (the
  provider is documented in `llm-reference.md` only).
- Tests (run by the review, defaults patched): 1 of 2,435 in dawcore
  (`daw-grid.test.ts:54`, a defaults assertion) and 1 of 316 in ui-components
  ("returns all chunks when no ScrollViewportProvider with originX") assert the
  old default.

## Who owns what (skill `state-ownership`)

| Value                  | Owner                                           | Readers                                              | Second copy?                               |
| ---------------------- | ----------------------------------------------- | ---------------------------------------------------- | ------------------------------------------ |
| Visible range, React   | `ViewportStore` (`ScrollViewportProvider`)      | channels, `TimeScale`, `SmartScale` (new)            | no                                         |
| Visible range, dawcore | the editor's `ViewportController`               | waveform, piano roll, grid, ruler (new), spectrogram | no: passed down as properties              |
| Ticks                  | none: computed from zoom, rate, meter and range | the drawing                                          | `getCachedMusicalTicks` is a one-way cache |

No new state.

## Public changes

| Change                                                                                                                                                                                                                                                                                        | Package                | Bump                        | Entry                                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `getScaleInfo` removed (the time table moves to core as `timeRulerSteps`, in seconds)                                                                                                                                                                                                         | ui-components          | major                       | React guide; `custom-drag-setup.md`, `llm-reference.md`, `packages/ui-components/CLAUDE.md`, browser `notes/clip-drag-and-snap.md` |
| `getVisibleChunkIndices`, `calculateViewportBounds`, `shouldUpdateViewport` move to core                                                                                                                                                                                                      | engine                 | major                       | React guide (engine is used under React); `engine/README.md`, `website/docs/framework-agnostic/engine.md`                          |
| New: `timeRulerSteps`, `computeTimeTicks`, `formatRulerTime`, `beatRulerSteps`, `visibleChunkRange`, `getVisibleChunkIndices`, `initialVisibleRange`, the viewport constants                                                                                                                  | core                   | major (with the next row)   | `llm-reference.md`, `llms.txt`                                                                                                     |
| `computeMusicalTicks`: new tiers and labels, `pixelOf`; `MusicalTickData`'s `zoomLevel` and `coarseQuarterNoteStep`, the `ZoomLevel` type and `MIN_PIXELS_PER_UNIT` removed (only core reads the first three; `daw-grid.ts` reads `MIN_PIXELS_PER_UNIT` for the stripes the rewrite replaces) | core                   | major                       | `llm-reference.md`, `packages/core/CLAUDE.md`; dawcore README "Upgrading"                                                          |
| `TimeScale`'s `tickData` becomes the width plus a function of the chunk index                                                                                                                                                                                                                 | ui-components          | major                       | React guide; `TimeScale.stories.tsx` (outside typecheck)                                                                           |
| A view with no `ScrollViewportProvider` draws the first 2.5 window widths only                                                                                                                                                                                                                | ui-components          | major                       | React guide                                                                                                                        |
| Both rulers: the new ticks, labels (`h:mm:ss`, fractions, minor labels) and drawing                                                                                                                                                                                                           | ui-components, dawcore | major / patch               | React guide, dawcore README "Upgrading"                                                                                            |
| React's timescale snap: the ruler's smallest drawn step, snapped exactly through the tick index (no rounded grid that drifts at 44.1 kHz) | browser | major | React guide |
| **Decided (maintainer, 2026-12-06):** `SnapToGridModifier` takes `{ snap: (samplePosition) => number, samplesPerPixel }`; its `mode`, `gridSamples` and beats options are removed | browser | major | React guide; `custom-drag-setup.md`, `llm-reference.md`, browser `notes/clip-drag-and-snap.md` |
| **Decided (maintainer, 2026-12-06):** one `snap?: boolean \| SnapFunction` option on `ClipInteractionOptions`, forwarded by `ClipInteractionProvider` and inherited like `touchOptimized`; `true` = built-in, a function = the app's own snap for moves and trims, `false` = none; `SnapFunction` exported | browser | major (the provider's `snap` is now inherited) | React guide; `llm-reference.md`, `custom-drag-setup.md`, clip interaction docs |
| New: `snapSampleToStep(samplePos, step, sampleRate)` and `snapSampleToBeats(samplePos, { snapTo, bpm, sampleRate, meterEntries, ppqn? })`, the built-in snaps (return the input for unusable numbers, `+0` never `-0`) | core | major (with the rows above) | `llm-reference.md`, `llms.txt`, `packages/core/CLAUDE.md`, core README |
| New colours: `--daw-ruler-minor-tick-color`, `--daw-ruler-minor-label-color`; `timeMinorTickColor`, `timeMinorLabelColor`                                                                                                                                                                     | dawcore, ui-components | patch / minor               | `COMPONENTS.md`, theming guide, `llm-reference.md`                                                                                 |
| `--daw-grid-bar-highlight` renamed `--daw-grid-highlight`; grid draws every tick, stripes per beat                                                                                                                                                                                            | dawcore                | patch                       | dawcore README "Upgrading"; a new line in `COMPONENTS.md` (documented only in `daw-grid.ts` today)                                 |
| `spectrogram-helpers.ts`: a `null` viewport uses `initialVisibleRange`; the 1.5 comes from core                                                                                                                                                                                               | spectrogram            | patch                       | changeset; `packages/spectrogram/CLAUDE.md` (the 1.5x rule)                                                                        |
| dawcore beats ticks at its clips' `Math.round` pixel                                                                                                                                                                                                                                          | dawcore                | patch                       | dawcore README "Upgrading"                                                                                                         |
| An empty meter list draws 4/4 (it drew nothing)                                                                                                                                                                                                                                               | core                   | major (with the rows above) | React guide, dawcore README "Upgrading"                                                                                            |
| `<daw-spectrogram>`'s unread `visibleStart` / `visibleEnd` removed; `<daw-waveform>`, `<daw-piano-roll>`, `<daw-grid>` default to the initial range, not ±Infinity                                                                                                                            | dawcore                | patch                       | dawcore README "Upgrading"                                                                                                         |
| `<daw-ruler>` takes `visibleStart` / `visibleEnd` and draws only visible chunks                                                                                                                                                                                                               | dawcore                | patch                       | `COMPONENTS.md`, `packages/dawcore/CLAUDE.md` (`smart-scale.ts` line), `notes/tracks-and-loading.md`                               |
| A timeline of any length draws its ruler; 1e300 s returns                                                                                                                                                                                                                                     | both                   | —                           | changesets                                                                                                                         |

Also: `PROJECT_STRUCTURE.md` (the tick and viewport code moves to core),
`website/docs/llm-reference.md` and `website/static/llms.txt` for every core
export, and a grep of `.changeset/` for the removed names. Bumps are counted from
`main` (v17): `getScaleInfo`, `getVisibleChunkIndices`, `computeMusicalTicks`'s
fields and `TimeScale`'s prop all exist there.

## Tests

- Ported from #1132: the `1e300` cases (default zoom and one pixel wide) in both
  editors, and the 10 hour timeline at the finest step (its expected labels
  rewritten for the new table).
- New in core: the 28 h file at 600 samples per pixel draws; beats at 1e300 s
  returns; a chunk range at a 1e300 px width returns; a start index past 2^53
  returns; `p` of 0, NaN and Infinity give an empty ruler; the rational pixels
  against BigInt; every tier row in 4/4, 3/4, 5/4, 6/8 and 7/8, bars restarting
  per meter segment; no two labels closer than 48 px over a sweep of zooms and
  numerators 1 to 7; per-chunk ticks equal to one whole-range call (no tick lost
  or doubled) for both `pixelOf` rules; the corrected labels (2.5 s, 150 s, the
  day row).
- Each editor: one test through its surface (React `SmartScale`, `<daw-ruler>`),
  `TimeScale`'s stamp, the grid's stripes and lines, the new defaults.
- Accessibility: rendered contrast of each tier in both editors and both React
  themes, forced colours.
- Each new guard mutation-checked (skill `mutation-testing`).
