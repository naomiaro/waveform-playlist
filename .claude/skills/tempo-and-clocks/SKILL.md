---
name: tempo-and-clocks
description: Use when changing, designing or reviewing code that converts between seconds, samples, ticks, beats and bars, or that decides what moves when a tempo changes - a tempo map, a tempo ramp, a time signature list, the metronome, beat snapping, the beats ruler, MIDI note times or a MIDI file's tempo, a beat map from beat detection, warping or time stretch - when adding sync with something outside the page (MIDI clock, song position, timecode, a second audio device), and when two things that should line up drift, jitter or sit at a constant offset.
---

# Tempo and clocks

**Name the clock first.** A value in seconds, samples, ticks or frames means something only next to the clock it was counted on, and most timing bugs join two of them without a conversion.

Where a statement comes from:

- **(guide)**: one of the two guides, [Clocking](https://midimaze.com/articles/clocking-midi-and-word-clock) and [Tempo Mapping and Warping](https://midimaze.com/articles/tempo-mapping-and-warping-module-intro). Both are overview pages (read on 2026-12-27). Of the lessons they list, only the texts of "Ticks and Samples", "Putting Bar 1 on the Downbeat", "Identify Beat", "Mapping a Free-Time Performance", "Elastic Audio Algorithms", "Warp View in Pro Tools", the first three steps of "Audio Remixing with Elastic Audio, TCE Trim, and Soundbase", "Beat Detective" and the slides of the Elastic Audio lecture deck were read, pasted by the maintainer; a statement from one of them names it. The guides back nothing deeper than what is marked.
- **(added)**: general knowledge that is in neither guide. Check it against the specification before building on it.
- **(here)**: read in this repository. Paths are from its root.

## Three kinds of clock (guide)

| Kind              | Examples                                                       | Follows the tempo | Says where in the song                                                                  |
| ----------------- | -------------------------------------------------------------- | ----------------- | --------------------------------------------------------------------------------------- |
| Musical tempo     | analog pulses (1, 2 or 4 PPQ), MIDI clock (24 PPQ), DAW ticks  | yes               | analog: no, it needs a separate reset. MIDI clock: only with a song position message    |
| Musical, by peers | a tempo and beat phase shared over the local network           | yes               | the phase in the beat and the bar, no bar number                                        |
| Absolute time     | SMPTE and MIDI timecode, 24, 25, 29.97 or 30 frames per second | no                | yes, as hours, minutes, seconds and frames; no tempo, no bars                           |
| Audio samples     | word clock and its network equivalents, at the sample rate     | no                | no, and it runs while the transport is stopped. It only says when a sample is converted |

PPQ is pulses per quarter note. No kind replaces another: a shared sample clock stops two devices from slipping apart and does not start them together; timecode puts them at the same place and says nothing about beats.

What to correct in the guide (added):

- Network audio clocks (PTP) exchange timestamps. They are not a square wave at the sample rate, as the guide's list reads.
- "29.97" is 30000/1001. Drop-frame skips frame numbers, not frames: 108 numbers an hour. Without it the shown time falls 3.6 s behind in an hour. MIDI timecode has four rate codes (24, 25, 30 drop, 30), so none of them says "29.97 non-drop".

## Numbers

Formulas (added, apart from the 24 PPQ and the 6 pulses per 16th, which are the guide's):

- One pulse lasts `60 / (bpm * ppq)` seconds. At 120 bpm: 20.83 ms at 24 PPQ, 0.52 ms at 960, which is 25 samples at 48 kHz.
- Ticks per MIDI clock pulse are `ppqn / 24`: 40 at 960, 8 at 192. A ppqn that 24 does not divide has pulses between ticks.
- Song position counts 16ths from the start: `tick = position * ppqn / 4`. It has 14 bits, so it ends after 1024 bars of 4/4.
- A MIDI timecode quarter-frame message comes four times a frame, and a whole position takes eight of them, two frames: 66.7 ms at 30 fps.
- Two free-running audio clocks 100 ppm apart are 30 ms apart after 5 minutes (1440 samples at 48 kHz).
- A tempo ramp is an integral, not an average. A linear ramp over `T` ticks lasts `T * 60 / (ppqn * (b1 - b0)) * ln(b1 / b0)` seconds: four beats from 120 to 60 bpm take 2.773 s, not the 2.667 s of a steady 90.
- Audio made to fill the same beats at a new tempo is `oldBpm / newBpm` as long. By playback rate alone that also changes the pitch by `12 * log2(newBpm / oldBpm)` semitones: 120 to 90 is a third longer and 5 semitones down.

## Joining two clocks (added)

- **One master, named in the design.** The others are computed from it or corrected towards it. In a page that plays audio it is the `AudioContext`; `performance.now()`, timers and animation frames only decide when to look at it.
- **Compute a position from the anchor each time; never add up steps.** A sum of rounded steps drifts.
- **Tell the four faults apart by how the error moves:** constant is an offset (latency, a wrong first beat); growing evenly is a rate (a wrong sample rate, a rounded bpm, two devices); random is jitter (the time a callback ran used as the time of the event); a jump is a missed seek, loop or tempo change.
- **A tempo from one interval is noisy.** Pulses 1 ms early or late make 120 bpm read as 114.5 to 126. Smooth over many pulses, and follow the count of pulses for the position, never the smoothed tempo.
- **Position and rate are two messages.** A song position is for a stopped receiver: it moves there and waits for "continue". Clock pulses after a seek or a loop, without a new position, leave it at the wrong beat.
- **Web MIDI times are `performance.now()` milliseconds, audio times are `AudioContext` seconds.** Convert with `audioContext.getOutputTimestamp()`, and read an incoming message's `timeStamp`, not the time its handler ran. Give `send()` a time ahead, as the audio scheduler does.
- **A page cannot be on word clock or join a UDP multicast group.** The operating system or a helper program does that. Web MIDI needs a permission and is not in every browser.

## The grid follows the audio, or the audio follows the grid

Decide which of the two moves before writing code (guide):

| Goal                                                | What moves                               | The audio is placed by |
| --------------------------------------------------- | ---------------------------------------- | ---------------------- |
| Bar lines follow a recording made without a click   | the tempo map; the audio is not touched  | samples                |
| Bar 1 is on the first downbeat                      | the song's start or the first tempo      | samples                |
| A loop or stem follows the song's tempo             | the audio, by a stretch                  | ticks                  |
| One late note, or a passage that drifts             | the audio, between points that are fixed | ticks                  |
| A drum take on several microphones, without stretch | slices, cut and moved                    | samples or ticks       |

### What a clip holds on to (guide, Ticks and Samples)

| Timebase | The clip keeps    | When the tempo changes                         | Usual default for |
| -------- | ----------------- | ---------------------------------------------- | ----------------- |
| Samples  | its place in time | it stays, and the bar lines move past it       | audio             |
| Ticks    | its bar and beat  | it moves, so that it still starts on that beat | MIDI              |

- **The timebase belongs to the track,** and the user can switch it.
- **While a tempo map is being fitted to a recording, the recording must stay where it is: samples.** Placed by ticks it jumps to the new bar 1 as the grid is moved, which looks as if the editor had moved the start of the clip to the point the user marked. By the same rule (added) the fit then chases itself.
- **Ticks alone move only the start of an audio clip.** The audio inside keeps its speed; following the tempo inside the clip takes a stretch as well. These are two separate options, not one.
- Ticks on audio are for material that is to follow later tempo changes, such as a drum loop.

### Bar 1 on the first downbeat (guide, Putting Bar 1 on the Downbeat)

A recording usually has a count-in, noise or a pickup before its first downbeat, so 0 s is rarely bar 1.

1. The recording is on the samples timebase, so that it stays while the bars move.
2. Find the exact time of the downbeat, from a detected transient and not by eye.
3. Move the **song start**, the point where bar 1 begins, to that time. Choose whether what is already placed on bars moves with it.
4. Only then set the tempo, so that the later bar lines land on downbeats too.

**Moving the song start and renumbering the bars are two operations.** The first moves the grid in time. The second changes only the numbers (the downbeat is bar 5 after a four-bar intro) and moves nothing.

### Tempo from points in the audio (guide, Identify Beat and Mapping a Free-Time Performance)

The user says "this point in the audio is bar 5, beat 1". The editor keeps that pair as a marker and works out the tempo from the marker before it: `bpm = 60 * quarters / (time - timeBefore)` (the formula is added).

- **The order:** samples timebase, bar 1 on the downbeat, one marker at a later downbeat, then listen with the click. Where the click drifts, add a marker at a downbeat there.
- **Take a downbeat several bars away.** The farther apart two markers are, the less an error in placing one changes the tempo. At 120 bpm, 10 ms late over one beat gives 117.6 bpm, and over four bars of 4/4 119.85 (added).
- **A selected phrase gives both points at once (lecture deck):** select exactly 1, 2 or 4 bars and name the bar and beat of its start and its end. That is also how the tempo of a sample itself is found.
- **A performance that speeds up and slows down needs a marker on every downbeat,** or on every beat where the tempo moves inside the bar. One marker at the end gives the average tempo: the last bar line is right and the ones between drift from the downbeats.
- **Detection proposes, the user decides.** Even the automatic pass is told the time signature and the bar and beat of both ends of the passage (or the end is tapped in), starts exactly on the attack of a downbeat, and has a choice of what to listen for (kick and bass, cymbals, a full mix), of one marker per bar or per beat, and of the sensitivity.
- **The check is by ear:** play with the click on, and drag each marker that sounds early or late.
- **Afterwards whatever is on ticks follows the band:** the grid, the quantize, and MIDI that is played or drawn. That is what the map is for, so notes that keep seconds inside their clip would lose it.
- **A marker that is dragged keeps its bar and beat and gets another time,** and the tempo before it is worked out again. The tempo after it has to be worked out too, or every later marker leaves its place in the audio (added; the lesson names only the one before).
- **Markers and tempos typed by hand do not mix in one song:** adding a marker turns the tempos there are into markers. In terms of this project (added): the markers and the tempo list say the same thing, so one is the owner and the other is computed (`state-ownership`).

### Stretching the audio (guide, Elastic Audio Algorithms)

A stretch finds the hits in a clip and stretches or squeezes the audio between them. It is switched on per track, beside the timebase:

| Timebase | Stretch | What stretches the audio                                                |
| -------- | ------- | ----------------------------------------------------------------------- |
| Samples  | on      | an edit only: a warp, an audio quantize, a trim that changes the length |
| Ticks    | on      | the same edits, and every tempo change                                  |
| Ticks    | off     | nothing: a tempo change moves the start of the clip                     |

- **No one algorithm fits all material.** Choices are by what is on the track: a full mix (the length of the analysis window matters: about 30 to 40 ms in general, 20 or less for percussion, 60 or more for pads), sharp hits (the attacks stay, and the gap after each is filled), a single voice (the pitch is followed and the formants kept), or tape speed (time and pitch together, which is what `playbackRate` does).
- **Live or rendered.** Live follows each change at once and costs CPU while playing. Rendered writes new audio after each change. Always render from the original audio, never from the last render, or the artifacts add up.
- **A clip that is stretched says so** on the clip.
- **An edge drag that stretches is another tool than a trim (lecture deck):** the trim changes how much of the audio is played, the stretch keeps what is played and changes its length, for example to end a phrase on a bar line. One drag cannot guess which is meant.
- **Pitch is a setting of its own (lecture deck):** a loop is transposed in semitones and cents, and its formants moved, without a change of its length. Tape speed is the one kind where the two are linked.
- **Volume and pan automation follows a tempo change on ticks, and not a warp made by hand.** A stretch design has to answer this for fades and envelopes too (added).

### Warp points (guide, Warp View in Pro Tools)

Two kinds of point, and they are not the same data:

- An **event** is a hit the analysis found. It says where something is in the audio and holds nothing.
- A **pin** is set by the user. It ties a point of the audio to a point of the timeline.

Dragging an event stretches the audio between the pins around it:

| Pins               | What stretches               | Used to                                             |
| ------------------ | ---------------------------- | --------------------------------------------------- |
| one, at an end     | the whole clip, evenly       | fit a clip to the grid from its first downbeat      |
| one, in the middle | both sides, evenly around it | keep a downbeat inside the clip where it is         |
| two                | only what is between them    | move one late note and nothing outside the two pins |

- **To fit a song to an even grid:** pin the first downbeat on its bar line, drag the next downbeat to the next bar line, and set another pin at each downbeat where the tempo of the performance changes.
- **Moving a pin along the audio without stretching is an operation of its own,** to correct a pin that was set beside the hit.
- **This is the marker list of the section above turned round (added).** Both are pairs of a time in the audio and a place on the timeline. Bar and beat markers move the grid to the audio, pins move the audio to the grid. Between two pins the speed is `source seconds / timeline seconds`, constant, as the tempo is between two markers.

### Moving slices without a stretch (guide, Beat Detective)

A take is cut at each hit and the pieces are moved to the grid. The hits keep their sound, because nothing is stretched. It suits sharp attacks; soft ones (voices, strings) need the stretch.

1. **Select all tracks of the take together,** so that they are cut at the same points. The first hit found on each beat sets the cut: the close microphones decide and the overheads follow.
2. **Say what the passage is:** its time signature, the bar and beat of both ends, and the smallest note played in it.
3. **Cut** where the detected hits are, one trigger per hit and no other.
4. **Move** the pieces, to the grid or to a groove taken from another part, by a chosen strength: at less than all of it, part of the player's timing stays.
5. **Close the gaps** the moves leave, by lengthening the pieces, with a crossfade if wanted.

Two things to plan for (added): a piece that moves earlier runs into the end of the one before it, and overlapping clips on a track are refused here, so the piece before is shortened in the same edit; and the whole operation on all tracks is one undo step.

### A recording locked to the song's grid (guide, Audio Remixing, steps 1 to 3)

The reverse of mapping a performance: the song has its tempo, and a song, a stem or a loop with another one is fitted to it.

1. Set the song's tempo and grid first, with a click.
2. Cut the clip at its first real downbeat, with snapping off: finished recordings nearly always have silence or a pickup before it. Then snap the clip's start to a bar line.
3. Only then switch the track to ticks and turn the stretch on, with the algorithm for that material.

The cut comes before the snap because a clip snaps by its start: with the silence still in it, the silence is on the bar line and the downbeat is not. For the stretch, the clip then has to say how many beats it holds, or its own tempo (added): the speed is `songBpm / clipBpm`.

What else follows (added):

- **Build a map from the beat times, one tempo per beat interval, unrounded:** `bpm = 60 / (next - this)`. The errors of the detected beats then stay in place. Rounding the tempos to whole numbers makes the beats drift from the audio.
- **Beat detection fails in known ways:** half or double tempo, the right beats with the wrong "one", a missed or doubled beat, a loose first beat. Give the user a way to correct each. A missed beat is one interval at half the tempo.
- **The time before the song start needs a tempo too,** and a readout has to say something there (a bar 0, or negative bars).
- **All microphones of one take get the same stretch as well as the same cuts,** or their phases no longer agree.
- **`playbackRate` is not a stretch that keeps the pitch.** On an `AudioBufferSourceNode` it changes both.

## Here: who owns what

- **The arrangement is the one owner of tempos and time signatures (maintainer, 2026-12-26).** Read `arrangement.musicalTime`, change it with `arrangement.setMusicalTime()`. `engine.setTempo()` and the properties of `<daw-editor>` are requests to it. The engine tells the adapter; nobody reads a tempo from an adapter. `packages/engine/src/musicalTime.ts`, `packages/engine/CLAUDE.md`.
- **Convert with core's `tempoOf(musicalTime, ppqn)`,** or `TempoMap` for more (`packages/core/src/tempoMap.ts`). `60 / bpm` in a new place is a bug as soon as there are two tempos. The map does steps, linear ramps and curves exactly in both directions, and is immutable: whoever keeps one gets the next one from its owner.
- **`bpm` counts quarter notes, in every time signature.** A tick is `1 / ppqn` of a quarter; the beat of 6/8 is an eighth, `ppqn / 2` ticks.
- **A tick needs its ppqn.** The native transport counts 960 and the Tone.js adapter 192 unless the app sets another, and React's clip snapping core's `PPQN` of 192. Take the engine's; never write the number.
- **Round once, at the edge.** `secondsToTicksExact` for a position between ticks, `secondsToTicks` for a whole one (`packages/transport/CLAUDE.md`, "Dual Coordinate System"). Clip times are compared on the grid of `packages/core/src/clipTime.ts` (root `CLAUDE.md`, "Clip-Time Math").
- **A time signature starts on a bar line of the one before it, or is refused:** core's `meterEntriesProblem` (`packages/core/src/utils/tempoMeterRules.ts`).
- **The native transport's clock is the audio context's frame count** (`packages/transport/src/core/clock.ts`). The timer only wakes the scheduler, and a sound starts at a time worked out from the clock's anchor. An event time goes through `Clock.toAudioTime()`.
- **Tone.js fires on whole ticks,** so what starts near the playhead is decided in ticks: `packages/playout/src/transportTicks.ts`. Tone's own `getTransport().bpm` does not follow the arrangement.
- **What is heard is later than what is scheduled.** The playhead and takes count the latency: `packages/core/src/utils/latency.ts`, `packages/engine/src/latency.ts`.

## Here: what stays put when the tempo changes

An audio clip with a `startTick` is on the ticks timebase without a stretch. There is no samples timebase to choose while an engine plays: the engine gives every clip a tick (`packages/engine/CLAUDE.md`). An editor for fitting a grid to a recording needs one first (#1062).

| Thing                                 | Keeps                     | Consequence                                                                |
| ------------------------------------- | ------------------------- | -------------------------------------------------------------------------- |
| The start of a clip (`startTick`)     | its beat                  | `start` in seconds is worked out again                                     |
| `duration` and `offset` of a clip     | seconds                   | clips that touch overlap at a faster tempo and leave a gap at a slower one |
| The sound in an audio clip            | its own speed             | nothing is stretched                                                       |
| Notes in a MIDI clip (`MidiNoteData`) | seconds from the clip     | the clip starts on its beat, its later notes do not stay on theirs         |
| The loop                              | its beats                 | `packages/engine/src/loopRegion.ts`                                        |
| An annotation                         | beats if it is tick-based | one with seconds alone keeps its seconds                                   |
| The playhead of a playing transport   | its second                | it is on another beat after the change                                     |

A new kind of thing on the timeline gets a row in this table in its design. When a value has seconds and ticks, one is the source and the other is computed from it.

## Here: tempo from outside

- **A beat map:** core's `detectMeterChanges(beats, firstBeatTick, ppqn)` turns numbered beats into time signatures. It counts every beat as a quarter, so 6/8 tracked in eighths comes out as 6/4, and a missed beat as a bar of 3/4. The worked example, with the bar before the first downbeat, is `examples/dawcore-native/beat-map-grid.html`; the formula is in `packages/dawcore/notes/tempo-and-midi.md`, "Variable Tempo".
- **No song start:** tick 0 is 0 s and bar 1, with no offset and no renumbering. So the example does the reverse of the guide: it moves the recording later, until its first downbeat is on a bar line, and leaves empty bars before it.
- **A MIDI file:** `packages/dawcore-midi/src/parseMidiFile.ts` gives the notes in seconds, with all the file's tempos worked in, but reports only its first tempo and first time signature. The song's grid therefore does not fit a file with several.
- **A clip under a changing tempo is drawn in stretches** (`ClipSegment`, `packages/core/src/clipSegments.ts`): waveform, notes and spectrogram take the same ones.

## Not here

Do not assume any of these exists. Each is a feature to design (`design-proposals`), not a detail to fill in:

- MIDI clock, song position or MIDI timecode, in or out; Web MIDI at all; tempo shared over a network; a ruler or readout in frames per second.
- Any correction between two audio clocks.
- A song start other than 0 s, or a bar number other than 1 at tick 0.
- Markers that tie a time in the audio to a bar and beat. The nearest thing is a list of tempos worked out beforehand and given to `setMusicalTime()`.
- Beat or tempo detection: a beat map comes from an outside tool.
- Time stretch, detected hits, warp points, or a clip that says whether it follows beats or seconds (#1062, and #1384 for a tempo change while audio plays).
- Snapping and a ruler on several tempos in React: `BeatsAndBarsProvider` has one `bpm`. `<daw-editor>` has them only when the page sets `secondsToTicks` and `ticksToSeconds`.

## Tests that find timing bugs

- Use two tempos and a ramp, a signature that is not 4/4, and a ppqn other than 960. At one tempo of 120 bpm in 4/4 most wrong conversions pass.
- Check a late position (minutes in) as well as an early one: a wrong rate is invisible in the first bar.
- Check seek, loop wrap, pause and resume, and a tempo change, each after the others.
- Compare a formula with an independent sum of small steps, not only with its own inverse.
- What is heard is measured, not read from the schedule: `e2e/dawcore-tempos.spec.ts` compares both adapters, and the skill `browser-probes` says how to tap the audio.
