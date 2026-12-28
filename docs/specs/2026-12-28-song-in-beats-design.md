# The song stores beats

Part 1d of #1234. Before part 2 (snapping, ruler, grid).

## Why

A tick has no length until somebody says how many make a quarter note. A song can be built, drawn and
edited with no engine, so a tick in it is a number without a unit. Every review round of #1396 found
bugs in that one state (`Place.ticks`, `Counted.ppqn: null`, `_tickPpqn === null`). A beat has a length
at every moment.

## Decided (maintainer, 2026-12-28)

1. A beat is a quarter note, counted from 0, in every time signature.
2. Clips: `startBeat`; MIDI clips also `durationBeats`, `offsetBeats` (audio keeps its length in seconds). Tempos: `{ beat, bpm, interpolation? }`. Time
   signatures: `{ beat, numerator, denominator }`. `Timebase` is `'seconds' | 'beats'`.
3. Annotations in the same PR: `startBeat`, `endBeat`; `start-beat`, `end-beat` on `<daw-annotation>`.
4. No ppqn in the song (`MusicalTime.ppqn` goes) and none in the editor (`<daw-editor ppqn>` goes, the
   property too, and `PlayoutAdapter.setPpqn`). A ppqn is set where the audio engine is made.
5. `ticks-per-pixel` counts 960 to a beat until part 3 removes it.
6. Notation is two helpers in core, without Tone.js: `notationToBeats('8n.')` and
   `positionToBeat('2:1:0', musicalTime)`. Fields take numbers only.

## Owners

| State                                              | Owner                                          | Everybody else                         |
| -------------------------------------------------- | ---------------------------------------------- | -------------------------------------- |
| Tempos, time signatures                            | the arrangement (`musicalTime`)                | read it                                |
| Place of a clip on a track in beats, any MIDI clip | its beats                                      | its seconds are worked out             |
| Place of a clip on a track in seconds              | its seconds                                    | its `startBeat` is worked out          |
| Place of an annotation with both beats             | its beats                                      | its seconds are worked out             |
| Loop, selection, cursor, the place Stop returns to | as today; what is kept in beats is on the grid |                                        |
| Ticks                                              | nobody stores them outside an adapter          | an adapter counts them as it schedules |

## Exactness

Beats are never compared as doubles. A grid in core beside `clipTimeUnits`: 322,560 units per quarter
note (2^10 · 3^2 · 5 · 7). It holds every tick of 24, 48, 96, 120, 192, 240, 384, 480, 960, 1920 and
15360 ppqn, and thirds, fifths, sixths, sevenths and ninths of a beat. A place that is not on it (an
eleventh, a tick of 1000 ppqn) goes to the nearest unit: at most 0.78 µs off at 120 bpm. A place is
stored as `units / 322560`. A beat is below 2^32, else a `RangeError`; from 2^51 units on, doubles
no longer come back to the same unit (run).

- Seconds and ticks are worked out from the units of each END, never from a sum of beats:
  `round(units * ppqn / 322560)`. From a sum, 114 of 2.4 million touching pairs parted by a tick (run).
