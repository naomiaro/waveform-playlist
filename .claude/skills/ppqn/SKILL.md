---
name: ppqn
description: Use when code reads, sets, stores or converts a ppqn (PPQ, ticks per quarter note, pulses per quarter note) or a tick - an adapter's or engine's ppqn, the numbers 960, 192, 480 or 24, core's PPQN constant, a tick made from a beat, rescaling ticks between resolutions, a tick grid for triplets, tuplets or a time signature's beat, a MIDI file's division, clock pulses - and when a clip, note or grid line is a tick off, or everything is too fast or too slow by the ratio of two resolutions (5, 2.5, 2).
---

# PPQN: ticks per quarter note

**A tick is a fraction of a quarter note: `1 / ppqn`.** It is no time and no beat of the bar. Without its ppqn a tick number means nothing, and without a tempo it has no seconds.

Where a statement comes from: **(guide)** is the lesson "Pulses Per Quarter Note (PPQ)" of [Clocking](https://midimaze.com/articles/clocking-midi-and-word-clock), whose text the maintainer pasted on 2026-12-27; **(added)** is general knowledge, with its arithmetic run; **(here)** was read in this repository.

## The numbers

| Resolution | One 16th | One tick at 120 bpm | Found in (guide)                        |
| ---------- | -------- | ------------------- | --------------------------------------- |
| 1          | -        | 500 ms              | tap tempo, basic analog clocks          |
| 4          | 1        | 125 ms              | step sequencers, one step per pulse     |
| 24         | 6        | 20.83 ms            | MIDI clock                              |
| 48         | 12       | 10.42 ms            | some hardware sync                      |
| 192        | 48       | 2.60 ms             | here: Tone.js (added)                   |
| 960        | 240      | 0.52 ms             | editors, and here: the native transport |

- One tick lasts `60 / (bpm * ppqn)` seconds, and there are `bpm * ppqn / 60` in a second. The tempo changes how long a tick lasts, never how many there are in a quarter (guide).
- **A stream of pulses runs at `sent / expected` times the speed:** 24 pulses into an input that expects 4 is 6 times too fast (guide). **Stored ticks go the other way (added):** a tick written at `a` and read at `b` lands at `a / b` times its time, so ticks of 960 read at 192 play 5 times too slow.
- **A speed that is wrong by the ratio of two resolutions is a ppqn mistake (added):** 5 for 960 and 192, 2 for 960 and 480, 2.5 for 480 and 192. A tempo mistake is rarely so even.

## Which notes fall on a whole tick

A note of `q` quarters is on a whole tick when `ppqn * q` is whole. 24 was chosen because it holds straight notes down to the 32nd and triplets down to the 16th (guide; the 32nd triplet fits too, see the table). Computed (added):

| ppqn | 1/64 | 1/8 triplet | 1/16 triplet | 1/32 triplet | fifth of a quarter | seventh of a quarter |
| ---- | ---- | ----------- | ------------ | ------------ | ------------------ | -------------------- |
| 24   | 1.5  | 8           | 4            | 2            | 4.8                | 3.43                 |
| 192  | 12   | 64          | 32           | 16           | 38.4               | 27.43                |
| 480  | 30   | 160         | 80           | 40           | 96                 | 68.57                |
| 960  | 60   | 320         | 160          | 80           | 192                | 137.14               |

So quintuplets are exact at 960 and not at 192, and septuplets at neither. Place a line or a note that is not whole from its own number, `round(n * ppqn / 7)`, never by adding a rounded step: seven steps of 137 are 959.

## Changing the resolution (added)

- **Up by a whole factor is exact, down is not.** From 960 to 192 and back changes 4 ticks out of 5, by up to 2. From 192 to 960 and back changes none.
- **Rescale from the value first given, each time,** and not from the last rescaled one.
- **Two different ticks can become one.** What must stay apart (two tempos, two notes) needs a rule for that.
- **What outlives one resolution is kept in quarter notes,** which can be a fraction and need no ppqn beside them. So a song here holds beats and no ticks (maintainer, 2026-12-27 and 2026-12-28; skill `tempo-and-clocks`, "The song is counted in beats").

## Here

- **A ppqn belongs to whoever counts ticks: an adapter's clock, a MIDI file, a view.** The song, the engine and the two editors have none: `startBeat`, `TempoChange.beat` and `MeterChange.beat` are quarter notes. Before adding a `ppqn` parameter or field, ask who counts there; for a place in the song the answer is a beat.
- **The adapters count their own ticks:** `NativePlayoutAdapter` 960 and `createToneAdapter()` 192, each unless the app gives it the option `ppqn`. They are handed beats, make their ticks from them, and have no `ppqn` property.
- **A beat becomes a tick once, from the beat:** core's `tickOfBeatUnits(units, ppqn)`. The beat grid has 322,560 units to a quarter note (`BEAT_UNITS_PER_QUARTER`), which holds every tick at 24, 192, 480 and 960, their triplets and a 32nd note as whole numbers, so two places are compared there and never in ticks.
- **A `ppqn` given to `createToneAdapter()` is Tone's `Transport.PPQ` too,** while nothing is on that Transport: Tone converts none of the parts it has. Refused, the clips are on their beats all the same.
- **One rule for a valid one:** core's `isValidPpqn` and `ppqnProblem` (`packages/core/src/utils/tempoMeterRules.ts`), a whole number from 1 to 2^53 - 1. A number that 24 does not divide is valid, and then MIDI clock pulses would fall between ticks (added).
- **A time signature's beat has to be whole ticks for whoever counts them:** `ppqn * 4 / denominator`, core's `meterProblem`. The song takes a meter that an adapter's ppqn cannot count; the native transport then plays on with a metronome in 4/4 and a warning.
- **Defaults hide mistakes.** The helpers of `packages/core/src/utils/beatsAndBars.ts` (`ticksPerBeat`, `ticksPerBar`, `ticksToSamples`, `samplesToTicks`) take 192 when no ppqn is passed; `snapToTicks`, `snapTickToGrid` and `TempoMap` take 960. Always pass the ppqn.
- **The views count ticks of their own, and hand none of them on.** React's snap of clips and its beats ruler count in units of the beat grid (core's `songGrid`; `useSnapFunction.ts`, `useRulerChunkTicks.ts`). `<daw-editor>` counts 960 to a beat, which is what `ticks-per-pixel` means with every adapter (`packages/dawcore/src/utils/beat-view.ts`).
- **Ticks can be fractions on the way:** `secondsToTicksExact` in the transport. Round once, where a whole one is stored.
- **A MIDI file has a division of its own.** `@dawcore/midi` divides by it, once, and gives beats: the notes, the tempos and the time signatures.

## Tests

- Run the case at 960 and at 192, and at one ppqn that is neither. At one resolution a missing argument is invisible.
- Give the same song to an adapter at 960 and to one at 192, and compare what each plays with the places of the clips.
- A triplet grid and 6/8, a few hundred bars in: a step that was rounded shows as drift.
