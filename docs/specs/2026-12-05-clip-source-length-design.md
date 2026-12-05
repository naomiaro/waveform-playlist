# A clip's source length has one owner (#1096)

Maintainer's choice (2026-12-05): option (b) of #1096, "if it's one solution
with one owner". A MIDI clip that carries an `audioBuffer` is refused ("midi
shouldn't have an audiobuffer"). Supersedes contributor PR #1104 (a right trim
bounded by the buffer only), which is closed with a note once this PR exists.

## Owner table

| State | Stored where (today) | Who writes each place | Owner after | How others change it |
| --- | --- | --- | --- | --- |
| Length of a clip's source | `clip.sourceDuration`; `clip.audioBuffer.duration`; `clip.waveformData.duration` | the factory (buffer first), a hand-built clip, `_ingest` (only when missing), `splitClip` (copies) | the buffer when there is one, else the declared `sourceDuration`, else the peaks | nothing changes it: `_ingest` writes `sourceDuration` from the owner on every clip that enters; edits copy it |

Today five places derive the length, in three orders:

| Place | Order today |
| --- | --- |
| core `buildClip` (`createClipFromSeconds`, `createClipFromTicks`) | buffer, declared, peaks |
| core `audioTrack` | buffer, peaks (no declared length) |
| engine `_ingest` / `sourceLengthOf` | declared kept as given; buffer, peaks, parts only when missing |
| engine `assertValidLoadedClipNumbers` (#1093) | declared, buffer, peaks |
| engine `splitClip` | declared, buffer |

The disagreement: a hand-built clip with a 3 s buffer and `sourceDuration: 10`
is accepted; a right trim reaches 10 s and the clip plays 7 s of silence
(#1096's probe: 426 of 500 seeds). `createClipFromSeconds` given the same
inputs stores 3.

## The rule

One function in core, `clipSourceDuration(clip)`: the buffer's duration when
the clip has a buffer, else `sourceDuration` (when given: `null` is not given),
else the waveform data's duration; `undefined` when none is there. Every place
above calls it:

- `buildClip`: replaces its own `audioBuffer?.duration ?? options.sourceDuration ?? waveformData?.duration`.
- `audioTrack`: replaces its own order (it passes no declared length).
- `_ingest`: ALWAYS stores `clipSourceDuration(clip)` in `sourceDuration`, falling back to the clip's end in the source (`clipSourceEndUnits`, as `sourceLengthOf` does) when it returns nothing usable. Inside the arrangement `sourceDuration` is then a projection of the owner that nothing writes back.
- `assertValidLoadedClipNumbers`: judges the end in the source against `clipSourceDuration(clip)`.
- `splitClip`: copies `clipSourceDuration(clip)`.

`constrainBoundaryTrim` is unchanged: it reads `sourceDuration`, which now
equals the buffer's length for every held clip with a buffer.

## A MIDI clip carries no buffer

A clip with `midiNotes` (core's `clipKind`: `midiNotes != null`) and an
`audioBuffer` (`!= null`) is refused with a `TypeError`, as a field nothing
reads is (`assertNoOldClipFields`): by `buildClip`, and by the arrangement for
a loaded clip (beside `assertNoOldClipFields` in `assertValidLoadedClipNumbers`,
so every entry point that checks a loaded clip checks it). Read in the source
on `dev`: no library code puts a buffer on a MIDI clip (dawcore's
`_applyClipUpdate` sets `audioBuffer: undefined` when a clip turns MIDI) and no
playback reads one (`TonePlayoutAdapter` plays `c.audioBuffer && !c.midiNotes`;
the MIDI tracks play notes). Because of the refusal `clipSourceDuration` needs
no kind check.

## What a consumer sees

| Input | Before (`dev`) | After |
| --- | --- | --- |
| A clip from any library producer (factory, `audioTrack`, a loading clip, a recording, a split) | stores the buffer's length | the same |
| Hand-built audio clip, buffer 3 s, `sourceDuration: 10`, end in the source at or before 3 s | accepted, stores 10; a right trim reaches 10 s (silence past 3 s) | accepted, stores 3; a right trim stops at 3 s |
| The same with its end in the source past 3 s (beyond a sample at 44100 Hz) | accepted, plays silence past 3 s | refused, `RangeError`, #1093's sentence with the 3 s source |
| Hand-built audio clip, buffer 3 s, `sourceDuration: 2` | stores 2; a right trim stops at 2 s | stores 3; a right trim reaches 3 s (the declared length no longer bounds a clip that has a buffer, as in the factory) |
| Peaks first through the library: `audioTrack({ src, waveformData })`, then its audio arrives (`resolveLoadingClip`) | duration and `sourceDuration` are the buffer's | the same (run on `dev` with sonnet.dat and 01_Kick.dat: the loaded clip ends at its buffer's end) |
| Peaks first by hand: `createClipFromSeconds({ waveformData })` (no duration: the peaks' length), then the app adds `audioBuffer` to that clip | accepted, stores the peaks' length | refused, `RangeError`: the clip ends past its audio. Run on `dev` against ffmpeg's decoded sample counts (not a browser's decodeAudioData): sonnet.mp3's peaks are 1280 samples (29 ms) past its audio, 01_Kick.opus's 151 (3 ms); the tolerance is one sample at 44100 Hz. `createClipFromSeconds({ audioBuffer, waveformData, duration: waveformData.duration })` refuses the same clip on `dev` today. The guides teach only the library path |
| A MIDI clip with an `audioBuffer` (factory or arrangement) | accepted; the buffer is never played; the factory takes its length from the buffer | `TypeError` |
| `sourceDuration: null` beside a buffer | the buffer's length (filled in) | the same |

## Doc surfaces

- core: `CreateClipOptionsSeconds.sourceDuration` JSDoc (ignored when `audioBuffer` is given; a MIDI clip takes no buffer), `createClipFromSeconds` JSDoc (`@throws TypeError`).
- `website/docs/llm-reference.md`: `AudioClip.sourceDuration` comment, the create-clip options, `clipSourceDuration`.
- `packages/engine/README.md` and `website/docs/framework-agnostic/engine.md`: the rule where they describe what the arrangement refuses and a right trim's bound.
- `packages/engine/CLAUDE.md`: the validation paragraph ("the length read from `sourceDuration`, else the buffer's …").
- `website/docs/react/upgrading.md`: the factory refuses a MIDI clip with an `audioBuffer` (the factory is on `main`; the arrangement is not); and a hand-built clip's shorter declared length no longer limits a right trim (on `main` the engine bounds a right trim by the stored `sourceDurationSamples`, so a hand-built shorter value is a limit there). Maintainer's ruling (a), 2026-12-05: accepted, no replacement.
- Changesets: the text of `clip-past-source.md` (the length's order) for the stable changelog, and a NEW changeset (core, engine), since both #1093 changesets are already versioned on `@next`.

## Tests

- core: `clipSourceDuration` for each input (buffer, declared, peaks, none, `null`); the factory's MIDI refusal for both factories.
- engine: #1104's cases, reworked for loading (credit: `Co-authored-by` for the contributor): a longer declared length is stored as the buffer's and a right trim stops there; a clip past its buffer is refused; a shorter declared length is replaced; a MIDI clip with a buffer is refused on `setTracks`, `addTrack`, `updateTrack`, `addClip`; `splitClip` of a hand-built clip copies the owner's length.
- #1096's random-sequence probe as a seeded test: buffer clips given `sourceDuration = buffer + 2` never hold a clip past its buffer.
- Each new test mutation-checked against `dev`.
