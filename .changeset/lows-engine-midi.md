---
'@waveform-playlist/engine': patch
'@waveform-playlist/core': patch
'@waveform-playlist/browser': patch
'@waveform-playlist/playout': patch
'@dawcore/transport': patch
'@dawcore/midi': patch
---

Small fixes from the tracker of minor findings (#934).

- `@waveform-playlist/engine`: `arrangement.removeTrack(id, { undoable: false })` of an id that no state holds changes nothing. Until now it ended an open mixer gesture, so the next change of a fader drag made a second undo step. `removeClip` with the option, and `removeTrack` without it, already left the gesture alone.
- `@waveform-playlist/engine`: `removeClip(…, { undoable: false })` and `removeTrack(…, { undoable: false })` no longer leave an undo or redo step that does nothing after an earlier such removal inside a transaction that was then aborted (the step equalled the state next to it in content, held in another object).
- `@dawcore/midi`: `loadMidiTracks` checks its `signal` after a `File` or `Blob` has been read and before the bytes are parsed. An abort during the read of a file that is not MIDI rejects with the signal's reason, as documented; until now it rejected with the parser's error.
- `@waveform-playlist/engine`: `reorderTrack(trackId, toIndex)` (the arrangement's and the engine's) takes an integer index. A `toIndex` that is not an integer (`NaN`, `Infinity`, a fraction, a numeric string, `null`, a missing argument) throws a `TypeError` before anything changes, also for a track id that does not exist. Until now `NaN` moved the track to the front, `Infinity` to the end, and a fraction was truncated, some of them as an undo step that did nothing. An integer outside the list is still clamped to its ends. The same holds for `useEditorControls().reorderTrack` (`@waveform-playlist/browser`), which calls the arrangement. Upgrade entry: "The mixer setters throw for a volume or pan that cannot be played".
- `@waveform-playlist/engine`: `engine.setTempo(bpm, atTick)` throws for an `atTick` that is given and is not a finite number of 0 or more (a `TypeError`, or a `RangeError` below 0, as for a clip's `startTick`), before the adapter is called; until now the value was passed on to the adapter. `undefined` and `null` are a tick that was not given, and the adapter then gets `undefined`. The `bpm` check is unchanged.
- `@waveform-playlist/engine`: the `Arrangement` interface declares `readonly undoLimit: number` (the limit it was made with, 100 without one). The object always had it; TypeScript refused the read.
- `@waveform-playlist/engine`: `removeClip(…, { undoable: false })` of a clip that only an open mixer gesture's set-aside redo step holds now ends the gesture, so the gesture returning to its start no longer puts back a redo step with the clip in it. `removeTrack` already did this for a track.
- `@dawcore/midi`: `loadMidiTracks` rejects, before anything is fetched or read, for a `sampleRate` that is not a positive finite number, a `start` that is not a finite number of 0 or more and a `duration` that is not a positive finite number: a `TypeError` for a value that is not a finite number (a numeric string included), a `RangeError` out of range. A `start` or `duration` of `null` was not given. Until now it resolved, with tracks the arrangement then refused for most of these values; a numeric-string `start` was converted and accepted.
- `@waveform-playlist/core`: `panMatrix`, `createPanStage` and a pan stage's `setPanLaw` throw a `TypeError` for a pan law that is not `'mono'` or `'stereo'` (`'auto'`, a missing value, a channel count). Until now any value that was not `'mono'` was panned with the stereo law. `createPanStage` throws before a node is made, and a refused `setPanLaw` leaves the stage's law.
- `@waveform-playlist/playout`: a pan law core's stage refuses throws before anything is made or changed: `new ToneTrack({ panLaw })` before its Tone nodes exist, and `TonePlayout.replaceTrackClips(id, clips, start, panLaw)` before the clips are replaced. A `panLaw` of `null` there is a law that was not given and leaves the track's law, as `undefined` does.
- `@dawcore/transport`: `new TrackNode(id, context, panLaw)` builds its pan stage first, so a pan law core's stage refuses throws before a gain node is made. A `null` law was not given and is the mono law, as an omitted one.
