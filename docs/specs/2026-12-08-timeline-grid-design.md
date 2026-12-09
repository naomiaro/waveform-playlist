# Timeline grid in both editors: design

## Intent

The React editor has no grid. `<daw-editor>` draws one (`<daw-grid>`), but only in beats mode and always on. The two editors must behave the same (root `CLAUDE.md`), so React needs a grid. The maintainer also wants a grid in time mode, as a reference DAW has, and wants the grid to be an option, in both modes and both editors, in each editor's own composition style.

The reference DAW, read in its source (read, not run): the grid is the first item of the tracks area and the clips are drawn above it, so clips are solid over the grid. It draws a line at every ruler tick (major and minor colours) in both ruler modes, and the every-other-beat stripes (white at 2 %) in beats mode only. A selected track's row is tinted over the grid.

## Goals

- One grid behaviour, both editors: off unless the page or app asks for it; when on, lines at the ruler's ticks in time mode and in beats mode, stripes on every other beat in beats mode only.
- Clips are solid over the grid. The grid shows in the empty part of each track row.
- The lines fall on the ruler's ticks in each editor: the grid and its ruler never disagree.
- A selected row is tinted over the grid by default, and the page or app can turn that tint off.
- Themeable in both editors, readable in every default theme; forced colours handled as `<daw-grid>` does now.

## Non-goals

- Per-clip colours. Planned for later; this design must not block them. With solid clips over the grid, a clip colour is only a different fill of the clip body.
- A grid drawn across the clips.
- A grid under the MediaElement player (React's `MediaElementWaveformRoot`, dawcore's `<daw-player>`): its one clip fills the row, so a grid there could never be seen.
- Variable meter or tempo in React (its beats ruler has one meter and one tempo; the grid follows the ruler).
- Snapping changes.

## Anti-goals

- The grid and its ruler drawing ticks at different pixels.
- A grid that hides clips, the selection, the playhead or annotation boxes, or catches pointer events.
- Two copies of a grid rule (stripe ranges, forced-colours look, what "grid drawn" means) in two packages.
- A default composition or default element that changes look for an existing app without it asking.

## Approaches considered

- **a. An option per editor in each editor's composition style (chosen by the maintainer).** dawcore: a boolean attribute on `<daw-editor>`, like `timescale` and `clip-headers`. React: a part inside `<WaveformTracks>`, like `<WaveformClipHeaders />`. This is how each editor already says "this piece exists".
- **b. Drawn automatically whenever the ruler is drawn.** Rejected: the maintainer wants it optional, and in React it breaks the rule that a part's presence decides whether it is drawn.
- **c. Lines drawn over the clips.** Rejected: differs from dawcore and the reference DAW, and fights per-clip colours later.

