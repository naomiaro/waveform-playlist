---
'@dawcore/components': patch
---

`<daw-editor>` waits for its first ready before it plays, as the React `WebAudioProvider` does (#1203). The first ready is the first time an engine is built and no source of the arrangement played is pending; tracks the children or `addTrack()` add in the task that connected the editor are waited for. The editor fires `daw-ready` then, once per arrangement, and the new read-only `editor.canPlay` becomes `true`. Before it, `play()` does nothing and queues nothing (one warning per arrangement in a development build); before, it played whatever had loaded. Without an adapter `play()` still fires `daw-error`. `<daw-play-pause-button>` is unavailable (`aria-disabled="true"`, `:state(unavailable)`) while its target's `canPlay` is `false`; a target without `canPlay` (`<daw-player>`) counts as able to play. See "Upgrading" in the README.
