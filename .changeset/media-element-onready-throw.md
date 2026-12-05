---
'@waveform-playlist/browser': patch
---

`MediaElementProvider`: an `onReady` that throws is written to the console as an error and passed to `onError`, as under `WebAudioProvider`; the player is ready all the same. In the prereleases since the provider began calling `onReady` when the media's metadata arrives, the player caught the throw and only wrote a console warning; in the last stable release a throwing `onReady` reached `onError` as a failed init ("MediaElement playout init failed: …", a warning) while the player stayed usable. Under both providers a throw from that `onError` call is now written to the console instead of escaping.
