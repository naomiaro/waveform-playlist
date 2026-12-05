---
'@waveform-playlist/browser': major
'@waveform-playlist/annotations': major
---

Play and Pause are one button, and buttons that are unavailable for now use `aria-disabled` (#726).

- browser: `PlayButton` and `PauseButton` are removed. `PlayPauseButton` is one button whose label names what a press does: "Play" while stopped or paused, "Pause" while playing (no `aria-pressed`); the labels are props, `playLabel` and `pauseLabel`. A press while not playing plays the highlighted selection or from the cursor, as `PlayButton` did, except that with the cursor inside the selection (after a pause part-way through it) it plays from the cursor to the selection's end; a press while playing pauses. It is never unavailable, so it keeps focus and Space or Enter on it toggles playback.
- browser: `StopButton` is available while paused as well as while playing, and unavailable only while stopped. Each provider keeps one playback phase (stopped, playing or paused), from which `isPlaying` is derived. A cursor move while paused (a click, Rewind, a skip, `seekTo`) moves where Stop returns the cursor, under both providers. Under `MediaElementProvider`, a pause is kept through a replacement of the player for the same audio (a new `name`, fade or `preservesPitch`); the replacement does not move where Stop returns (where the paused play began, or where the cursor was moved while paused), as an engine rebuild under `WebAudioProvider` does not.
- browser: `StopButton`, `SetLoopRegionButton`, `ZoomInButton` / `ZoomOutButton` (at their limit or with `disabled`), `ExportWavButton` (while exporting or with no tracks) and the reorder grip's move buttons (at the ends) carry `aria-disabled="true"` instead of `disabled` when unavailable: they keep focus, ignore a press, and their click does not bubble.
- annotations: `DownloadAnnotationsButton` does the same with `disabled` or with no annotations.
- Styles move from `:disabled` to `[aria-disabled='true']`; `toBeDisabled()` of `@testing-library/jest-dom` no longer sees these buttons (Playwright's does). The upgrade guide has both entries.
