---
name: tempo-and-clocks
description: Use when changing, designing or reviewing code that converts between seconds, samples, ticks, beats and bars, or that decides what moves when a tempo changes - a tempo map, a tempo ramp, a time signature list, the metronome, beat snapping, the beats ruler, MIDI note times or a MIDI file's tempo - when adding sync with something outside the page (MIDI clock, song position, timecode, a second audio device), and when two things that should line up drift, jitter or sit at a constant offset. For a tempo map worked out from a recording use beat-detection, for time stretch warp-markers.
---

# Tempo and clocks

**Name the clock first.** A value in seconds, samples, ticks or frames means something only next to the clock it was counted on, and most timing bugs join two of them without a conversion.

Where a statement comes from:

- **(guide)**: one of the two guides, [Clocking](https://midimaze.com/articles/clocking-midi-and-word-clock) and [Tempo Mapping and Warping](https://midimaze.com/articles/tempo-mapping-and-warping-module-intro). Both are overview pages (read on 2026-12-27). Of the lessons they list, "Ticks and Samples", "Putting Bar 1 on the Downbeat", "Analog Clock Triggers, Dividers, and Reset", "MIDI Beat Clock and Song Position Pointer" and "Word Clock and Digital Audio Sample Synchronization" were read for this skill, pasted by the maintainer ("Pulses Per Quarter Note" is in the skill `ppqn`). The one on MIDI timecode was not.
- **(added)**: general knowledge that is in neither guide. Check it against the specification before building on it.
- **(here)**: read in this repository. Paths are from its root.

## Three kinds of clock (guide)

| Kind              | Examples                                                       | Follows the tempo | Says where in the song                                                                  |
| ----------------- | -------------------------------------------------------------- | ----------------- | --------------------------------------------------------------------------------------- |
| Musical tempo     | analog pulses (1, 2 or 4 PPQ), MIDI clock (24 PPQ), DAW ticks  | yes               | analog: no, it needs a separate reset. MIDI clock: only with a song position message    |
| Musical, by peers | a tempo and beat phase shared over the local network           | yes               | the phase in the beat and the bar, no bar number                                        |
| Absolute time     | SMPTE and MIDI timecode, 24, 25, 29.97 or 30 frames per second | no                | yes, as hours, minutes, seconds and frames; no tempo, no bars                           |
| Audio samples     | word clock and its network equivalents, at the sample rate     | no                | no, and it runs while the transport is stopped. It only says when a sample is converted |

PPQ is pulses per quarter note (skill `ppqn`). No kind replaces another: a shared sample clock stops two devices from slipping apart and does not start them together; timecode puts them at the same place and says nothing about beats.

**A pulse has no place in it (guide, Analog Clock Triggers).** Each rising edge moves a sequencer on by one step. When the pulses stop at step 11 and come back, it goes on at step 12, wherever the song is. So a clock always comes with a second signal, a reset to step 1, and a clock divided by 16 needs the reset to know which pulse begins the bar. The same holds for any stream of ticks handed to another part of a program: send the place as well.

### MIDI clock messages (guide, MIDI Beat Clock)

| Bytes        | Message       | What a receiver does                                                                     |
| ------------ | ------------- | ---------------------------------------------------------------------------------------- |
| `F8`         | clock         | counts one of 24 pulses to a quarter note                                                |
| `FA`         | start         | goes to the beginning, and plays from **the next clock**                                 |
| `FB`         | continue      | plays from where it stands, from the next clock                                          |
| `FC`         | stop          | stops at once and stays there                                                            |
| `F2 lsb msb` | song position | while stopped, goes to `msb * 128 + lsb` 16ths from the beginning; a `FB` then starts it |

- **The first clock after a start is the first beat, not one pulse after it.** Counting it as pulse 1 puts everything a pulse late, 20.8 ms at 120 bpm (arithmetic added).
- None of these has a channel: everything on the port gets them.
- **Many hardware step sequencers ignore song position.** For those only a start from the beginning, or playing on from a bar line, keeps the pattern on the beat.
- Added: a song position counts 16ths, not bars. Bar 2 is 16 in 4/4 and 12 in 3/4. A place between two 16ths cannot be sent: send the next 16th, and the `FB` in time for it.

### Two audio devices (guide, Word Clock)

- **Two devices on their own clocks never run at the same rate.** At 48,000.0 and 48,001.2 Hz one sample is too many every 0.83 s (added), and each is a dropped or repeated sample: a click.
- **One leader, and every other device follows it,** over a cable of its own, inside a digital audio connection, or over the network.
- **It has nothing to do with the song.** Play, stop and the tempo change nothing about it. In a page this is the case of a microphone on one device and speakers on another.

What to correct in the guide (added):

- Network audio clocks (PTP) exchange timestamps. They are not a square wave at the sample rate, as the guide's list reads.
- "29.97" is 30000/1001. Drop-frame skips frame numbers, not frames: 108 numbers an hour. Without it the shown time falls 3.6 s behind in an hour. MIDI timecode has four rate codes (24, 25, 30 drop, 30), so none of them says "29.97 non-drop".

## Numbers

Formulas (added; the MIDI message sizes and counts were checked against the [summary of MIDI 1.0 messages](https://midi.org/summary-of-midi-1-0-messages) and [MIDI timecode](https://en.wikipedia.org/wiki/MIDI_timecode), not the full specification, which is for members):

- Ticks per MIDI clock pulse are `ppqn / 24`: 40 at 960, 8 at 192.
- Song position counts 16ths from the start: `tick = position * ppqn / 4`. It has 14 bits, so it ends after 1024 bars of 4/4.
- A MIDI timecode quarter-frame message comes four times a frame, and a whole position takes eight of them, two frames: 66.7 ms at 30 fps.
- Two free-running audio clocks 100 ppm apart are 30 ms apart after 5 minutes (1440 samples at 48 kHz).
- A tempo ramp is an integral, not an average. A linear ramp over `T` ticks lasts `T * 60 / (ppqn * (b1 - b0)) * ln(b1 / b0)` seconds: four beats from 120 to 60 bpm take 2.773 s, not the 2.667 s of a steady 90.
- Audio made to fill the same beats at a new tempo is `oldBpm / newBpm` as long. By playback rate alone that also changes the pitch by `12 * log2(newBpm / oldBpm)` semitones: 120 to 90 is a third longer and 5 semitones down.

## Joining two clocks (added)

- **One master, named in the design.** The others are computed from it or corrected towards it. In a page that plays audio it is the `AudioContext`; `performance.now()`, timers and animation frames only decide when to look at it.
- **Compute a position from the anchor each time; never add up steps.** A sum of rounded steps drifts.
- **Tell the four faults apart by how the error moves:** constant is an offset (latency, a wrong first beat); growing evenly is a rate (a wrong sample rate, a rounded bpm, two devices); random is jitter (the time a callback ran used as the time of the event); a jump is a missed seek, loop or tempo change.
- **A tempo from one interval is noisy.** An interval between two MIDI clocks that is 1 ms too long or too short makes 120 bpm read as 114.5 or 126. Smooth over many pulses, and follow the count of pulses for the position, never the smoothed tempo.
- **Position and rate are two messages.** A song position is for a stopped receiver: it moves there and waits for "continue". Clock pulses after a seek or a loop, without a new position, leave it at the wrong beat.
- **Web MIDI times are `performance.now()` milliseconds, audio times are `AudioContext` seconds.** Convert with `audioContext.getOutputTimestamp()`, and read an incoming message's `timeStamp`, not the time its handler ran. Give `send()` a time ahead, as the audio scheduler does; a time of 0 or in the past is sent at once, so a stop or a seek has to take back what is still waiting. `clear()` is meant for that ([Web MIDI](https://webaudio.github.io/web-midi-api/)), but Chrome and Edge do not have it (MDN's compatibility data, 2026-12-27; not tried): send only a short time ahead.
- **Clock messages can arrive in the middle of other messages** and are delivered as they come. Whether pulses go on while stopped is in none of the pages read: a receiver must take both, and must not move on pulses while it is stopped.
- **A page cannot be on word clock or join a UDP multicast group.** The operating system or a helper program does that. Web MIDI needs a secure page and the user's permission, and is [not in every widely used browser](https://developer.mozilla.org/en-US/docs/Web/API/Web_MIDI_API).

## The grid follows the audio, or the audio follows the grid

Decide which of the two moves before writing code (guide). Working out the grid from the audio is the skill `beat-detection`; moving or stretching the audio is `warp-markers`.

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

What else follows (added):

- **The time before the song start needs a tempo too,** and a readout has to say something there (a bar 0, or negative bars).
- **`playbackRate` is not a stretch that keeps the pitch.** On an `AudioBufferSourceNode` it changes both.

## Here: who owns what

- **The arrangement is the one owner of tempos and time signatures (maintainer, 2026-12-26).** Read `arrangement.musicalTime`, change it with `arrangement.setMusicalTime()`. `engine.setTempo()` and the properties of `<daw-editor>` are requests to it. An editor keeps no tempo beside it (maintainer, 2026-12-27): `<daw-editor bpm>` sets the arrangement there is, and one handed in plays at its own tempo, or at 120. With several tempos the editor's `bpm` is ignored with a warning. A tempo change is an undo step only when asked (`{ undoable: true }`), and such a step is undone only at rest. A React component reads the tempos with `useMusicalTime(arrangement)`. The engine tells the adapter; neither the engine nor an editor reads a tempo from one (the WAM bridge asks the native transport). `packages/engine/src/musicalTime.ts`, `packages/engine/CLAUDE.md`.
- **Convert with core's `tempoOf(musicalTime)`,** which gives `beatToSeconds`, `secondsToBeat` and `bpmAt` (`packages/core/src/tempoMap.ts`). `60 / bpm` in a new place is a bug as soon as there are two tempos. The map does steps, linear ramps and curves exactly in both directions, and is immutable: whoever keeps one gets the next one from its owner.
- **`bpm` counts quarter notes, in every time signature.** The beat of 6/8 that a musician counts is an eighth, 0.5 here.
- **The song is counted in beats (maintainer, 2026-12-28).** A beat is a quarter note from 0, a number that can be a fraction: `startBeat`, `durationBeats`, `endBeat`, `TempoChange.beat`, `MeterChange.beat`. It means the same with every engine and without one, so an arrangement is complete before its first engine, and attaching one converts nothing. Ticks are for whoever counts them: the skill `ppqn`.
- **Beats are compared and added on a grid,** `beatUnits` and `beatOfUnits` in `packages/core/src/beatTime.ts` (322,560 to the beat), as seconds are on theirs. Work out the seconds or the ticks of each END from its own units, never from a sum of beats: `start + length` in doubles puts an end a hair off the start of the next clip.
- **A beat from the app is checked with `beatProblem`,** and what `setMusicalTime()` takes with `musicalTimeProblem`. Lengths and places as Tone.js writes them are read by `notationToBeats('8n.')` and `positionToBeat('2:1:0', musicalTime)`; a stored field takes numbers only.
- **Round once, at the edge.** In the transport, `secondsToTicksExact` for a position between ticks, `secondsToTicks` for a whole one (`packages/transport/CLAUDE.md`, "Dual Coordinate System"). Clip times are compared on the grid of `packages/core/src/clipTime.ts` (root `CLAUDE.md`, "Clip-Time Math").
- **A place that is found by whole ticks is compared as a whole tick, and sounds at its exact one.** A scheduler's window, the cursor going back, a loop's ends and a jump are whole ticks; a clip's beat need not be. Compared with its fraction, a clip at 960.6 lies before a loop's end at 961: it begins part-way in at the start of its loop on every pass, and is heard for a moment when it follows the loop (`_tickOf` in `packages/transport/src/audio/clip-player.ts`). Every reader of the place uses the same whole tick: with one of them left at the fraction, the clip was found again and played twice.
- **A start is not put on the clip-time grid without its length.** `start + duration` is what is rounded when two clips are compared, so a start rounded alone gives clips of whole bars that overlap by one unit at some tempos (110, 130 bpm) and touch at others (120): test clips that touch at several tempos, over hundreds of bars.
- **A time signature starts on a bar line of the one before it, or is refused:** core's `meterChangesProblem` (`packages/core/src/meterChanges.ts`), with an engine or without.
- **The native transport's clock is the audio context's frame count** (`packages/transport/src/core/clock.ts`). The timer only wakes the scheduler, and a sound starts at a time worked out from the clock's anchor. An event time goes through `Clock.toAudioTime()`.
- **Tone.js calls back on whole ticks,** so our events sit on a whole tick and are given their exact time. Its Transport runs at the arrangement's tempos, for what an app schedules on it in beats; the place of a clip is computed from the audio clock and never from Tone's ticks. `SongTempo`, `packages/playout/src/songTempo.ts` (`packages/playout/CLAUDE.md`, "Tempos and Time Signatures").
- **The tempos change only at rest:** another tempo throws while something plays or waits to, and during a take (`packages/engine/src/arrangement/tempoRefusal.ts`; #1384 for live changes). Time signatures can change at any time.
- **What is heard is later than what is scheduled.** The playhead and takes count the latency: `packages/core/src/utils/latency.ts`, `packages/engine/src/latency.ts`.

## Here: what stays put when the tempo changes

The track says what places its clips: `timebase: 'seconds' | 'beats'` (`packages/engine/CLAUDE.md`, "What places a clip"). A MIDI track is always `'beats'`. An audio track without one goes by the engine's `audioTimebase`: beats where the editor draws even bars (`timelineAxis={beatsAxis}`, `<daw-editor timeline-axis="beats">`), else seconds. In beats nothing is stretched. Fitting a grid to a recording is done with the recording in seconds.

| Thing                                                   | Keeps                                           | Consequence                                                                                                                         |
| ------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| The start of a clip on a track in beats                 | its beat                                        | `start` in seconds is worked out again                                                                                              |
| The start of a clip on a track in seconds               | its place in time                               | `startBeat` is worked out again, and the bar lines move past it                                                                     |
| `duration` and `offset` of an audio clip                | seconds                                         | on a track in beats, clips that touch overlap at a faster tempo and leave a gap at a slower one                                     |
| The sound in an audio clip                              | its own speed                                   | nothing is stretched                                                                                                                |
| The length and offset of a MIDI clip                    | beats                                           | the seconds are worked out again, also when a move takes the clip to another tempo (`packages/engine/src/arrangement/midiClips.ts`) |
| Notes in a MIDI clip (`MidiNoteData`)                   | quarter notes from where the clip's notes begin | their seconds are stored nowhere: `timedNotes` to play them, `beatPixels` to draw them (core)                                       |
| The loop                                                | its beats                                       | `packages/engine/src/loopRegion.ts`                                                                                                 |
| An annotation                                           | beats if it is beat-based                       | one with seconds alone keeps its seconds                                                                                            |
| The selection, the cursor and the place Stop returns to | their beats                                     | `tempoMove` in `packages/engine/src/musicalTime.ts` keeps the exact beat of each, so many changes do not drift                      |

A new kind of thing on the timeline gets a row in this table in its design. When a value has seconds and beats, one is the source and the other is computed from it.

## Here: tempo from outside

- **A beat map:** the skill `beat-detection`.
- **No song start:** beat 0 is 0 s and bar 1, with no offset and no renumbering. So the beat map example (`examples/dawcore-native/beat-map-grid.html`) does the reverse of the guide: it moves the recording later, until its first downbeat is on a bar line, and leaves empty bars before it.
- **A MIDI file:** `packages/dawcore-midi/src/parseMidiFile.ts` gives the notes and every tempo and time signature of the file in quarter notes. A song with no tracks takes those it has not set (`takeMidiTempos`, for both editors; the option `musicalTime`: `'ifUnset'`, `'replace'`, `'region'` for the bars the file covers, `'keep'`), and the notes follow the song's tempo. A song with tracks keeps its own, with a warning when no option was written and the file sets another.
- **A clip under a changing tempo is drawn in stretches** on even bars (`ClipSegment`, `packages/core/src/clipSegments.ts`): waveform and spectrogram take the same ones. Its notes go through `beatPixels`.
- **What is even, time or bars, is the view's choice, and every place on screen goes through its axis** (core's `TimelineAxis`, `packages/core/src/timelineAxis.ts`; React's `useTimelineAxis()`, dawcore's `_axis`). `seconds * sampleRate / samplesPerPixel` in a view is a bug on even bars. A distance in pixels has no length in seconds without its start: `secondsMoved(axis, from, pixels)`. The ruler's `scaleMode` is another choice and says nothing about places.

## Not here

Do not assume any of these exists. Each is a feature to design (`design-proposals`), not a detail to fill in:

- MIDI clock, song position or MIDI timecode, in or out; Web MIDI at all; tempo shared over a network; a ruler or readout in frames per second.
- Any correction between two audio clocks.
- A song start other than 0 s, or a bar number other than 1 at beat 0.
- Beat or hit detection, and markers that tie a time in the audio to a bar and beat (`beat-detection`).
- Time stretch and warp points (`warp-markers`) (#1062), and a tempo change while audio plays (#1384).

## Tests that find timing bugs

- Use two tempos and a ramp, a signature that is not 4/4, and an adapter with a ppqn other than 960. At one tempo of 120 bpm in 4/4 most wrong conversions pass.
- Test even bars in a song of one tempo that is not 120 as well as in one of several: with one tempo `clipSegments` is `undefined` for every clip, which then takes the path of one zoom, `firstTempoZoom(axis, tempos)` and not `axis.samplesPerPixel`.
- Check a late position (minutes in) as well as an early one: a wrong rate is invisible in the first bar.
- Check seek, loop wrap, pause and resume, and a tempo change, each after the others.
- Compare a formula with an independent sum of small steps, not only with its own inverse.
- "Nearest" needs its unit: the nearest line in beats and in time differ where the tempo changes between two lines. Both editors take the nearest on the timeline drawn (core's `nearerLine`).
- Run a rule that walks lines at 1 and at 1000 bpm, the slowest and fastest a song can have (`tempoProblem`), and at a position far past the view, with a time limit: past 2^53 pixels the walk to the next line does not end.
- What is heard is measured, not read from the schedule: `e2e/dawcore-tempos.spec.ts` compares both adapters, and the skill `browser-probes` says how to tap the audio.
