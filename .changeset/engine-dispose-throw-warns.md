---
'@waveform-playlist/browser': patch
---

`WebAudioProvider`: an engine whose disposal throws (an adapter whose `onPlaybackEnded(null)` throws, for example) no longer takes the editor down. The provider lets go of the engine and its adapter first, then disposes it and warns with `console.warn`, as `<daw-editor>` does. Before, the error was thrown out of the unmount, and a rebuild in the same mount (a new `createAdapter`, other `zoomLevels`) sent it to the nearest error boundary, which replaced the provider's subtree; the provider's refs kept the disposed engine.
