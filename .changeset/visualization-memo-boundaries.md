---
'@waveform-playlist/browser': patch
---

A selection drag, a seek and an active-annotation change during playback no longer re-render every track, clip, channel and track control panel. The view is split into memoized track rows, clips and control panels that take no selection, cursor or annotation state, and small overlays (selection, playhead, annotation boxes, loop region) that read that state themselves. The `WaveformViewInfoContext` value it provides is memoized, and a channel's played-portion overlay is the only part of it that follows the cursor.

On the multi-clip example (7 tracks, 13 clips), React components rendered per pointer move of a selection drag went from about 440 to 31 when dragging right and 63 when dragging left, where the cursor moves as well (counted from the fiber tree with a Playwright probe in a development build; not a React Profiler measurement). An edit to one clip re-renders that clip only, and a mixer change re-renders that track's panel only.

No API changes.
