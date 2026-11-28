---
'@waveform-playlist/browser': major
'@waveform-playlist/ui-components': major
'@waveform-playlist/engine': major
'@waveform-playlist/core': major
'@waveform-playlist/annotations': patch
'@waveform-playlist/spectrogram': patch
'@dawcore/components': patch
---

"Playlist" is dropped from the public names (#781). No old name is kept as an alias. The upgrade guide's first entry has the whole table and the **Find** patterns.

browser: `WaveformPlaylistProvider` is `WebAudioProvider` and `MediaElementPlaylistProvider` is `MediaElementProvider` (their `…Props` types too). The attribute on the view's frame is `data-waveform-state` (was `data-playlist-state`; the same element and the same `"loading"` / `"ready"` values), and the window event `WebAudioProvider` sends once per mount is `webaudio-provider:ready` (was `waveform-playlist:ready`; the same `detail`). CSS selectors, `querySelector` and `addEventListener` calls with the old strings stop matching without an error.

ui-components: `Playlist` is `WaveformFrame` (`PlaylistProps` is `WaveformFrameProps`, and its `data-playlist-state` prop is `data-waveform-state`), `PlaylistErrorBoundary` is `WaveformErrorBoundary`, `PlaylistInfoContext` / `usePlaylistInfo` are `WaveformViewInfoContext` / `useWaveformViewInfo`, and `WaveformPlaylistTheme` is `WaveformTheme`. The theme key `playlistBackgroundColor` is `tracksBackgroundColor`; a leftover `playlistBackgroundColor` is ignored and the tracks area takes `waveOutlineColor`, as it did without the key.

engine: `PlaylistEngine` is `EditorEngine` and `PlaylistEngineOptions` is `EditorEngineOptions`.

core: `PlaylistConfig` is removed. No package read it.

annotations: its styled-components theme augmentation extends `WaveformTheme`. spectrogram: `SpectrogramProvider` reads the renamed hooks. Neither changes what a consumer imports.

dawcore: `<daw-editor>` constructs engine's `EditorEngine`, so its peer range on `@waveform-playlist/engine` starts at `14.0.0-next.9`, the first engine with that name (the engines published until then, up to `14.0.0-next.8`, export only `PlaylistEngine`); its `engine` property and the promise of `ready()` are typed with it.
