# One musical time, real beats, and two axes

A working document: it is removed from the branch before the pull request merges.

## Rulings (maintainer, 2026-12-26)

These decide the choices that the two parts below still put as questions.

- Clips, selections and timeline clicks snap to the engine's real beats, and the ruler and the grid draw the real tempo, in both editors.
- **The tempo is set with the tracks, on the arrangement.** `BeatsAndBarsProvider` loses `bpm` and `timeSignature`; `MediaElementProvider` gets `musicalTime`.
- **`<daw-editor>` loses `secondsToTicks` and `ticksToSeconds`.**
- **The ruler has one step for the whole timeline,** from its typical tempo.
- **Both axes are offered, in both editors, before the next stable release.** Even time is the default.
- **Even bars are tree-shakeable** (a later ruling of the same day, see "Even bars only where they are asked for"). It replaces the string values in React.
- **`samplesPerPixel` is the only zoom.** With even bars it is the zoom at 120 bpm. `ticks-per-pixel` is removed.
- **Names:** `timelineAxis` / `timeline-axis` with `'time'` and `'beats'`, `useTimelineAxis()`, `createTimelineAxis`, `TimelineAxis`; `musicalTime` (the arrangement, its options, `MediaElementProvider`), `setMusicalTime()`, `onMusicalTimeChange` (adapter, optional), `tempoOf`; `TempoMap` moves to core, without a re-export from `@dawcore/transport`.
- **Four pull requests, in the order of part 2.** This branch is the first: one owner of tempo and meter.

## Strictly one owner: the design of the first pull request, second version

Status: **built** (with one difference, "Tone.js" below). It replaces "One place", "The engine hears" and choice 2's custom adapter below, and the way #1340 kept the lists of an adapter.

### Rulings (maintainer, 2026-12-26)

- Only the arrangement holds tempos and time signatures. The adapter is told what to play.
- `setTempo()`, `setMeter()`, `clearTempos()`, `clearMeters()` on a native transport that an engine uses are refused, with an error that names `arrangement.setMusicalTime()`.
- What a transport had before an engine takes it is replaced, with a warning when it had something else. A transport on its own works as before.
- Tone.js plays several tempos too. Tone's own transport tempo follows in a pull request of its own, right after this one.

### Who holds what

