---
'@waveform-playlist/browser': major
---

**The control values (`usePlaybackControls()`, `useEditorControls()`) no longer change with `duration` or the time format (#767).** `play`, `seekTo` and the controls value keep their identity while the end of the timeline moves (for example while the last clip is trimmed), and under `MediaElementProvider` when the duration loads.

**Breaking: `formatTime` is removed from `usePlaylistControls()` and `minimumPlaylistHeight` from `usePlaylistData()`.** Nothing read either. Use `formatTime(seconds, timeFormat)` from `@waveform-playlist/ui-components` with `timeFormat` from `useDisplaySettings()`, and `tracks.length * waveHeight + timeScaleHeight`. See `/docs/react/upgrading`.
