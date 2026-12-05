---
'@waveform-playlist/browser': major
---

A refused play is reported through `onError`, under both providers, and `play()` no longer rejects for it.

- `WebAudioProvider`: when the engine refuses to start a play (its `init()` throws because the audio context cannot start, or the adapter's `play()` throws), for a `play()` or for the restart of a seek, a `setSelection`, an annotation click or a play resumed on a rebuilt engine, `onError` is called with the engine's error after the play has ended (`isPlaying` already false, the cursor where that play started). Before, a refused `init()` rejected `play()`'s promise, a refused adapter `play()` only wrote a console warning, and `onError` was never called for a play.
- `MediaElementProvider`: when the browser refuses to start a play (most often no user gesture), `onError` is called with the browser's error after the play has ended. A refusal while nothing plays is not reported.
- A throw from `onError` for a refused play is written to the console and goes no further.

Upgrade: move a `catch` around `await play()` to the provider's `onError` ("A refused play is reported through `onError`" in the React upgrade guide).