- MIDI clips that touch in beats then touch in seconds and in the ticks of any ppqn (run: 345,000
  cases over steps, ramps and curves, 0 failures). Audio keeps its length in seconds, so on a beats
  track two of its clips can still part or overlap at a tempo change (#1062).
- The shortest MIDI clip, and the step of a split, is one unit where it was one tick.
- Two tempos on one unit are refused as "not after".

An edit lands on this grid and not on a tick, so a coarse engine no longer rounds what is stored.

## What goes

- `MidiPlaces` whole: the clip's own beats are the one record. With it `ClipPlaces._placedOn`,
  `CountedTick`, `isWherePlaced`, `rescaleTick`, `tickPreparer`
- `Counted`, `KeptTime`, `withoutUnheard`, `isSameEverywhere`, the ppqn undo step, `_tickPpqn`
- In the editor: `_ppqnSetByPage`, `_metersGivenAt`, the warnings about lists written for another ppqn

An arrangement is complete without an engine. Attaching one converts no place.

## Notation

Checked against Tone 15.1.22 (`TimeBase.js`).

`notationToBeats(text)`: `Nn` is 4/N beats, `Nn.` 1.5 times that, `Nt` 8/(3N); N a whole number from 1 (`Nn` from 2),
case ignored. Anything else is refused with a reason, also what Tone reads as seconds (`1.5`, `8.`) and
`192i`, `+4n`, `@1m`, `1m`. `1n` and `1n.` are refused too: Tone reads `1n` as a bar of its time signature (3 beats in 3/4).

`positionToBeat(text, musicalTime)`: `bars:quarters[:sixteenths]`, each from 0; the ruler's bar 3 is
`2:0:0`. Bars are whole and counted through every time signature of the song. The other two may be
fractions and may run past the bar. The result is `barStart + quarters + sixteenths / 4`. The middle
field is quarter notes in every time signature, as in Tone: `2:1:0` is 9 in 4/4 and 7 in 6/8.

## Stable names that change

An upgrade entry each, which names the ppqn to divide by: a clip's `startTick` counts in its engine's
(960 native, Tone's own 192 unless given), annotations and `meterEntries` in the editor's.

`startTick` and `endTick` of annotations and their attributes, `startTick` of clips,
`createClipFromTicks`, `<daw-editor>`'s `ppqn` and `meterEntries`, `detectMeterChanges`,
`EngineState.ppqn`, `EditorEngineOptions.ppqn`, `engine.setTempo(bpm, atTick)`, `PlayoutAdapter.ppqn`
and `setPpqn`. `ticks-per-pixel="24"` on a Tone adapter at 192 goes from 8 to 40 px per beat.
What is on `dev` only gets its pending changeset corrected.

## Decided after the review (maintainer, 2026-12-28)

7. An adapter is handed beats and counts its own ticks. `ppqn` and `setPpqn` leave `PlayoutAdapter`.
8. `secondsToTicks` and `ticksToSeconds` of `<daw-editor>` go in this PR; `beat-map-grid.html` gives
   its tempos as a list.
9. A leftover `startTick` or `endTick`: the item loads at its seconds, with one console warning that
   names the new field and the upgrade guide, for one stable release.
10. `notationToBeats('1n')` is refused: Tone reads it as a bar.
11. The song's time signature entry is `MeterChange` `{ beat, numerator, denominator }`. `MeterEntry`
    stays for the view until part 2.

## The line to part 2

The song's lists are in beats and checked with no ppqn. The view functions of core (`computeMusicalTicks`,
`snapTickToGrid`, `ticksToBarBeat`, ruler, grid, tempo steps) keep counting ticks until part 2, with one
constant resolution, the beat grid itself: every snap line is then whole. The view converts at its edge
and stores no tick. `ticks-per-pixel` converts by 322560 / 960 = 336.

## Adapters

Each converts through core's one tempo map on the beat grid and scales to its ticks unrounded: a tempo
between two ticks that is rounded first moves everything after it (0.07 ms for beat 1/7 at 960, from
120 to 60 bpm). The native player starts a clip at `clip.start`; its tick only picks the scheduler
window. To settle with a run: a time signature an adapter cannot count, given at attach.

## Commits

Until the last step the new types have names of their own beside the old: `SongTime` becomes
`MusicalTime`, and `SongTempoChange` becomes `TempoChange`. `beatTempoOf(time)` takes the place of
`tempoOf(time, ppqn)` for everything but the view: `beatToSeconds`, `secondsToBeat`, `bpmAt`.

1. core: beat grid, limit, random sequences. 2. core: tempo and time signature rules in beats, beside
   the old. 3. core: the new fields beside the old. 4. engine, playout, transport, dawcore-midi together.
2. dawcore. 6. browser, annotations, ui-components. 7. the old names go; docs, examples, e2e, skills,
   changesets. 8. this file goes.
