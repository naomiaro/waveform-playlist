---
'@waveform-playlist/spectrogram': patch
---

Before a view's scroll container is known, `SpectrogramProvider` takes the viewport to be the one the timescale and the waveforms start from: scrolled to 0 and as wide as the window (core's `initialViewportWidth()`, the width `initialVisibleRange()` reads). The chunks in it are computed first, then those in the overscan buffer, then the rest; before, every chunk was computed in the first pass. The overscan is core's `VIEWPORT_OVERSCAN` (1.5 viewport widths on each side), the number `useVisibleChunkIndices` uses.
