---
'@waveform-playlist/engine': major
'@waveform-playlist/browser': major
'@waveform-playlist/recording': major
---

The running take is on the arrangement, and the playlist's Play, Pause and Stop act on it (#1294).

Engine: `arrangement.takes` lists the takes that are starting, recording or paused, and `arrangement.addTake(take)` adds one and returns the function that removes it (types `RecordingTake`, `TakePhase`). `setTrackRecording()` of the arrangement and of `EditorEngine` is removed: `recordingTrackIds` follows the takes. A loop does not wrap while a take runs; its setting stays. `TakeTransport`, what Play, Pause and Stop do to a take, is exported for the two editors. An arrangement and an engine of an earlier 16.0.0 prerelease refuse each other.

Recording: `useIntegratedRecording` adds its take to the arrangement. A `pauseRecording()` while the take is starting starts it paused, and a `stopRecording()` then cancels it at once.

Browser: `useRecordingSession`, `RecordingSessionOptions` and `setRecordingActive()` of `useEditorControls()` are removed; there is nothing to call in their place. While a take runs, also while it is paused:

- Pause, Space and `pause()` pause the take and playback (the take recorded on), Play and `play()` go on with both, and Stop, Escape, `stop()` and a play that reaches its end end and save the take;
- the playhead cannot be moved: clicks, drags, `seekTo()`, `setSelection()`, `setCurrentTime()`, `playAnnotation()`, the `0` key and `play(time)` elsewhere do nothing, and `<RewindButton>`, `<FastForwardButton>` and the skip buttons are unavailable (`aria-disabled`);
- after a Stop the cursor is where the take's playback began, also after a pause.