For the selected row (maintainer's choice): tint over the grid by default, with a colour value per editor that turns it off when set to `transparent`.

## Behaviour (both editors)

| Mode                                                                                                           | Grid off (default)         | Grid on                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Time                                                                                                           | no grid; rows as on `main` | a line at every time-ruler tick, full height of the rows: major ticks in the major colour, minor and minorMinor in the minor colour; no stripes |
| Beats, with a tempo                                                                                            | no grid; rows as on `main` | a line at every beats-ruler tick, and a stripe on every other beat where a beat is from 12 px to under 512 px (as `<daw-grid>` on `dev`)        |
| Beats, no tempo (React: `hasTempo` false; dawcore always has a tempo, its setters refuse a bad `bpm` or meter) | no grid                    | nothing drawn, and the rows keep their own background (see "grid drawn")                                                                        |

- **"Grid drawn"** means: the option is on, the mode is time, or the mode is beats with a tempo. Row transparency and the selected-row tint follow "grid drawn", never the option alone and never an attribute selector. The rule lives in core as one function (`isGridDrawn({ scaleMode, hasTempo })` or similar; the builder names it) both editors call.
- **Ticks.** Each editor's grid takes its ticks from the same function and parameters as its own ruler, so the lines fall on the ruler's ticks: dawcore's `<daw-ruler>` (beats: `getCachedMusicalTicks` with `ticksPerPixel`, rounding `tick / ticksPerPixel`; time: `computeTimeTicks`), React's `SmartScale` (beats: `computeMusicalTicks` with its `pixelOf`, flooring `ticksToSamples(tick) / samplesPerPixel`; time: `computeTimeTicks`). The two editors' pixel rules differ in beats mode, as their rulers already do; this design keeps each one. Label width only spaces labels, it does not move or retype ticks (core `timeRuler.ts`, `beatRuler.ts`): React's grid does not depend on `<WaveformTimescale labelCharWidth>`; dawcore passes `labelCharWidth()` only so the grid and the ruler share one cache entry. A grid with no ruler drawn computes the ticks the ruler would have.
- **Width.** The grid is as wide as its ruler's width: dawcore's `<daw-ruler>` width in time mode (`_computeWidth`, the `Math.ceil` of the larger of duration and drawn width), its `totalWidth` in beats mode; React's timeline width (`tracksFullWidth`).
- **Height and vertical place.** The grid covers the track rows only: not the annotation lane, not the timescale. With no tracks it covers the empty tracks area at its height, as dawcore's beats grid does on `dev` (`_emptyGridHeight`); dawcore's `rendersOnHeightChange` then follows "grid drawn" in both modes, not only beats. **Empty tracks area (maintainer: both editors draw the empty grid):** core gets `DEFAULT_EMPTY_TRACKS_HEIGHT = 200` (in `drawnSizes.ts`). dawcore's `.scroll-area` `min-height: var(--daw-min-height, …)` fallback and its `UNRENDERED_SCROLL_AREA_HEIGHT` read it (values unchanged). React's tracks part with no rows is `emptyTracksHeight` pixels tall, a new `<WaveformViewOptions emptyTracksHeight>` (default core's constant, whole pixels from 0 to `MAX_PIXELS` read with core's `drawnPixels` rules as the other view sizes, 0 allowed for no empty area), always, grid or not, as dawcore's min height applies always: a layout change for every empty React view (no tracks) in this release, with an upgrade entry. The React empty grid is that tall. (React's tracks part excludes the annotation lane, dawcore's scroll area includes it; the empty grid in dawcore subtracts the lanes, so both empty grids end up about the same size.)
- **Rows.** While the grid is drawn, each track row's own background is transparent, for every kind (audio, MIDI, spectrogram); the clip body keeps its solid fill. With the grid not drawn, rows look as they do on `main`. A clip whose audio is still loading has a dimmed body in both editors, so the grid shows faintly through it; that stays.
- **Selected row.** While the grid is drawn, a selected row's background is the selected-row grid tint (dawcore: the CSS custom property `--daw-grid-selected-row-background`, with its default in the rule's `var()` fallback; React: the theme key `gridSelectedTrackBackground` in `wfpl-theme.ts`, set in both default themes), drawn over the grid and under the clips. Default: see-through (values below). `transparent` gives the clips-only look dawcore has on `dev`. The clips keep showing selection as they do now (dawcore's inset tint on `.clip-container`, React's `selectedWaveOutlineColor` and clip header colour), so an empty selected track is the one case the tint alone shows.
- **Layer and semantics.** The grid has `pointer-events: none` and sits under the rows, clips, overlays and playhead, over the tracks area's background. It is decorative: `aria-hidden` in React, no role or text in dawcore (the ruler carries the information).
- **Line width.** 1 CSS pixel in both editors, with no setting (maintainer): the colours control how strong the grid looks.
- **Forced colours.** Every line in core's `FORCED_SYSTEM_COLORS.gridLine` (`GrayText`), major solid, minor dashed, no stripes, as `<daw-grid>` does on `dev` (#1140), in both modes. The selected-row tint is a background, so the browser forces it like any background (no opt-out).
- **Canvases.** Chunked at `MAX_CANVAS_WIDTH`, only visible chunks mounted, exact device pixel ratio (`canvasPixels`, `scaleToCanvas`), as every other canvas in both editors.