| State                              | Owner                                                            | Everyone else                                                                                                                                           |
| ---------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tempos and time signatures         | the arrangement: one value, with the ppqn each list was given in | `engine.setTempo()`, `editor.bpm`, `timeSignature`, `meterEntries` ask it. `getState().bpm` reads it. The adapter's `TempoMap` is what it was last told |
| Seconds to ticks and back          | computed from that value (core's `tempoOf`), once for each value | engine, both editors and the clips read this one conversion; no adapter is asked                                                                        |
| Whether an engine uses a transport | the transport, from what its adapter was last told               | nobody                                                                                                                                                  |

### How the engine tells the adapter

One call with the whole of it, never a tempo at a time: both lists, in ticks of the engine's ppqn.

1. `setMusicalTime()` checks the lists, then the limit of clip times.
2. The engine that plays tells its adapter. An adapter that throws stops here, and nothing has changed.
3. The arrangement stores the value, the loop and the clips go to their beats, and `'recompute'` is announced, as now.

A new engine tells its adapter in its constructor, before the tracks. That is also how the adapter learns that an engine uses it. The same call without a time says that the engine has let go: in `dispose()` (also with `keepAdapter`) and after a failed start.

### The refusal on the native transport

- Refused while an engine uses it: `setTempo`, `removeTempo`, `clearTempos`, `setMeter`, `removeMeter`, `clearMeters`, and `transport.musicalTime = …`. They throw before anything changes.
- The adapter reaches the transport's lists through a function of the package that the entry does not export.
- **No way around it on the transport (READ):** `tempoMap` is an immutable value, the meter map is private, and every adapter makes its own transport.
- **Two engines on one adapter:** the first one disposed must not unlock it under the second. The engine remembers which engine told an adapter last, and only that one lets go.
- **Between two engines** (a swap in `<daw-editor>`) the transport is on its own. A change made then is replaced with the warning by the next engine. What an engine left on it is not the app's, and is replaced without one.
- **What is left:** an app can call the engine's own entry on the adapter, as it can call `adapter.setTracks()`. No rule is proposed for it; the documentation says that the engine calls it.

### What a custom adapter must have

Nothing for clips and notes: the engine sends them in seconds. The one entry is optional, for an adapter that uses the tempo itself (a metronome, a transport other code reads).

These have no reader any more, in the engine or in either editor, and go from `PlayoutAdapter` and from both adapters:

| Member                                                                   | In 18.0.0 | Instead                                  |
| ------------------------------------------------------------------------ | --------- | ---------------------------------------- |
| `setTempo`, `setMeter`                                                   | yes       | the one entry                            |
| `ticksToSeconds`, `secondsToTicks`, `secondsToTicksExact`                | yes       | `tempoOf(arrangement.musicalTime, ppqn)` |
| `previewTempo`, and `Transport.tickToTimeWithTempo`, which only it calls | yes       | the engine checks with `tempoOf`         |
| `onMusicalTimeChange`                                                    | no        | nothing: there is no change to hear      |

An adapter can no longer refuse a tempo by returning `false`. It throws.

`engine.setTempo(bpm)` without a tick stays refused, with a warning, on several tempos. That rule moves from the transport to the engine; a transport on its own keeps it.

### What goes from the engine

`givenTimes`, `releasedTimes`, `releasedTempos`, `ownTimeOf`, `ownLists`, `noteFailedStart`, `keepMusicalTime`, `keepTempo`, `playsAt`, `hasTempo`, `onlyTempoOf`, `takeTempo`, `takeKept`, `isMusicalTime` with its warning, `asked`, `_placedAt`, `_followedTime`, `_tellsTime`, `_followAdapterTime`, `_setOneTempo`.

A list keeps the ticks and the ppqn it was given in, and is counted in another ppqn only when it is read. So 960, 192 and 960 again brings back the first ticks, without a second store.

### Tone.js

The adapter needs no list: clips, notes and the loop reach it in seconds and are sent again when a tempo moves them. So it has no `setMusicalTime()` in this pull request; a list that nothing reads would be unused code.

**For the next pull request (events in the song's ticks on Tone's Transport):** it adds `setMusicalTime(time)` to the adapter, keeps the list there and converts with core's `tempoOf(time, ppqn).secondsToTicks()`, which is not rounded. The call comes before the clips and the loop are sent at their new seconds. The engine need not hand ticks as well: a clip that is sent carries its `startTick`, in the engine's ppqn, and a note's time is seconds from its clip.

RUN, headless Chromium, tone 15.1.22: 120 then 60 bpm, and a glide from 120 to 60. Times are what an audio worklet heard, from the first sound. `e2e/dawcore-tempos.spec.ts` runs these cases at twice the tempo, with a seek while playing and the exported file, also with tone 15.5.89 (`next`).

| Case                       | Tone.js                                   | Native transport | Expected |
| -------------------------- | ----------------------------------------- | ---------------- | -------- |
| six clips, step            | 0, 0.5, 1, 1.5, 2.5, 3.5                  | the same         | the same |
| six clips, glide           | 0, 0.6166, 1.3459, 2.2385, 3.2385, 4.2385 | the same         | the same |
| six notes, step            | within 0.1 ms                             | plays no MIDI    |          |
| six notes, glide           | within 1.1 ms (the synth's onset)         | plays no MIDI    |          |
| loop over the tempo change | 0, 0.5, 1.5, 2, 3, 3.5, 4.5, 5            | the same         | the same |
| play from beat 3 to beat 5 | two sounds, then stopped                  | the same         | the same |

### Answers (maintainer, 2026-12-26)

1. The entry is a method, `setMusicalTime?(time: MusicalTime | null)`.
2. The members in the table above go, from the interface and both adapters.

## Even bars only where they are asked for

Ruling for the third and the fourth pull request (maintainer, 2026-12-26). It wins over part 2 where they differ. The first pull request is not affected.

- **React:** `timelineAxis={beatsAxis}`, with `beatsAxis` imported from core. Left out, time is even, which is built in. There are no string values in React.
- **`<daw-editor>`:** `timeline-axis="beats"` works once the page has imported `@dawcore/components/beats-axis`, which registers it. Without the import the editor warns and draws even time.
- **What stays out of a bundle without it:** the even-bars mapping, and the cutting of a clip into stretches (today `clipSegments.ts` in core and `segments.ts` and `tempoSteps.ts` in dawcore, about 1.8 KB gzipped, each file measured alone).
- **The drawing parts keep their small support for a list of stretches.** There is no second version of them.
- **Nothing outside that module imports it,** the worker entries included.

### How the workers get their stretches

Read in the source at 1c7c909b5:

- **The spectrogram worker** gets no stretches. `SpectrogramOrchestrator` works out the audio sample of each pixel column on the main thread and sends the numbers (`columnSamples`). The worker draws from them and imports nothing of the cutting. This stays.
- **The peaks worker** gets none either. It makes one set of peaks per audio, for every zoom. A clip under a changing tempo is cut from those on the main thread (`PeakPipeline`).

### Who imports the code today

These import it at run time and must get it from the axis instead:

- core: `noteBoxes.ts`
- `@dawcore/spectrogram`: `computation/segmentSamples.ts`, read by the orchestrator and by `fftSampleRange.ts`
- dawcore: `daw-editor.ts`, `daw-waveform.ts`, `daw-spectrogram.ts`, `daw-piano-roll.ts`, `peakPipeline.ts`, `keptByClip.ts`, `drag-watch.ts`

### The guard

A test bundles an app without even bars, once for React and once for dawcore, and fails when that code is in the bundle. It has to follow the whole bundle, not a list of files (root `CLAUDE.md`, "Optional Peer at Bundle Time" and "guards must be transitive"). dawcore has `sideEffects: true`, so there nothing is dropped only because nobody uses it.

### Open until the design of the third pull request

- What the `timelineAxis` property of `<daw-editor>` takes and returns.
- What an import that arrives after the editor is drawn does.
- What is left of the approved `createTimelineAxis`.

## Design: everything snaps to the engine's real beats, and the ruler and grid draw them

Runs were made on dev 1c7c909b5.
**RUN** = I ran it, in unit tests with the real native adapter, no browser. **READ** = source, notes or issues only. **PLAN** = proposed or estimated.

### Five-minute version

#### Who holds the tempo today

| State                | Stored where (every place)                                                                                                                                                                                                         | Who writes        | Owner after this                                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Tempos               | 1. the adapter that plays; the arrangement keeps them between engines<br>2. engine `_bpm`<br>3. React: `BeatsAndBarsProvider bpm`<br>4. dawcore: `_bpm` / `_pageBpm`<br>5. dawcore: the page's `secondsToTicks` / `ticksToSeconds` | engine, page, app | **the arrangement's musical time**: the playing adapter holds it, and the arrangement keeps it between engines (as now) |
| Time signatures      | 1. the adapter<br>2. React: `timeSignature`<br>3. dawcore: `timeSignature` / `meterEntries`                                                                                                                                        | page, app         | the same                                                                                                                |
| Which ruler is drawn | `scaleMode`                                                                                                                                                                                                                        | app               | unchanged                                                                                                               |

**The stores disagree today:**

- **RUN, tempo:** `adapter.transport.setTempo(60, 0)` in `<daw-editor>`. The adapter now puts beat 5 at 4 s; `editor.bpm` still says 120 and the clip on that beat still says 2 s. engine.md documents this.
- **RUN, meter:** `editor.timeSignature = [3, 4]` never reaches the adapter, so the grid shows 3/4 and the transport's metronome stays in 4/4.
- **READ, React:** the provider's `bpm` never reaches the engine. Our Beats & Bars example shows 126 and sets no engine tempo.

#### Proposal

1. **One place to read and set it:** `arrangement.musicalTime` and `arrangement.setMusicalTime({ tempos, meters })`. It works before, during and between engines. `engine.setTempo()` and `editor.bpm` stay as ways to ask it.
2. **The engine hears a tempo or meter set directly on the transport.** Clips, loop, annotations and ruler then follow it.
3. **Clips, selection, clicks, held keys, panel steps, ruler, grid and stripes read that one tempo map**, through shared rules in core.
4. **The second sources go:** the provider's `bpm` / `timeSignature`, and the editor's two callbacks.

#### Choices for the maintainer

**1. Where does a React app set the tempo?** Today it gives `BeatsAndBarsProvider` a `bpm` that only changes the drawing.

- **On the arrangement (recommended).** The provider keeps only `scaleMode`. `MediaElementProvider` has no arrangement, so it gets a `musicalTime` prop.
- On the provider, which then also sets the engine's tempo. The app and the engine then both hold it, and can disagree when anything else sets the tempo.

**2. May a page still give `<daw-editor>` its own `secondsToTicks` / `ticksToSeconds`?** With them, a page can draw beats that are not the ones played.

- **Remove both (recommended).** A custom audio adapter puts these conversions on itself, where the engine already reads them.
- Keep them as an override. Then "snaps to the engine's beats" is not true on such a page.

**3. How dense is the ruler when the tempo varies?** The step (every beat, every bar, every 4 bars) depends on how wide a beat is.

- **One step for the whole timeline, from its typical tempo (recommended).** Where beats get too close, that spot draws only its bar lines.
- One step per tempo section. RUN on our three demo beat maps with a tempo per beat: at a common zoom (1024) one map switches between lines every 1 and every 4 beats, another between half and whole beats.

**4. In beats mode, which stays even: the bars or the time?** The editors differ today. React keeps time even, so bars get wider and narrower. `<daw-editor>` keeps bars even, so the audio is stretched on screen. Both must match, and the maintainer already asked for a design on the first.

- **Even time in both (recommended).** Audio keeps its width and React needs no change. `<daw-editor>` loses `ticks-per-pixel` and the waveform stretching of #1366 / #1375.
- Even bars in both. React then has to learn that stretching.

Choice 4 is a PR of its own, but should be answered first: it decides whether wiring the stretching to the adapter is worth doing.

#### PRs (sizes are estimates, tests excluded)

| PR  | Content                                                                                                                | Lines                    |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| 1   | One owner: `musicalTime` on the arrangement, direct transport changes heard, `<daw-editor>`'s meters reach the adapter | 600–800, plus ~800 moved |
| 2   | Snap, ruler and grid on the real tempo in both editors; second sources removed; docs and examples                      | 900–1,200                |
| 3   | The axis of choice 4                                                                                                   | not sized                |

Each is a finished state. After PR 1 alone, clips and metronome are right and the ruler still counts at one bpm, as today.

### Details

#### 1. What counts at one bpm

| Part                                                 | React                          | `<daw-editor>` without callbacks                                                        |
| ---------------------------------------------------- | ------------------------------ | --------------------------------------------------------------------------------------- |
| Move, trim, held keys, panel steps, selection, click | one bpm (READ)                 | one bpm (**RUN:** 120 then 60 bpm, a drop at 4.3 s lands on 4.5; with callbacks on 4.0) |
| Tick-annotation edges                                | engine's beats (RUN)           | engine's beats (RUN)                                                                    |
| Ruler, grid, stripes in beats mode                   | one bpm (READ)                 | already right: drawn in ticks (READ)                                                    |
| Clip boxes, waveform, notes, playhead, running take  | right: the axis is time (READ) | one bpm in beats mode                                                                   |

**Typed start and length** are not snapped in `<daw-editor>` (RUN); that stays.

**Time ruler with a beat snap:** the ruler and grid draw time, so a beat snap has no drawn line there. Both editors do this and React documents it. "Everything snaps to a drawn line" therefore holds with the beats ruler, at steps the zoom draws.

#### 2. Does the reason in tempo-and-midi.md:27 still hold? No.

The note says boxes would follow the tempo while the waveform would not fill them. **RUN**, beats mode, 120 then 60 bpm, 4 s clip:

|                              | Box    | Playhead at 4 s | True pixel |
| ---------------------------- | ------ | --------------- | ---------- |
| Today, no callbacks          | 768 px | 768             | 480        |
| Prototype asking the adapter | 480 px | 480             | 480        |

- In the prototype the waveform's segments run 0–192 and 192–480 px, so they fill the box. The result is identical to today's with callbacks.
- Not run: the drawn picture. #1375's browser runs measured it with callbacks, within 2 px of the playhead.
- With even time (choice 4) this question disappears, because an audio box never changes width.

#### 3. Special cases (PLAN unless marked)

- **Before an engine, and between two:** the ruler draws the arrangement's tempo, or 120 and 4/4 if none was set. Tick annotations keep their seconds between engines, as already ruled.
- **Converting without an adapter** needs the tempo map outside the transport. `TempoMap` moves from `@dawcore/transport` to core, which transport already imports.
- **Adapter without conversions:** the engine's one bpm, as now.
- **Tone.js adapter:** one tempo. It refuses a tempo at a tick (READ), and a list of several is refused too.
- **Tempo or meter change at run time:** announced as the existing `'recompute'`, also when no engine has set a time base (today `recomputeStarts()` returns silently then, READ). Ruler and grid redraw, and held moves and trims cancel, as decided for tempo. A meter change cancels too, since it moves the bar lines.
- **A direct transport change cannot be refused.** A clip it would push past the time limit keeps its start, as the arrangement already does for unchecked tempos (READ).
- **`editor.bpm = x` with several tempos** stays refused with a warning. The "display-only bpm" rule (#407) goes with the callbacks. #464's elements then need read-only only for several tempos.
- **Existing React apps:** clips with a `startTick` move when the tempo is set. The upgrade entry says to set it before adding tracks.

#### 4. Performance

**RUN**, one hour, ruler lines per 1000 px through the real `TempoMap`, three zooms:

| Tempos                     | Median         | Worst   |
| -------------------------- | -------------- | ------- |
| 1                          | 0.002–0.004 ms | 0.13 ms |
| 600 steps                  | 0.004–0.005 ms | 0.04 ms |
| 7,200 steps (one per beat) | 0.003–0.005 ms | 0.04 ms |
| 600 glides                 | 0.003–0.006 ms | 0.71 ms |

- Building the map took 2 ms or less. At most 43 lines per 1000 px. Only visible chunks are computed (READ), and React rendering was not measured.
- `setMusicalTime` takes the whole list at once, so a beat map of 500 tempos moves the clips once, not 500 times.
- The slow case today is `<daw-editor>`'s stretching with 1,200 glides: 38 ms per zoom step, at worst 123 (READ, #1375). Even time removes it.

#### 5. Core rules and public names (names need approval)

**Shared in core:**

- ruler lines and stripes over a tempo map on a time axis. Today they take one `ticksPerPixel`; they need pixel to tick, and the typical-tempo step.
- the snap already takes conversions (`SnapTempo`), so it only gets the real ones.

**New:**

- `Arrangement.musicalTime`, `Arrangement.setMusicalTime(time)`, and `musicalTime` in the options of `createArrangement` / `useCreateArrangement`
- optional `PlayoutAdapter.onMusicalTimeChange(listener)`
- `MediaElementProvider musicalTime`
- core: `TempoMap` (moved) and `tempoOf(musicalTime, ppqn)`, which returns a `SnapTempo`

**Removed:**

- `bpm` and `timeSignature` on `BeatsAndBarsProvider`; `bpm`, `timeSignature`, `ticksPerBeat`, `ticksPerBar` on `useBeatsAndBars()`, replaced by the tempo in use
- `<daw-editor>`'s `secondsToTicks` / `ticksToSeconds`
- `TempoMap` from `@dawcore/transport`

**Kept:** `editor.bpm`, `timeSignature`, `meterEntries`, now requests to the owner.

#### 6. Upgrade entries

- **React:** the tempo moves to the arrangement (Find `BeatsAndBarsProvider`, `useBeatsAndBars`); clips snap to the engine's beats.
- **dawcore README:** callbacks removed; meters now reach the transport and its metronome; beats mode follows the adapter.
- **Transport and engine:** `TempoMap` import; direct transport changes now move clips, which replaces the engine.md paragraph.
- **Our pages:** `beat-map-grid.html` drops its callbacks and `meterEntries`; `automation.html`, `metronome.html` and the Beats & Bars example need checking.

#### 7. Rulings checked (READ)

- **#1234** lists this work and the decision, with no ruling on the four choices.
- **#1062** (stretching clips with the tempo) stays separate. A faster tempo can still make clips overlap, and hearing direct transport changes adds one more way to trigger it.
- **Kept as decided:** `editor.bpm` is the tempo in use, the loop stays on its beats, tempos survive an engine swap, and a moved clip keeps its width until release.

## Design, part 2: both axes, and the user chooses

**RUN** = run in a unit test, no browser. **READ** = source only. **PLAN** = proposed or estimated.

### Short version

**Yes, the library can offer both.** It becomes one setting, with the same name and values in both editors, and even time as the default. `<daw-editor>` can already draw even bars. React has to learn it.

- **PR 1 and PR 2 can land with nothing of this decided.**
- **PR 3 removes no stretching code.** It makes even time the default in `<daw-editor>` and keeps today's drawing in use as the option.
- **The slow case mostly goes away in PR 2.** Once the editor has the list of tempos, cutting a clip under 1,200 glides takes 0.6–2.5 ms instead of 21–107 ms (RUN).

**Weakest point:** every feature that turns pixels into time must then work on both axes, for good, in both editors. An app's own React overlay that computes `time * sampleRate / samplesPerPixel`, as our guides teach, is wrong under even bars, with no error.

**Recommendation:** build it in the order below. React's half comes last and should land before the next stable release, because until then only `<daw-editor>` has the option.

### The setting

**A setting of its own, not a third `scaleMode`.** `scaleMode` says what the ruler shows (minutes or bars). The axis says what is evenly spaced. As a third `scaleMode`, switching the ruler from bars to minutes would also move every clip.

|        | React                                                                                     | `<daw-editor>`                   |
| ------ | ----------------------------------------------------------------------------------------- | -------------------------------- |
| Name   | `timelineAxis` on `WebAudioProvider` and `MediaElementProvider`, beside `samplesPerPixel` | `timeline-axis` / `timelineAxis` |
| Values | `'time'` (default), `'beats'`                                                             | the same                         |

It goes on the provider, not on `BeatsAndBarsProvider`: that one sits inside the provider in our guide and example, and the provider's own zoom and scroll code needs the axis (READ).

All four combinations work. Minutes over even bars is new: its lines are unevenly spaced, from the same core rule that draws bars over even time.

### The zoom: `ticks-per-pixel` goes

- `samplesPerPixel` becomes the only zoom on both axes. With even bars it means **the zoom at 120 bpm**.
- Bars then stay put when the tempo changes. `zoomLevels` and the zoom buttons work unchanged, and at 120 bpm throughout the two axes look the same.
- **The catch:** in a song at 60 bpm, switching the axis changes the apparent zoom by a factor of two.
- **Upgrade entry:** `samplesPerPixel = ticksPerPixel * 60 * sampleRate / (120 * ppqn)`. Our beat-map example's 24 becomes 600 at 48 kHz and 960 ppqn.

### One axis object in core

It is built from the setting, tempo, rate and zoom, and is replaced when one of them changes. It answers:

- pixel of a time, and time of a pixel
- pixel of a tick, and tick of a pixel
- the stretches of even tempo inside a clip (none with even time)

It returns exact values; each caller keeps its own rounding. Ruler, grid, stripes, boxes, fades, playhead, pointer, snap, scroll and zoom ask it, so no caller has a branch of its own.

**Files that calculate with the zoom today (READ, by search):** 27 in the React packages, 15 in `<daw-editor>`.

### What React can use, and what it must learn (READ)

| Part                                                   | Today                                                     | For React                                                 |
| ------------------------------------------------------ | --------------------------------------------------------- | --------------------------------------------------------- |
| MIDI notes                                             | core's `placeNotes` takes stretches                       | pass them in                                              |
| Spectrogram                                            | `@dawcore/spectrogram`, which React uses, takes stretches | pass them in                                              |
| Exact bars from audio                                  | core's `audioBars`                                        | usable as it is                                           |
| Cutting a clip into stretches and keeping the cut      | in dawcore                                                | move to core                                              |
| Waveform from given peaks, and the line at close zooms | in `<daw-waveform>`                                       | move the calculation to core; `Channel` learns to draw it |
| Fades                                                  | in dawcore's overlay                                      | move the shape rule to core                               |

**React must also learn:**

- **Moving a clip:** the same pixels are another length of time elsewhere, so snap and collision must calculate in time from the clip's position. The clip keeps its width until release, as already decided.
- **Trimming, selection, scroll following, zoom anchor, endless timeline and recording preview:** through the axis.
- **Exported parts:** `Clip`, both playhead props, `SnapToGridModifier` and `ClipCollisionModifier` take `samplesPerPixel` today; they need the axis.
- **Apps' own overlays:** a hook that gives them the axis. The guides then teach the hook instead of the formula.

### The slow case

**RUN**, a 10-minute clip with 1,200 tempo changes, median ms per zoom step:

|                 | Today          | From the list, 0.05 px |
| --------------- | -------------- | ---------------------- |
| Steps           | 4.2–4.7        | 0.13–0.18              |
| Linear glides   | 21–107         | 0.6–2.5                |
| Glide stretches | 72,000–505,000 | 2,900–16,000           |

- **Why:** today the editor has only the page's two functions and searches for changes every 80 ticks, to a ten-thousandth of a pixel. With the callbacks gone it knows where they are.
- **Accuracy:** the largest error was 0.056 px.
- **Worst single run:** 10.8 ms, against 152 ms today.
- **Not run:** curved glides, and drawing in a browser. #1375 measured the whole editor render at 38 ms, at worst 123.

So the cost is acceptable for an option, and even time does not pay it.

**One refinement of my first design:** a custom adapter with several tempos must then provide `musicalTime`, not only the conversion functions. Otherwise there is no list to read.

### Order and sizes (estimates, tests excluded)

| PR  | Content                                                                                                                                    | Lines                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------- |
| 1   | One owner of tempo and meter                                                                                                               | 600–800, plus ~800 moved   |
| 2   | Real tempo in snap, ruler and grid; callbacks and provider `bpm` removed; `<daw-editor>`'s even bars follow the adapter, cut from the list | 1,000–1,300                |
| 3   | Core's axis object; `<daw-editor>` gets `timeline-axis`, default even time; `ticks-per-pixel` removed                                      | 800–1,100, plus ~300 moved |
| 4   | React gets `timelineAxis`                                                                                                                  | 1,200–1,700                |

- **PR 2 without a decision:** its ruler rule takes "pixel of a tick" and "tick of a pixel" as functions, which either axis can supply. `<daw-editor>` keeps even bars until PR 3.
- **After PR 3** the defaults match, and the option exists only in `<daw-editor>`. If that gap may not exist even on `@next`, PRs 3 and 4 go as one.
- **PR 3 changes existing pages:** `scale-mode="beats"` with several tempos shows uneven bars unless the page sets `timeline-axis="beats"`.

### Other weak points of offering both

- Tests for dragging, trimming, zoom, scroll, fades and drawing are needed on both axes.
- With even bars, an audio clip changes width when dropped at another tempo. That is known in `<daw-editor>` and would be new in React.
- React's half is the largest PR of the four, for an option that is off by default. If the maintainer would drop even bars rather than pay for it, the time to say so is before PR 3.

### Names to approve

**From part 1**

- `Arrangement.musicalTime`, `Arrangement.setMusicalTime(time)`
- `musicalTime` in the options of `createArrangement` / `useCreateArrangement`, and on `MediaElementProvider`
- `PlayoutAdapter.onMusicalTimeChange(listener)`, optional
- core: `TempoMap` (moved from `@dawcore/transport`), `tempoOf(musicalTime, ppqn)`

**From this part**

- `timelineAxis` / `timeline-axis`, values `'time'` and `'beats'`
- core: `createTimelineAxis(options)`, type `TimelineAxis`
- React hook `useTimelineAxis()`
- removed: `ticksPerPixel` / `ticks-per-pixel` on `<daw-editor>`

The new props on the exported React parts, and on standalone `<daw-ruler>` and `<daw-grid>`, are not named yet. They come with PRs 3 and 4.

### Questions for the maintainer

1. **Is `samplesPerPixel` as the only zoom right, meaning "at 120 bpm" with even bars?** I recommend yes. The alternative is a second zoom value in both editors, and React would need zoom levels for it.
2. **Should React get even bars before the next stable release?** I recommend yes, so that no stable version has the option in one editor only.
