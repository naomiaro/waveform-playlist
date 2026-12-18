---
'@waveform-playlist/browser': minor
'@waveform-playlist/recording': patch
'@waveform-playlist/spectrogram': patch
---

New prop `onAdapterError?: (error: Error) => void` on `WebAudioProvider` (#1225, #1237), called once for each change the playout adapter threw on: an edit, the mix, an undo or redo, a recorded take and its mute, and audio that arrives after its clip was added. The change stands; the sound may be out of step with it. `onError` keeps its meaning. `<daw-editor>` reports the same failures with `daw-error` (`operation: 'adapter'`).

The library's own edits no longer throw the adapter's error: a dropped move or trim, the shortcuts, the track controls, the mixer setters, `undo()`, `redo()` and `setRecordingActive()` of `useEditorControls()`, and the spectrogram settings return as for a change that worked, and `splitClipAt()` / `splitClipAtPlayhead()` return `true`. A split the arrangement refuses is a console warning and `false` (it was thrown). A take the adapter throws on is saved with no `error` from `useIntegratedRecording()` (it said the take could not be saved). An `arrangement` method the app calls still throws the error, after `onAdapterError`.
