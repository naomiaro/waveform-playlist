---
'@waveform-playlist/engine': major
'@waveform-playlist/core': minor
'@waveform-playlist/browser': patch
'@waveform-playlist/recording': major
'@waveform-playlist/ui-components': minor
'@dawcore/components': patch
---

The track of a take cannot be removed until the take is saved, and a take that is lost is handed over with its audio. Before, a removed track left the take recording, and its audio ended on no track.

Engine: while a take is on a track (it starts, records or is being saved), `arrangement.removeTrack()`, a `setTracks()` without the track and an `updateTrack()` that gives it another id throw and change nothing. New: `arrangement.takeTrackIds`, those tracks (a test double of `Arrangement` needs it); `trackRemovalRefusal(arrangement, trackId)`, the error or `null`; `takeNotSaved(trackName, refusal?)`, the error of a take that is on no track. An undo, a redo or an aborted transaction may still take the track away, and the take goes on. An arrangement and an engine of an earlier 16.0.0 prerelease refuse each other.

Recording: `useIntegratedRecording()` returns `lostTake` (a new field of `UseIntegratedRecordingReturn`; type `LostTake`: `trackId`, `audioBuffer`, `start`, `duration`, `offset`) together with `error`, for a take whose track is not back at its end, or which the arrangement refuses. The next take that starts clears it. The messages name the track and no id: `The recording on "Vocals" could not be saved: the track is gone.`

Browser: `<TrackRemoveButton>` of the track and `<ClearAllButton>` are unavailable (`aria-disabled`, focus kept) meanwhile. ui-components: `CloseButton` takes `'aria-disabled'`.

`<daw-editor>`: `removeTrack()` throws and `<daw-remove-track-button>` is unavailable meanwhile. A `<daw-track>` the page takes out leaves its track, with its clips and without the element; a warning and `daw-error` with `operation: 'remove-track'` say so, and the take is saved. A take whose track is gone at its end sends `daw-recording-error` in place of `daw-recording-complete`, with `audioBuffer`, `start`, `duration` and `offset`; one the arrangement refuses has them too. `stopRecording()` also waits for a take that is still being saved. Needs `@waveform-playlist/engine` 16.0.0-next.14 and `@waveform-playlist/core` 15.0.0-next.30 or later.

`editor.removeTrack()` with a handed-in arrangement that the app later gave a page track's id removes the track of that arrangement, as in the stable release; earlier `next` versions removed the page's own, for good. A `<daw-track>` put back while such an arrangement holds its id enters the editor's own arrangement after the swap back (before, never), and a new `src` on a page's track no longer changes the clips of a track of the same id there. `addClip()` then goes by the kind of the track played, and a `<daw-clip>` put into the page's track enters the editor's own arrangement.

Both editors: a press (a pointer's, Space or Enter) that began while a button was unavailable does nothing, also when the button is available before the release, and a held key that a shortcut took presses no button. Before, one held Space on the unavailable Remove button ended the take and then removed its track. The `keydown` of Space and Enter on an unavailable button now has its default prevented. In `<daw-editor>`'s buttons the click of such a press stops at the element, before a page's own listener there. New in core: `stopUnavailablePresses(button)`, for a button or a custom element that draws one, which `stopUnavailableClicks` of ui-components now calls.
