---
'@dawcore/components': patch
---

Play and Pause are one element, and unavailable controls use `aria-disabled` (#726).

- `<daw-play-button>` and `<daw-pause-button>` (`DawPlayButtonElement`, `DawPauseButtonElement`) are removed. `<daw-play-pause-button>` (`DawPlayPauseButtonElement`) is one button whose label names what a press does, from the named slots `play` ("Play", while stopped or paused) and `pause` ("Pause", while playing); no `aria-pressed`. During a recording a press pauses or resumes the take, and a paused take shows "Play". It keeps focus, so Space or Enter on it toggles playback.
- `<daw-stop-button>` is available while playing, while paused and during a recording, and unavailable only while stopped.
- `<daw-editor>` and `<daw-player>` have a read-only `isPaused`: a play was paused and not stopped since. The transport buttons start from it.
- Unavailable controls carry `aria-disabled="true"` on their inner control instead of `disabled`, and the host has `:state(unavailable)`: `<daw-stop-button>`, `<daw-record-button>` against a target that cannot record, the track buttons, sliders, grip and move/remove buttons. They keep focus, ignore a press (an unlinked slider also refuses keys and pointer), and their click does not bubble. Style them with `daw-stop-button:state(unavailable)::part(button)`; `::part(button):disabled` no longer matches. The "Upgrading" section of the README has the entry.
