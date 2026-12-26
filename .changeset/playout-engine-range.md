---
'@waveform-playlist/playout': major
---

**Breaking:** the optional peer range on `@waveform-playlist/engine` admits engine 16 only; it admitted 14 and 15. Engine 15 ignores, without a word, what the adapter of `createToneAdapter()` now offers: the `outputLatency` and `roundTripLatency` an app gives it, the end of a running play that moves (`setPlayEnd`), and the MIDI of an export (`prepareMidiRender`). An app that installs the engine itself installs both together; `@waveform-playlist/browser` brings its own.
