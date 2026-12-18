---
'@dawcore/components': patch
---

`<daw-player>` (#1124):

- An emptied `src` (`src = ''`, `setAttribute('src', '')`) after a `src` was set ends the play as a new `src` does (one `daw-stop`, `isPlaying` and `isPaused` false, the playhead at 0), and the empty source goes to the audio element, whose failed load is reported as any failed `src`: the "failed to load src" warning and `daw-error` with `{ operation: 'load', error }`; `daw-ready` does not fire and `duration` is 0. Before, the old audio went on playing and nothing was sent. A `src` that stays empty loads nothing again. Removing the `src` attribute (or `src = null` / `undefined`) changes nothing, as on `<audio>`: the audio plays on until a new `src` is set, and the player keeps it across a move. After a failed `src` the ruler no longer shows the old audio's length (it draws as before any audio's metadata).
- A play the browser refuses (no source, autoplay blocked) sends `daw-error` with `{ operation: 'play', error }`, after ending a paused play it was to resume (`daw-stop`), as React's `onPlayRefused`. Before, only a console warning said so.
- `stop()` sends `daw-stop` only: the audio element's `pause` event that arrives after it no longer sends `daw-pause`. (A new or emptied `src` sent none before either: the element's `load()` drops that event.)
- A `src` set while the player is out of the page no longer builds a track on the disposed engine; the reconnect loads the `src` the player has then.
- A `src` that failed to load is not loaded or reported again when the player is moved, as on `<audio>`: no second `daw-error` with `operation: 'load'`. A `play()` after the move sends `daw-error` with `{ operation: 'play', error }` (a `NotSupportedError`). A new `src` loads as usual, and so does the same one set again after the attribute is removed (`removeAttribute('src')`, then `setAttribute('src', url)`): setting the same value alone changes nothing.