## Core

- `stripeRanges` and its types move from `packages/dawcore/src/utils/grid-stripes.ts` to core as `beatStripeRanges`, `BeatStripeRange`, `BeatStripeRangeParams`, with their tests. It keeps its `pixelOf` parameter: dawcore passes none (the default rounding), React passes the same `pixelOf` as its ruler, and the 12 px to 512 px window is measured with each editor's `ticksPerPixel` (React's derived as `SmartScale` derives it).
- The forced-colours minor dash (`[3, 3]`, `FORCED_MINOR_DASH` in `daw-grid.ts`) moves to core beside `FORCED_SYSTEM_COLORS` as `FORCED_GRID_MINOR_DASH`.
- The "grid drawn" rule (above).
- The comment on `FORCED_SYSTEM_COLORS.gridLine` (`forcedColors.ts`, copied into `llm-reference.md`) says "the beats grid"; it becomes "the grid, both modes".
- Names checked free across `packages`, `website`, `examples` (review): `beatStripeRanges`, `BeatStripeRange`, `BeatStripeRangeParams`, `FORCED_GRID_MINOR_DASH`. `stripeRanges` is not exported from dawcore, so the move removes no public name.

## dawcore

- **`grid` on `<daw-editor>`**: boolean attribute and property, default `false`, no reflect (a boolean attribute is the declaration; the property set from code writes no attribute). Answers to the attribute checklist in `packages/dawcore/CLAUDE.md`: (1) the attribute holds the page's declaration; (2) the property returns the declared value in every state (pending, live and detached have no meaning for a view option; it is not arrangement data); (3) never written back; (4) no event, a set re-renders; (5) a value set before the element is defined is replayed by Lit's upgrade; (6) no reflect, so no default is written to the markup; (7) the editor draws it itself, a change re-renders; (8) not a number. `<daw-grid>` is rendered while "grid drawn" holds.
- **Row transparency** becomes a class set at render on a shadow element (for example `.timeline.grid-drawn`), replacing `:host([scale-mode='beats']) .track-row` and the two clip-container rules beside it. This also fixes a bug on `dev` (read, not run): those rules follow the `scale-mode` attribute, and `beats-grid.html` sets `editor.scaleMode` from code while the attribute stays `"beats"`, so rows stay transparent in time mode and opaque over a grid when beats is set from code. Reported in the PR text.
- **Selected row**: `.timeline.grid-drawn .track-row.selected { background: var(--daw-grid-selected-row-background, rgba(99, 199, 95, 0.08)) }`, the selection green dawcore's rows use on `main` (already see-through); the clip-container inset tint stays.
- **`<daw-grid>` (public, exported as `DawGridElement`, documented for standalone use in the README)** gains `scaleMode` (`'temporal' | 'beats'`, default `'temporal'`, as `<daw-ruler>`), `samplesPerPixel` and `sampleRate` (defaults and names as `<daw-ruler>`: `DEFAULT_SAMPLES_PER_PIXEL`, `DEFAULT_SAMPLE_RATE`), and `duration` if it computes the time-mode width as the ruler does (or takes the width from the editor as `length` does now; the builder picks one and documents it). Same `attribute: false` style as today. A standalone `<daw-grid>` that relied on drawing beats must now set `scaleMode = 'beats'`: an upgrade entry.
- **Behaviour change for pages (count from `main`):** on `main` a page with `scale-mode="beats"` gets a grid with bar stripes and `--daw-grid-bar-highlight`; on `dev` the stripes are per beat and the property is `--daw-grid-highlight`; after this change it gets no grid until it adds `grid`. The README "Upgrading" entry says all three. Every example page in beats mode adds `grid`: `examples/dawcore-native/beats-grid.html`, `beat-map-grid.html`, `examples/dawcore-tone/beats-grid.html`, and any other found by grep.
- CSS custom properties: `--daw-grid-highlight`, `--daw-grid-major-line`, `--daw-grid-minor-line` unchanged; new `--daw-grid-selected-row-background`.

