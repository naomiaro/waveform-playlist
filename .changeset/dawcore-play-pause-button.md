---
'@dawcore/components': patch
---

Play and Pause are one element, and unavailable controls use `aria-disabled` (#726).

- `<daw-play-button>` and `<daw-pause-button>` (`DawPlayButtonElement`, `DawPauseButtonElement`) are removed. `<daw-play-pause-button>` (`DawPlayPauseButtonElement`) is one button whose label names what a press does, from the named slots `play` ("Play", while stopped or paused) and `pause` ("Pause", while playing); no `aria-pressed`. During a recording a press pauses or resumes the take, and a paused take shows "Play". It keeps focus, so Space or Enter on it toggles playback.
- `<daw-stop-button>` is available while playing, while paused and during a recording, and unavailable only while stopped. A press follows the target first, so a key press after the editor was replaced stops the new one; the transport buttons render again on focus as on hover.
- A cursor move while paused (a click, the rewind shortcut, `seekTo`) moves where `<daw-editor>`'s Stop returns the cursor. `<daw-player>`'s Stop still goes to the start.
- `<daw-editor>` removed or moved while playing or paused stops and sends one `daw-stop`; `isPlaying` and `isPaused` become false. A new `arrangement` ends a paused play as it ends a running one: one `daw-stop`, `isPaused` false (before, the swap stopped the editor only while playing).
- `<daw-player>` given a new `src`, removed or moved while playing or paused sends one `daw-stop`, and `isPlaying` and `isPaused` become false. The first `src` sends nothing. Every new `src` puts the playhead at 0, where the new audio starts (before, it stayed where it was until the next play).
- `<daw-editor>` and `<daw-player>` have a read-only `isPaused`: a play was paused and not stopped since. The transport buttons start from it.
- Unavailable controls carry `aria-disabled="true"` on their inner control instead of `disabled`, and the host has `:state(unavailable)`: `<daw-stop-button>`, `<daw-record-button>` against a target that cannot record, the track buttons, sliders, grip and move/remove buttons. They keep focus and ignore a press. A button's click stops at its inner control; an unlinked slider refuses keys, pointer and input, keeps focus on a press, and its click still bubbles. Style them with `daw-stop-button:state(unavailable)::part(button)`; `::part(button):disabled` no longer matches. The "Upgrading" section of the README has the entry.
