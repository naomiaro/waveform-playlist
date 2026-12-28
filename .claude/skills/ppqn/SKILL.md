---
name: ppqn
description: Use when code reads, sets, stores or converts a ppqn (PPQ, ticks per quarter note, pulses per quarter note) or a tick - an adapter's or engine's ppqn, the numbers 960, 192, 480 or 24, core's PPQN constant, startTick, rescaling ticks between resolutions, a tick grid for triplets, tuplets or a time signature's beat, a MIDI file's division, clock pulses - and when a clip, note or grid line is a tick off, or everything is too fast or too slow by the ratio of two resolutions (5, 2.5, 2).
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
- **What outlives one resolution is better kept in quarter notes,** which can be a fraction and need no ppqn beside them. That is the rule for the notes of a MIDI clip (maintainer, 2026-12-27): `startBeat` and `durationBeats`. The arrangement keeps the place of the clip itself in quarter notes too, not rounded, and shows it in the engine's ticks (`packages/engine/src/arrangement/midiPlaces.ts`).

## Here

- **Two resolutions are in use:** `NativePlayoutAdapter` counts 960 and `createToneAdapter()` 192, each unless the app gives it a `ppqn`. Never write either number in code that has an engine: read the engine's (`getState().ppqn`).
- **Who decides:** a valid `adapter.ppqn`, then the engine's `ppqn` option, then 960. `<daw-editor>` offers its own through the optional `setPpqn()`, which neither shipped adapter has (give the ppqn to the adapter), and then takes what the adapter says (`packages/dawcore/CLAUDE.md`, "`adapter.ppqn` drives engine").
- **A `ppqn` given to `createToneAdapter()` is Tone's `Transport.PPQ` too,** while nothing is on that Transport: Tone converts none of the parts it has. Refused, the clips are on their beats all the same.
- **One rule for a valid one:** core's `isValidPpqn` and `ppqnProblem` (`packages/core/src/utils/tempoMeterRules.ts`), a whole number from 1 to 2^53 - 1. A number that 24 does not divide is valid, and then MIDI clock pulses would fall between ticks (added).
- **A time signature's beat has to be whole ticks:** `ppqn * 4 / denominator`, core's `meterProblem`. A smaller ppqn can refuse a meter the larger one took.
- **Defaults hide mistakes.** The helpers of `packages/core/src/utils/beatsAndBars.ts` (`ticksPerBeat`, `ticksPerBar`, `ticksToSamples`, `samplesToTicks`) take 192 when no ppqn is passed. A call with a native engine's ticks and no ppqn is wrong by 5. `snapToTicks`, `snapTickToGrid` and `TempoMap` take 960 instead, so there it is a Tone.js engine's ticks that are wrong. Always pass the ppqn.
- **React's snap of clips and its beats ruler count in core's `PPQN`, 192,** whatever the engine counts (`useSnapFunction.ts`, `useRulerChunkTicks.ts`). Their ticks stay inside the view; do not hand them to the engine. The edges of tick-based annotations are snapped in the engine's ticks.
- **The arrangement remembers which ppqn its ticks are in** and converts its clips, tempos and time signatures when an engine with another attaches (`rescaleTick` in `packages/engine/src/arrangement/ticks.ts`; `packages/engine/CLAUDE.md`, "Attach prepares every state").
- **Before an arrangement's first engine nothing is rescaled:** its ticks, of clips, tempos and time signatures alike, are taken as that engine's, except tempos and time signatures given with their own (`setMusicalTime({ ppqn, tempos, meters })`). Tick 3840 is bar 2 at 960 and bar 3 at 480 (4/4), with no error. Time signatures that do not fit the engine's ppqn are all left out, with a warning, and the song is in 4/4. `<daw-editor>` warns when its `meterEntries` were written for another ppqn (maintainer, 2026-12-27: a warning and no conversion, since converting that list alone would part it from the clips placed by tick).
- **Ticks can be fractions on the way:** `secondsToTicksExact`. Round once, where a whole one is stored.
- **A MIDI file has a division of its own.** `@dawcore/midi` gives the notes in quarter notes, and the file's tempos and time signatures with their `ppqn` (`musicalTime`), which `setMusicalTime()` converts. The clips start in seconds, so they name no ppqn.

## Tests

- Run the case at 960 and at 192, and at one ppqn that is neither. At one resolution a missing argument is invisible.
- Move an arrangement from an engine at 960 to one at 192 and back, and compare the places of the clips with the first ones.
- A triplet grid and 6/8, a few hundred bars in: a step that was rounded shows as drift.
