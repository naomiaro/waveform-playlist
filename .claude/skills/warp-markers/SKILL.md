---
name: warp-markers
description: Use when designing, building or reviewing time stretch or warping of audio clips - warp markers or pins, a clip that follows the song's tempo, a stretch by dragging a clip's edge, audio quantize, pitch shift, choosing a stretch algorithm or library, live against rendered stretch, or fitting a loop, stem or finished song to the grid (#1062, #1384).
---

# Warp markers and time stretch

**None of this is built.** Audio clips play at their own speed. This skill holds what is known for the day it is designed: the direction in #1062, what the lessons say, and what in the code a design has to answer. Read `tempo-and-clocks` first (timebases, who owns the tempo), and #1062 before any design text.

Where a statement comes from:

- **(guide)**: lessons of [Tempo Mapping and Warping](https://midimaze.com/articles/tempo-mapping-and-warping-module-intro), whose text the maintainer pasted on 2026-12-27: "Elastic Audio Algorithms", "Warp View in Pro Tools", steps 1 to 3 of "Audio Remixing with Elastic Audio, TCE Trim, and Soundbase", and the slides of the Elastic Audio lecture deck. Each section names its own. They describe how one editor works, not a rule.
- **(added)**: general knowledge, in none of them. Check it before building on it.
- **(here)**: read in this repository. Paths are from its root.

## Is a stretch the right tool?

- The recording has its own tempo and the song may follow it: move the grid, `beat-detection`.
- Drums and other sharp attacks: cutting and moving the pieces keeps the sound of the hits (`beat-detection`, "Moving slices without a stretch").
- The song has its tempo and the audio must follow, or one soft note is late: stretch, this skill.

## Stretching the audio (guide, Elastic Audio Algorithms)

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

## Warp points (guide, Warp View in Pro Tools)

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
- **This is the marker list of the skill `beat-detection` turned round (added).** Both are pairs of a time in the audio and a place on the timeline. Bar and beat markers move the grid to the audio, pins move the audio to the grid. Between two pins the speed is `source seconds / timeline seconds`, constant, as the tempo is between two markers.

## A recording locked to the song's grid (guide, Audio Remixing, steps 1 to 3)

The reverse of mapping a performance: the song has its tempo, and a song, a stem or a loop with another one is fitted to it.

1. Set the song's tempo and grid first, with a click.
2. Cut the clip at its first real downbeat, with snapping off: finished recordings nearly always have silence or a pickup before it. Then snap the clip's start to a bar line.
3. Only then switch the track to beats and turn the stretch on, with the algorithm for that material.

The cut comes before the snap because a clip snaps by its start: with the silence still in it, the silence is on the bar line and the downbeat is not. For the stretch, the clip then has to say how many beats it holds, or its own tempo (added): the speed is `songBpm / clipBpm`.

## The data (added)

- **A pin is a pair: a time in the source and a place on the timeline.** In a clip that follows the tempo the place is in beats, so a tempo change needs no write to the pins.
- **Both sides rise from pin to pin.** Two pins at one source time or one place, or pins that cross, have no speed between them. Refuse them at the door, as overlapping clips are.
- **Detected hits are a result of the analysis, kept with the source.** Pins are the user's, kept in the clip and in its undo steps. A hit that is dragged becomes a pin.
- **The speed between pins is computed, never stored** (`state-ownership`).

## Who holds what (maintainer, 2026-12-27)

**The song (the `Arrangement`) is the only owner of tempo and time signatures** (`tempo-and-clocks`). Pins never touch the song's tempo: they belong to the clip, and the audio's original tempo beside them, on the clip or its source. "Set the song's tempo from this clip" and "fit this clip to the song" are commands that write one or the other, in one undo step.

How others hold it, read in their source on 2026-12-27, not run:

| Project                                                                       | On the clip or its audio                                                                                                                                                               |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Nota](https://github.com/nota-daw/nota) (`WarpMarker`)                       | a list of pins, a frame of the source and a beat; a switch, a mode; the window that is played, held apart from the pins, so a trim leaves them; pins stay when warping is switched off |
| [openDAW](https://github.com/andremichelle/openDAW)                           | pins (a position in ticks, seconds of the file); the detected hits on the audio file; two pins at one position are refused; the first pins are made from the tempo of the sample       |
| [Zrythm](https://gitlab.zrythm.org/zrythm/zrythm) (`ContentTimeWarp`)         | per clip: follows the song, plays as the source, or is warped by hand; the tempo of the source is kept with the audio for good, 0 when it is not known                                 |
| [SoundCraft](https://github.com/storytold/soundcraft)                         | one ratio per clip, worked out from the tempo and the length the clip had first, not from the last ratio; no pins yet                                                                  |
| [DAWproject](https://github.com/bitwig/dawproject) (`Warps`, exchange format) | two or more pins, a time in the clip and a time in its content, straight between them; the tempos are on the arrangement; the original tempo of the audio is not in it                 |

What a design takes from it:

- **The played window (offset and length) is held apart from the pins.** A trim, a split or an undo of one then does not rewrite the other.
- **Switching warping off keeps the pins,** so switching it on again brings the work back.
- **The original tempo is kept as a fact of the audio, "not known" included.** Ratios are computed from it each time: a ratio computed from the ratio before it drifts.
- **A tempo change writes no pin,** as pins are in beats. A rendered stretch is a cache and is made again.

## Here: what a design has to answer

- **A clip's `duration` is both its length on the timeline and the length of source it plays.** The source limit (`offset + duration` against `sourceDuration`, `packages/core/src/clipTime.ts`), trims, splits and the peaks all count on it. Under a stretch these are two lengths.
- **A split keeps the sound on both sides:** each half needs the pins on its side and one at the cut. A trim must not move the pins.
- **Drawing is nearly there.** `ClipSegment` (`packages/core/src/clipSegments.ts`) maps stretches of a clip to pixels, for the waveform, the notes and the spectrogram, in use for a changing tempo in beats mode. Pins give another list of the same shape.
- **Playing is not.** The native transport starts buffer sources with no rate, and `playbackRate` changes the pitch. The one stretch that keeps the pitch is the browser's own on the media element (`preservesPitch`; `MediaElementProvider` and `<daw-player>`), for a single file.
- **Both adapters and both exports play the same stretch,** and both editors behave the same (`shared-code`).
- **Whatever reads a clip's sound at a time** needs the way through the pins: fades, the start in the middle of a clip, a loop wrap, a take's place.
- **A stretch has latency and a cost per clip.** Say in the design whether it runs live in a worklet or renders ahead, and what plays until a render is done.

The timebase is chosen per track, with a default from what the editor draws evenly (`ClipTrack.timebase`, skill `tempo-and-clocks`). Open, for the maintainer (#1062): which stretch, and where it runs.

## Libraries (looked up 2026-12-27)

| Library                                                                                          | Licence                                                                    | In a page                                                        |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch) (named in #1062) | MIT                                                                        | official build for an AudioWorklet, `signalsmith-stretch` on npm |
| [SoundTouchJS](https://github.com/cutterbl/SoundTouchJS)                                         | MPL-2.0 (`@soundtouchjs/audio-worklet`); the older `soundtouchjs` LGPL-2.1 | an AudioWorklet                                                  |
| [Bungee](https://github.com/bungee-audio-stretch/bungee)                                         | MPL-2.0                                                                    | C++; no build for a page found                                   |
| [Rubber Band](https://github.com/breakfastquay/rubberband)                                       | GPL-2.0                                                                    | builds by others; the licence does not fit a library under MIT   |

**Signalsmith Stretch 1.3.2 was run** (a throwaway script, not a test here: an `OfflineAudioContext` at 48 kHz in Playwright's Chromium, Firefox and WebKit, the same results in all three):

- **Its `schedule({ output, input, rate })` is a pin:** a time in the output, a time in the source, and the speed from there. Pins at 0, 4 and 8 s of a source with a click every half second, placed at 1, 6 and 9 s: every click was within 2.5 ms of its place, **with the wrapper corrected**.
- **As published it cannot hold two changes ahead:** each new one drops those before it. Known upstream with the fix ([#36](https://github.com/Signalsmith-Audio/signalsmith-stretch/issues/36)). A node made with `numberOfInputs: 0` falls silent at its first idle block (same report): give it one input and connect nothing.
- **Pitch:** 440 Hz at a speed of 0.8 came out at 440.4 Hz, 1.6 cents sharp. Reports upstream: [#33](https://github.com/Signalsmith-Audio/signalsmith-stretch/issues/33), [#35](https://github.com/Signalsmith-Audio/signalsmith-stretch/issues/35).
- **Two channels of one node keep their offset; two nodes do not.** Noise and its copy 1 ms later, at 0.8: correlation 1 in one node, 0.1 in two. Tracks of one take, each with a node of its own, would lose their phase. Noise is the hardest case; music was not tried.
- **Speed:** 10 s of one channel rendered in about 0.08 s on one Mac.
- Read, not run: the README finds a stretch best between 0.75 and 1.5 times; the worklet is built from the text of its own functions, which an app's bundler can break (#36); source added in several pieces can be read wrongly (#22, #38); the npm package has no licence file (#29).

## Tests (added)

- A click at each beat of the source: after the stretch, measure where the clicks are in the rendered audio, against the grid.
- A steady sine: its frequency stays when the length changes, to a few cents.
- A speed of 1 gives the source back, and pins that change nothing change no sample.
- Two microphones of one take, stretched alike: their difference stays as it was. All tracks of a take get the same pins, or their phases no longer agree.
- Split, trim, undo and a tempo change, each after the others, with the clicks measured again.
