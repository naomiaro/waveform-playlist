---
'@waveform-playlist/engine': major
'@waveform-playlist/browser': major
'@waveform-playlist/recording': major
'@waveform-playlist/worklets': major
---

A take cannot be paused and starts only at rest, and what pauses or stops the playlist ends and saves it (#1294). The running take is on the arrangement, where the controls reach it.

Recording: `pauseRecording()`, `resumeRecording()` and `isPaused` of `useIntegratedRecording` and `useRecording` are removed: end the take and record a second one. The `currentTime` option of `useIntegratedRecording` is removed: the take is placed at the playlist's cursor. `startRecording()` while the playlist plays resolves `false` and sets `error`, and playback goes on; for an overdub start the take and then `play()`. `stopRecording()` also stops the playback that runs with the take, and cancels a take that is still starting at once. A take that ends by an unmount or an `<Activity>` hide has the audio that was still on its way (the end of it was missing). A take is saved into the arrangement it was started on; when the hook is given another one, the take ends and `recordingTrackId` is `null`. New: `recordingStartSample`, where the running take begins, in samples at the provider's rate (also when that changes during the take), for the preview's `recordingState.startSample`.

Browser: `useRecordingSession`, `RecordingSessionOptions` and `setRecordingActive()` of `useEditorControls()` are removed; there is nothing to call in their place. While a take runs:

- Space, Play/Pause, `pause()`, Stop, Escape, `stop()` and a play that reaches its end end and save the take and stop playback (the take recorded on), and the cursor returns to where the take began;
- a playback that fails (a refused `play()`, an engine that breaks or cannot be built) ends and saves the take too, and is reported through `onPlayRefused` or `onError`; a take without playback goes on;
- `<PlayPauseButton>` reads "Stop" (new prop `stopLabel`);
- the playhead cannot be moved: clicks, drags, `seekTo()`, `setSelection()`, `playAnnotation()`, the `0` key and `play(time)` elsewhere do nothing, and `<RewindButton>`, `<FastForwardButton>` and the skip buttons are unavailable (`aria-disabled`).

Engine: `arrangement.takes` lists the takes that are starting or recording, and `arrangement.addTake(take)` adds one and returns the function that removes it (types `RecordingTake`, whose `captureStart()` tells when its first sample was captured, and `TakePhase`); it throws while the arrangement plays. `setTrackRecording()` of the arrangement and of `EditorEngine` is removed: `recordingTrackIds` follows the takes. A loop does not wrap while a take runs; its setting stays. `takeRefusal()` also refuses a start while the playlist plays, and one with no track (`null`). `takePosition(arrangement)` is where a take that begins to capture now lies, for code that captures audio itself; `attachPlayback()` and `endTakes()` are exported for the two editors, `playbackSampleRate()` for the capture. An arrangement and an engine of an earlier 16.0.0 prerelease refuse each other.

Worklets: the `recording-processor` no longer takes the `pause` and `resume` commands.
