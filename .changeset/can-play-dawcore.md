---
'@dawcore/components': patch
---

`<daw-editor>` plays and records only from its first ready, as the React `WebAudioProvider` does (#1203). The first ready is the arrangement's (engine's `arrangement.canPlay`): the first time an engine is built, no source is pending and no track is on its way (the editor holds it for `<daw-track>` children that have not registered, tracks `addTrack()` queued, and `loadMidi()`). The editor fires `daw-ready` then, and the new read-only `editor.canPlay` becomes `true`. Each editor fires it once for each arrangement it plays, as the React provider calls `onReady` once per mount for each: also, once its engine is built, for an arrangement another editor made ready; not again for one it fired it for (swapped back in, a reparent). A swap of `editor.arrangement` fires the new `daw-arrangement-change` once it is done. Before the first ready `play()` does nothing and queues nothing (one warning per arrangement in a development build); before, it played whatever had loaded. With neither an adapter nor an engine `play()` still fires `daw-error`.

`startRecording()` before the first ready is refused with a `daw-recording-error`; before, the take started, and an overdub played the tracks that had loaded. It now also refuses, as React does, a track the arrangement does not hold and a track holding a clip whose audio is not loaded (before, the take started), and its message for a MIDI track is `Cannot start recording: "<name>" is a MIDI track. Select or create an audio track first.` (before, `Cannot record onto MIDI track "<name>": …`). The rule is engine's `takeRefusal`.

`<daw-play-pause-button>` and `<daw-record-button>` are unavailable (`aria-disabled="true"`, `:state(unavailable)`) while their target's `canPlay` is `false`, except during a take; a target without `canPlay` (`<daw-player>`), and no target, count as able to play. See "Upgrading" in the README.

The peer range on `@waveform-playlist/engine` is now `>=15.0.0-next.10 <16.0.0-0`: dawcore imports `takeRefusal` and reads `arrangement.canPlay`, which engine 14 does not have. See "Install `@waveform-playlist/engine` 15" in the README's "Upgrading".