## React

- **New part `<WaveformGrid />`** in `@waveform-playlist/browser`, a child of `<WaveformTracks>`, like `<WaveformClipHeaders />` (found by `scanTracksParts`; `TracksMarkers` gains a `grid` flag). It is drawn inside the tracks part's layout, so it covers the rows wherever the app put `<WaveformTracks>` and never the annotation lane. No props.
- **Misplaced:** a `<WaveformGrid />` directly under a root, wrapped in another component, or under `MediaElementWaveformRoot` draws nothing and gives the development warning the other misplaced parts give (`warnMisplacedPart`, guarded as root `CLAUDE.md` requires).
- **Mode:** as `SmartScale`: time without a `BeatsAndBarsProvider` or with `scaleMode="temporal"`, beats with `scaleMode="beats"`.
- **Ready-made compositions:** none include it (`<Waveform />`, `<WaveformEditor />`, `<MediaElementWaveform />` unchanged), so no existing view changes and a plain React editor has no grid, as a plain `<daw-editor>` has none. An app that wants the grid composes its view (`composing-the-view.md` shows the `<WaveformEditor />` composition with `<WaveformGrid />` added).
- **Drawing:** a canvas component `SmartGrid` in `@waveform-playlist/ui-components`, beside `SmartScale` and `TimeScale`, exported as `SmartScale` is. It reads `WaveformViewInfoContext` and `useBeatsAndBars()` as `SmartScale` does, and takes props `durationMs` (as `SmartScale`) and `height` (pixels). The tick computation `SmartScale` does inline (its `chunkTicks` memo) moves into one internal hook both call, so the grid's ticks and the ruler's are one computation. Draw-version stamping as `TimeScale` (the ticks function's identity, the stripes, the height, the width, the colours, the forced-colours flag).
- **Rows:** while the grid is drawn, `TrackRows` passes a transparent row background, for audio and MIDI rows alike (MIDI rows lose `pianoRollBackgroundColor` behind their clips; the piano-roll clip keeps its own). The frame background (`tracksBackgroundColor`, else `waveOutlineColor`) shows under the grid.
- **Selected row:** ui-components' `Track` gains an optional prop `selectedBackgroundColor` (public API, minor): when given, a selected row uses it instead of `theme.selectedTrackBackground`. `TrackRows` passes `theme.gridSelectedTrackBackground` while the grid is drawn. The value lives in `wfpl-theme.ts` (maintainer): a see-through colour in `defaultTheme` and in `darkTheme`, chosen against each theme's background behind the grid (white, amber), so the standard components get it from the theme like every other colour. An app theme that sets `transparent` turns the tint off. A theme object that lacks the key (an app's complete theme typed against the old interface) falls back to the default theme's value in the component, as the other optional keys do.
- **Theme keys**, optional in `WaveformTheme` (a required key would break consumers' complete themes): `gridMajorLineColor`, `gridMinorLineColor`, `gridHighlightColor`, `gridSelectedTrackBackground`, all four set in `defaultTheme` and `darkTheme` in `wfpl-theme.ts`, and a fallback to the default theme's value in the component for a theme without them. The values are chosen against the real background behind the grid: white (`#ffffff`) in the light theme, amber (`#c49a6c`, `darkTheme.waveOutlineColor`) in the dark theme, so dark lines in both (dawcore's white-on-navy values are not reused). In the default inverted draw mode the clip body has the same colour as the gaps, so the grid's end at a clip's edge is the only sign of the edge without clip headers; check this case in the screenshots. A rendered screenshot of both themes, with clips, gaps, a selected empty track and a MIDI track, goes to the maintainer before the first review.
- **Names checked free (review):** `WaveformGrid`, `SmartGrid` and the theme keys have no hit in `packages`, `website`, `examples`. `oneOwnerPerExport.test.ts` runs on the build.

## Versions and changesets

- `@waveform-playlist/core`: minor (new exports).
- `@waveform-playlist/ui-components`: minor (`SmartGrid`, `Track`'s new optional prop, optional theme keys).
- `@waveform-playlist/browser`: minor (`WaveformGrid`, `emptyTracksHeight`; `TracksMarkers` is internal).
- `@dawcore/components`: patch (zerover), with the behaviour change in the changeset text.
- Pending changesets that describe an always-on beats grid are corrected (grep `.changeset/` for `daw-grid`, "beats grid", "grid"): at least `viewport-bounded-rulers-dawcore.md`, `forced-colors-dawcore.md`, `forced-colors-core.md`. Those already versioned by `@next` (`.changeset/pre.json`) get a line in a new changeset as well.
- React upgrade entry: an empty view (no tracks) now has an empty tracks area `emptyTracksHeight` tall (200 px by default); `<WaveformViewOptions emptyTracksHeight={0}>` gives the old look. Nothing else changes unless the app adds the part.

## Docs (decided before review)

- React: `website/docs/react/guides/composing-the-view.md` (the part, and the `<WaveformEditor />` composition with the grid), `theming.md` (the four keys), `beats-and-bars.md` (the grid in beats mode, and that it works in time mode too), `website/docs/llm-reference.md` (part, `SmartGrid` props, `Track` prop, keys), `website/static/llms.txt`, the API pages that list the parts, the JSDoc in `Waveform.tsx` that lists what each composition holds, `packages/browser/notes/view-parts.md`, `packages/ui-components/CLAUDE.md` (the Timescale section gains the grid) and `packages/ui-components/README.md`, a Storybook story for `SmartGrid`.
- dawcore: `packages/dawcore/COMPONENTS.md` (`grid`, `<daw-grid>`'s new properties, the new custom property), `packages/dawcore/README.md` (attribute table, theming list, the standalone `<daw-grid>` section, "Upgrading"), `packages/dawcore/CLAUDE.md` (CSS theming list) and `notes/tempo-and-midi.md` ("Beats & Bars Grid Mode" becomes the grid in both modes), the attribute tables in `docs/specs/web-components-migration.md`.
- Core: README export table, `packages/core/CLAUDE.md`.
- `PROJECT_STRUCTURE.md` (its `<daw-grid>` and ruler lines).
- Examples: the React Beats & Bars example composes its view by hand (it renders `<WaveformEditor />` today, which takes no options) with a grid toggle, in both scale modes; the dawcore pages above add `grid`, and `beats-grid.html` gets a grid toggle. No new example page, so no new route in `e2e/areas.ts`.
- e2e: specs that query `daw-grid` (`e2e/forced-colors.spec.ts`, `e2e/dawcore-annotation-lane-height.spec.ts`) are updated for the attribute, and a spec covers the React part in both modes.

## Left to the builder

- Stacking (z-index or DOM order) so the grid is under the rows and over the tracks area's background, within the existing scale (clips 10, fades 50, selection 60, playhead 100), in both editors.
- The exact light and dark grid colours and selected-row tints in `wfpl-theme.ts`, within the screenshot check above.
- The name of the core "grid drawn" function.
- Tests: core tests for the moved and new functions; per editor, tests through its own surface (option on and off, time and beats mode, no tempo, empty editor, forced colours, rows transparent only while drawn, the selected-row tint and `transparent`, the misplaced-part warning, draw-version stamping), and a test that each grid's tick pixels equal its ruler's.
