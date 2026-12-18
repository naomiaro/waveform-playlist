---
'@dawcore/components': patch
---

`<daw-player>`: an emptied `src` (`''`, or the attribute removed) after audio was loaded ends the play as a new `src` does (one `daw-stop`, `isPlaying` and `isPaused` false, the playhead at 0), and the empty source goes to the audio element, whose failed load is reported as any failed `src`: the "failed to load src" warning and `daw-error` with `{ operation: 'load', error }`; `daw-ready` does not fire and `duration` is 0. Before, the old audio went on playing and nothing was sent. A failed `src` also draws the ruler again at the failed load's length (#1124).
