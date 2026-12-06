---
'@dawcore/components': patch
'@waveform-playlist/engine': patch
'@waveform-playlist/playout': patch
---

The peer ranges on other packages of this repository have an upper end. `@dawcore/components` accepts `@waveform-playlist/core`, `@waveform-playlist/engine` and `@waveform-playlist/worklets` up to their next major, and `@dawcore/transport`, `@dawcore/midi`, `@dawcore/faust` and `@dawcore/wam` up to their next patch (`@dawcore/*` packages are zerover: any release of them may break). The engine accepts core, and playout the engine, up to the next major. Before, each range was a floor alone, which accepted every later release of the peer, a breaking one included. The new ranges refuse no published version that the old ones accepted. A prerelease (`@next`) of these packages also accepts the peers' coming prereleases, up to the major after the next.
