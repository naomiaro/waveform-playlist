---
'@waveform-playlist/core': minor
---

`askToStart(audioContext)` asks the browser whether it lets an `AudioContext` start now, and throws an error named `NotAllowedError` when it does not. Without a user gesture the browser leaves the context's `resume()` pending, so nobody is told. It is for the `init()` of a playout adapter: called right before `resume()`, with nothing awaited before it. A browser lets audio start without a click while the page has the microphone open, and it throws nothing then. `isNewElementAllowed(document)` says whether a new audio element of a page may play now.
