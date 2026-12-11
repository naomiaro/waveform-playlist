---
'@dawcore/components': patch
---

`<daw-editor>` plays only from its first ready, as the React `WebAudioProvider` does (#1203). The first ready is the first time an engine is built and no source of the arrangement played is pending; tracks the children or `addTrack()` add in the task that connected the editor are waited for. The editor fires `daw-ready` then, at the first ready of each arrangement it plays, and the new read-only `editor.canPlay` becomes `true`. A swap of `editor.arrangement` fires the new `daw-arrangement-change` once it is done; the arrangement swapped in has its own first ready (`canPlay` is `false` while it loads, until its `daw-ready`). `canPlay` is also `false` while the editor has no adapter. Before it, `play()` does nothing and queues nothing (one warning per arrangement in a development build); before, it played whatever had loaded. Without an adapter `play()` still fires `daw-error`. `<daw-play-pause-button>` is unavailable (`aria-disabled="true"`, `:state(unavailable)`) while its target's `canPlay` is `false`; a target without `canPlay` (`<daw-player>`) counts as able to play. See "Upgrading" in the README.

The peer range on `@waveform-playlist/engine` is now `>=15.0.0-next.10 <16.0.0-0`: dawcore imports `canPlayArrangement`, which engine 14 does not have. See "Install `@waveform-playlist/engine` 15" in the README's "Upgrading".
