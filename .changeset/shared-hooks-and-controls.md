---
'@waveform-playlist/browser': major
'@waveform-playlist/spectrogram': patch
---

One set of context hooks and controls for both providers. `WebAudioProvider` and `MediaElementProvider` render the same context objects for what they share, so a control written against the shared hooks works under either.

- Under either provider: `useIsPlaying`, `useCurrentTime`, `useSelection`, `useActiveAnnotation`, `useAnnotations`, `usePlaybackControls`, `usePlaybackRefs`, `useAudioSettings`, `useDisplaySettings`, `useZoom`.
- `WebAudioProvider` only: `useEditorControls`, `useEngineRefs`, `useAnnotationEditing`, and as before `useTimeline`, `useMixer`, `useTrackReorderPreview`, `useLoop`, `useSelectedTrackId`, `useUndoRedo`.
- `MediaElementProvider` only: `usePlaybackRate`, `useMediaElementTrack`.
- Removed (six hooks): `usePlaylistControls` (now `usePlaybackControls` and `useEditorControls`), `usePlaylistAnnotations` (now `useAnnotations` and `useAnnotationEditing`), `useMediaElementAnimation`, `useMediaElementState`, `useMediaElementControls`, `useMediaElementData`, and their value types.
- `usePlaybackRefs()` keeps its name, with `currentTimeRef`, `visualTimeRef`, `registerFrameCallback` and `unregisterFrameCallback`; seven of its eight engine fields are on `useEngineRefs()` (the eighth, `isDraggingRef`, is removed: see the trim-preview entry). The value is a plain object: a leftover read of one of the eight is `undefined`.
- A hook that the nearest provider does not serve throws and names the provider it needs, also when a provider of the kind it needs is further out.
- `PlayPauseButton` (one button for Play and Pause since #726), `StopButton`, `RewindButton`, `FastForwardButton`, `SkipBackwardButton`, `SkipForwardButton`, `ClearAllButton`, `AudioPosition`, `TimeFormatSelect`, `SelectionTimeInputs`, `AutomaticScrollCheckbox`, `ContinuousPlayCheckbox` and `DownloadAnnotationsButton` work under `MediaElementProvider`. New: `PlaybackRateSelect`.
- `KeyboardShortcuts` and `usePlaybackShortcuts()` throw under `MediaElementProvider` (as before this change, except nested inside a `WebAudioProvider`, where the hook used to drive the outer playlist): the hook listens on the window, and keyboard behaviour for the single-track player is not decided (#723, #730). `useKeyboardShortcuts` (no context) and `useAnnotationKeyboardControls()` can be called there; without `samplesPerPixel` / `sampleRate` options the latter now reads them from the provider, so with a `scrollContainerRef` it scrolls to the active annotation (before: only with both options passed).
- The rewind, fast-forward and skip buttons, and the `0` shortcut, call `seekTo` only. `seekTo` during playback, under `WebAudioProvider`, now also re-points a play that is waiting for an engine rebuild (before: the cursor moved and playback resumed at the old position); the re-pointed play is open-ended.
- `seekTo` under `WebAudioProvider` keeps a finite time past the end of the audio and ignores one that is not a finite number (the timeline has no end, #851). Skip Backward from past the end lands `skipAmount` (5 s by default) back, and Skip Forward moves past the end of the audio.
- `MediaElementProvider`: `setSelection` orders its two times and clamps both to 0…the length of the audio (before: stored as given), because `SelectionTimeInputs` accepts typed times. A call with a time that is NaN (or, from plain JavaScript, a value that does not convert to a number, such as `undefined`) changes nothing.
- `MediaElementProvider`: a player that replaces another takes the speed the user chose with `setPlaybackRate` / `PlaybackRateSelect` (before: every new player ran at the `playbackRate` prop's speed while the state kept the user's). A `playbackRate` prop that changes after mount now also sets the state, and replaces an earlier choice of the user until they choose again. A new player from a custom `createPlayout` is always told the current speed with `setPlaybackRate`, so the prop now reaches it (before: only a speed the user chose did); the bundled engine is created at the prop's speed as before and is told only a speed that differs.
- `MediaElementProvider` has a time format (`useDisplaySettings().timeFormat`, `setTimeFormat`).
- Under `MediaElementProvider` a `seekTo`, a `stop()` after a pause and a leftward selection drag no longer render the `MediaElementPlaylist` shell (the waveform). The playhead, the progress overlay and the controls that show the cursor or the selection do render.

See "One set of hooks and controls for both providers" in the upgrade guide.
