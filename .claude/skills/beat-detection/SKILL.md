---
name: beat-detection
description: Use when working with beats found in a recording - a beat map or .beats file, detectMeterChanges, a tempo map fitted to a performance played without a click, identify-beat markers, finding the tempo of a loop, hit or transient detection, cutting a drum take at its hits, audio quantize by slices, choosing a beat tracker - and when a beat grid does not line up with the audio it came from.
---

# Beat detection and tempo from a recording

**The library detects nothing itself.** A beat map comes from an outside tool, and the library turns it into tempos and time signatures. The rest here is for the day more of it is built. Read `tempo-and-clocks` first (timebases, bar 1 on the downbeat, who owns the tempo).

Where a statement comes from:

- **(guide)**: lessons of [Tempo Mapping and Warping](https://midimaze.com/articles/tempo-mapping-and-warping-module-intro), whose text the maintainer pasted on 2026-12-27: "Identify Beat", "Mapping a Free-Time Performance", "Beat Detective", "Aligning Sheet Music and Audio in the Score Reader", and the slides of the Elastic Audio lecture deck. Each section names its own. They describe how one editor works, not a rule.
- **(added)**: general knowledge, in none of them. Check it before building on it.
- **(here)**: read in this repository. Paths are from its root.

## Hits, beats and downbeats are three things (added)

- A **hit** (onset, transient) is where a sound starts. Many hits are on no beat, and some beats have no hit.
- A **beat** is the regular pulse, with a number in its bar when the tool gives one.
- A **downbeat** is beat 1. Without it there are tempos and no bar lines.

Cutting a take needs hits; a tempo map needs beats; a time signature needs downbeats.

## Tempo from points in the audio (guide, Identify Beat and Mapping a Free-Time Performance)

The user says "this point in the audio is bar 5, beat 1". The editor keeps that pair as a marker and works out the tempo from the marker before it: `bpm = 60 * quarters / (time - timeBefore)` (the formula is added).

- **The order:** samples timebase, bar 1 on the downbeat, one marker at a later downbeat, then listen with the click. Where the click drifts, add a marker at a downbeat there.
- **Take a downbeat several bars away.** The farther apart two markers are, the less an error in placing one changes the tempo. At 120 bpm, 10 ms late over one beat gives 117.6 bpm, and over four bars of 4/4 119.85 (added).
- **A selected phrase gives both points at once (lecture deck):** select exactly 1, 2 or 4 bars and name the bar and beat of its start and its end. That is also how the tempo of a sample itself is found.
- **A performance that speeds up and slows down needs a marker on every downbeat,** or on every beat where the tempo moves inside the bar. One marker at the end gives the average tempo: the last bar line is right and the ones between drift from the downbeats.
- **Detection proposes, the user decides.** Even the automatic pass is told the time signature and the bar and beat of both ends of the passage (or the end is tapped in), starts exactly on the attack of a downbeat, and has a choice of what to listen for (kick and bass, cymbals, a full mix), of one marker per bar or per beat, and of the sensitivity.
- **The check is by ear:** play with the click on, and drag each marker that sounds early or late.
- **Afterwards whatever is on beats follows the band:** the grid, the quantize, and MIDI that is played or drawn. That is what the map is for, so notes that keep seconds inside their clip would lose it.
- **A marker that is dragged keeps its bar and beat and gets another time,** and the tempo before it is worked out again. The tempo after it has to be worked out too, or every later marker leaves its place in the audio (added; the lesson names only the one before).
- **Markers and tempos typed by hand do not mix in one song:** adding a marker turns the tempos there are into markers. In terms of this project (added): the markers and the tempo list say the same thing, so one is the owner and the other is computed (`state-ownership`).

## Tapping, and a long piece in parts (guide, Aligning Sheet Music and Audio)

- **Tap along while it plays,** at a chosen interval (every beat, bar, 2 or 4 bars), and move each tap to the nearest hit. Only within a limit, 260 ms in that lesson: a tap with no hit near it stays where it is.
- **Work from left to right.** "From here on" fits the rest of the piece again and leaves the markers before it alone, for a place where the player changes tempo.
- **Pinning one bar places the bars around it** in proportion.
- **Two things can be wrong, so correct them in order:** first how many bars there are (one missed, one that is two), then where each is. Moving markers does not repair a wrong count.

## From a beat map to a grid (here)

- **A beat map:** core's `detectMeterChanges(beats, firstBeat)` turns numbered beats into time signatures. It counts every beat as a quarter, so 6/8 tracked in eighths comes out as 6/4, a missed beat as a bar of 3/4, and a missed downbeat as one of 7/4. The worked example, with the bar before the first downbeat, is `examples/dawcore-native/beat-map-grid.html`; the formula is in `packages/dawcore/notes/tempo-and-midi.md`, "Variable Tempo".
- **One tempo per beat interval, unrounded:** `bpm = 60 / (next - this)`. The errors of the detected beats then stay in place. Rounding the tempos to whole numbers makes the beats drift from the audio. An interval under 60 ms or over 60 s gives a tempo no song can have (core's `isValidTempo`): drop or merge that beat first.
- **Give all the tempos in one `arrangement.setMusicalTime()`.** One `setTempo()` per beat works out every clip each time.
- **The clip moves with the tempos** when its track is in beats (`timebase`): keep a recording in seconds while its grid is fitted, or set its place from the finished map, not before it.
- **Where the grid and the audio part tells the fault:** a constant offset is the tempo or the place of the lead-in before the first beat; an offset that grows is the tempos of the beats.

## When detection is wrong (added)

- Half or double tempo; the right beats with the wrong "one"; a missed or doubled beat; a loose first beat. Give the user a way to correct each.
- A missed beat is one interval at half the tempo. Check the intervals against their neighbours before building the map, since the list it gives is valid and nothing warns.
- A tool that smooths towards a steady tempo works against a performance that is meant to be free. Try it with the smoothing off.

## Tools outside the page

None was run for this skill; licences and formats were read on 2026-12-27. The licence of a trained model can differ from that of the code.

- [Beat This!](https://github.com/CPJKU/beat_this): the one the example reads. MIT, code and models; its README notes that some of the training music is under copyright. It writes a `.beats` text file: a time in seconds, a tab and a beat number, 1 for the downbeat. It needs Python. It smooths towards a steady tempo only with `--dbn`. A model is 78 MB, the small one 8 MB.
- A [port of it to C++](https://github.com/mosynthkey/beat_this_cpp) (MIT) comes with an ONNX model. With `onnxruntime-web` that is the likeliest way to run it in a page; not tried.
- [All-In-One](https://github.com/mir-aidj/all-in-one): beats, downbeats and the parts of the song, as JSON. MIT; last changed in 2024.
- [librosa](https://github.com/librosa/librosa) (ISC): a Python library with a beat tracker and hit detection.
- [madmom](https://github.com/CPJKU/madmom): its code is BSD, but **its models are for non-commercial use only** (CC BY-NC-SA 4.0).
- In a page: [web-audio-beat-detector](https://github.com/chrisguttandin/web-audio-beat-detector) (MIT) gives one tempo and the time of the first beat, between 90 and 180 bpm unless told otherwise: enough for a loop, not for a performance. [essentia.js](https://github.com/MTG/essentia.js) does more, under AGPL-3.0, which does not fit here.
- **An MP3 decoded by another program can start at another time** (All-In-One's README): the beats are then off by a constant. Detect and play the same WAV, or measure the offset.

## Detecting in the page (added)

- The work goes in a worker, on the decoded audio, once per source: the result belongs to the source and not to the clip.
- Times are seconds in the source. A clip's place, offset and later its stretch are added when they are used.
- The usual way to find hits is spectral flux: how much louder each frequency band is than a moment ago, with peaks picked against a moving threshold. Vibrato gives false hits; [SuperFlux](https://github.com/CPJKU/SuperFlux) is the known answer to that.
- Hits need a sensitivity the user can move after the analysis, without running it again: keep each hit's strength.

## Moving slices without a stretch (guide, Beat Detective)

A take is cut at each hit and the pieces are moved to the grid. The hits keep their sound, because nothing is stretched. It suits sharp attacks; soft ones (voices, strings) need the stretch.

1. **Select all tracks of the take together,** so that they are cut at the same points. The first hit found on each beat sets the cut: the close microphones decide and the overheads follow.
2. **Say what the passage is:** its time signature, the bar and beat of both ends, and the smallest note played in it.
3. **Cut** where the detected hits are, one trigger per hit and no other.
4. **Move** the pieces, to the grid or to a groove taken from another part, by a chosen strength: at less than all of it, part of the player's timing stays.
5. **Close the gaps** the moves leave, by lengthening the pieces, with a crossfade if wanted.

Two things to plan for (added): a piece that moves earlier runs into the end of the one before it, and clips do not overlap here: `moveClip` stops at the neighbour without an error, so shorten the piece before it first, in the same edit, and check the distance it returns; and the whole operation on all tracks is one undo step.

- **All microphones of one take get the same cuts,** or their phases no longer agree.

Here, `splitClip`, `moveClip` and `trimClip` of the arrangement do the steps, inside one `beginTransaction()` / `commitTransaction()`. There is no crossfade between two clips.

## Tests (added)

- Beats made by a formula (a steady tempo, a ramp, a jump) so that the right map is known; then the same with noise of a few milliseconds.
- One beat missing, one doubled, a pickup before the first downbeat, 3/4 and 6/8.
- The last beat of a long song against its bar line, not only the first bars.
