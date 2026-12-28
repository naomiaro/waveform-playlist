# The song stores beats

Part 1d of #1234. Before part 2 (snapping, ruler, grid).

## Why

A tick has no length until somebody says how many make a quarter note. A song can be built, drawn and
edited with no engine, so a tick in it is a number without a unit. Every review round of #1396 found
bugs in that one state (`Place.ticks`, `Counted.ppqn: null`, `_tickPpqn === null`). A beat has a length
at every moment.

## Decided (maintainer, 2026-12-28)

1. A beat is a quarter note, counted from 0, in every time signature.
2. Clips: `startBeat`, `durationBeats`, `offsetBeats`. Tempos: `{ beat, bpm, interpolation? }`. Time
   signatures: `{ beat, numerator, denominator }`. `Timebase` is `'seconds' | 'beats'`.
3. Annotations in the same PR: `startBeat`, `endBeat`; `start-beat`, `end-beat` on `<daw-annotation>`.
4. No ppqn in the song (`MusicalTime.ppqn` goes) and none in the editor (`<daw-editor ppqn>` goes, the
   property too, and `PlayoutAdapter.setPpqn`). A ppqn is set where the audio engine is made.
5. `ticks-per-pixel` counts 960 to a beat until part 3 removes it.
6. Notation is two helpers in core, without Tone.js: `notationToBeats('8n.')` and
   `positionToBeat('2:1:0', musicalTime)`. Fields take numbers only.

## Owners

| State                                              | Owner                                 | Everybody else                         |
| -------------------------------------------------- | ------------------------------------- | -------------------------------------- |
| Tempos, time signatures                            | the arrangement (`musicalTime`)       | read it                                |
| Place of a clip on a track in beats, any MIDI clip | its beats                             | its seconds are worked out             |
| Place of a clip on a track in seconds              | its seconds                           | its `startBeat` is worked out          |
| Place of an annotation with both beats             | its beats                             | its seconds are worked out             |
| Ticks                                              | nobody stores them outside an adapter | an adapter counts them as it schedules |

## Exactness

Beats are never compared as doubles. A grid in core beside `clipTimeUnits`: 322,560 units per quarter
note (2^10 · 3^2 · 5 · 7). It holds every tick of 24, 96, 192, 384, 480, 960 and 15360 ppqn, and
triplets, quintuplets, septuplets and ninths of a beat. One unit is 1.6 µs at 120 bpm. A place is
stored as `units / 322560`, so a third of a beat is the double nearest to 1/3. Lengths are the
difference of two places, as for seconds. To prove with random sequences: clips that touch in beats
touch in seconds and in the ticks of any ppqn.

An edit lands on this grid and not on a tick, so a coarse engine no longer rounds what is stored.

## What goes

- `Place.ticks`, `MidiPlaces.given` and `isOpen`'s "until an engine says", `Counted`, `KeptTime`,
  `withoutUnheard`, `isSameEverywhere`, the ppqn undo step, `_tickPpqn`
- In the editor: `_ppqnSetByPage`, `_metersGivenAt`, the warnings about lists written for another ppqn
- `createClipFromTicks` becomes `createClipFromBeats`

## Notation

`notationToBeats(text)`: `1n`, `2n`, `4n`, `8n`, `16n` and on, with `.` (dotted) or `t` (triplet) in
place of or after `n` as Tone writes them (`8n.`, `8t`). Not `1m`: a bar's length depends on where it
is, so it is `positionToBeat('1:0:0', …)` from the start of the song. Refused with a message that
names the reason: `192i`, `+4n`, `@1m`, `4hz`.

`positionToBeat(text, musicalTime)`: `bars:beats:sixteenths`, each counted from 0; the ruler's bar 3
is `2:0:0`. Bars go through every time signature of the song. A beat in this text is that of the time
signature's denominator (to check against Tone in 6/8 before it is written down).

## Stable names that change

`startTick` and `endTick` of annotations and their attributes, `startTick` of clips, `createClipFromTicks`,
`MeterEntry.tick`, `<daw-editor ppqn>`: an upgrade entry each, with `beat = tick / ppqn`. What is on
`dev` only gets its pending changeset corrected.

## Open

- What an adapter is handed (its interface is public).
