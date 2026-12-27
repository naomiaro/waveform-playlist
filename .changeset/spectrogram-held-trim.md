---
'@waveform-playlist/core': minor
'@waveform-playlist/engine': minor
'@waveform-playlist/ui-components': patch
'@waveform-playlist/spectrogram': patch
'@waveform-playlist/browser': patch
'@dawcore/spectrogram': patch
'@dawcore/components': patch
---

A spectrogram clip whose edge is held keeps its picture in its place on the timeline, and the part that comes free is drawn while the edge is held, in both editors. In `<daw-editor>` the picture slid along with a left edge, and the free part stayed empty until the release. In the React editor it went blank for a moment at each move. There a drag could also log `Spectrogram worker error … (reading 'match')` when canvases came and went while others were drawn.

A zoom while a clip is moved or trimmed by the pointer cancels the drag, in both editors, as Escape does: nothing is stored and there is no undo step. It also cancels a clip, held by the pointer or a key, that is let go before the new zoom is drawn. In `<daw-editor>` a change of the tempo under the clip cancels the drag too. Before, the clip was drawn at a wrong place or width. Until the new zoom is on the screen, a clip that is trimmed in the React editor is drawn and snapped at the old one; before, its waveform or spectrogram could show the picture of the new zoom in the old box.

Switching clip editing off (`enabled` of `ClipInteractionOptions`, `interactiveClips`) while a clip is held by the pointer cancels the drag too, and so does hiding the clip: a release on a clip that is not shown, or whose view React has removed or hidden, stores nothing. Before, the drag went on and the release moved or trimmed the clip.

Escape takes back a clip that a key moves or trims also while the Alt of that key is still down (`Alt+[`, `Alt+Shift+Right`), in both editors, and so does a remapped `cancelEdit`. Before, nothing happened until Alt was let go of.

A clip that a key moves or trims goes on when the app changes something else about it (its name, its gain, its audio), as a drag does, in both editors: the clip keeps the change and gets the edit, an undo step each. Before, the key's edit was taken back. When the clip's audio gets shorter, or a neighbour comes closer, the held edit goes back at once to as far as it still can. `@waveform-playlist/engine`: `isClipInPlace(tracks, held)`, the rule both editors ask.

In `<daw-editor>`, a track's `spectrogramConfig` is used when it was set before the track's first spectrogram was drawn (`addTrack({ renderMode, spectrogramConfig })`, or `updateTrack` with the config first), and after the editor was removed from the page and put back. Before, the editor's own config was used.

`@dawcore/spectrogram`: new method `SpectrogramOrchestrator.setClipPart(clipId, { offsetSamples, durationSamples })`, the part of its audio that a clip's next canvases are drawn from, and `onDrawn` of `CanvasRegistration`. `@waveform-playlist/core`: `onDrawn` of `SpectrogramCanvasRegistration`. Both are optional and called once the canvas is drawn for the first time. An integration of your own for `SpectrogramChannel` should call it: without it the old picture is held for up to 1.5 seconds at each step of a trim.

`@dawcore/spectrogram` no longer warns "no clip audio … canvas will stay black" for a canvas that goes together with its removed clip.
