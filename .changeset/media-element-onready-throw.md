---
'@waveform-playlist/browser': patch
---

`MediaElementProvider`: an `onReady` that throws is written to the console as an error and passed to `onError`, as under `WebAudioProvider`; the player is ready all the same. Before, the player caught the throw and only wrote a console warning. Under both providers a throw from that `onError` call is now written to the console instead of escaping.
