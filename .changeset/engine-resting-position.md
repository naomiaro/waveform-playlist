---
'@waveform-playlist/engine': major
---

While nothing plays, `engine.getCurrentTime()` is the engine's own position, where the next `play()` begins (#1296). It read the adapter's transport, which can be somewhere else:

- After `editor.arrangement = other`, `editor.engine.getCurrentTime()` gave the position in the last arrangement while `editor.currentTime` was 0. Both are 0 now.
- With the Tone.js adapter, which has one transport for the page, an editor at rest gave the position of another editor that played.

`engine.pause()` while nothing plays no longer takes that position over: the next `play()` begins where the cursor is. While it plays nothing changes.

A page that moves or plays the adapter's own transport while the engine plays nothing no longer moves what `engine.getCurrentTime()` returns, nor `useEngineRefs().getPlaybackTime()` in the React package: call `engine.seek(time)`, `play()` and `pause()`, which move both, or read the transport: `adapter.transport.getCurrentTime()` of the native adapter, `getTransport().seconds` of Tone.js.
