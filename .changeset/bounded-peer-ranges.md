---
'@dawcore/components': patch
'@waveform-playlist/engine': patch
'@waveform-playlist/playout': patch
---

The peer ranges on other packages of this repository have an upper end. `@dawcore/components` accepts `@waveform-playlist/core`, `@waveform-playlist/engine` and `@waveform-playlist/worklets` up to their next major, and `@dawcore/transport`, `@dawcore/midi`, `@dawcore/faust` and `@dawcore/wam` up to their next patch (`@dawcore/*` packages are zerover: any release of them may break). The engine accepts core, and playout the engine, up to the next major. Before, each range was a floor alone, which accepted every later release of the peer, a breaking one included.

`@dawcore/components`: the error for an adapter that only has the old post-fader effects hook names install commands with a caret on the version it was built with (`npm install "@dawcore/transport@^0.0.17"`, inside its peer range, and `"@waveform-playlist/playout@^14.0.0"` in this release), where it named open floors (`>= 0.0.16`, `>= 13`).
