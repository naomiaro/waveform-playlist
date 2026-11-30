---
'@dawcore/components': patch
---

dawcore: the split at the playhead splits on the track `editor.selectedTrackId` names (#971). It read the engine's copy of the selection, so after a call of `editor.engine.selectTrack()` the `S` shortcut and `editor.splitAtPlayhead()` split a track other than the selected one.

Breaking: the editor's own handlers and controllers, and the host and engine types they are built with, are no longer exported: `splitAtPlayhead`, `SplitHost`, `SplitEngineContract`, `ClipPointerHandler`, `ClipPointerHost`, `ClipEngineContract`, `PointerEngineContract`, `PlaybackAnimationController`, `PlayheadLike`, `PlaybackAnimationOptions`, `RecordingController`, `RecordingSession`, `SpectrogramController` and `ExportAudioHost`, and the base class and helpers of dawcore's transport buttons: `DawTransportButton`, `resolveTransportTarget`, `targetSupports`, `warnOnce` and `warnUnsupportedOnce`. Using one meant rebuilding the editor's wiring; use the editor's methods, attributes and events instead (`editor.splitAtPlayhead()`, `daw-timeupdate`, `startRecording()`, `exportAudio()`, …). `RecordingOptions`, `ExportOptions` and `AudioResumeController` stay. See "The editor's internal handlers and controllers are no longer exported" in the package README's upgrade guide.
