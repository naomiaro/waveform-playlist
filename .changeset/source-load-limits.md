---
'@waveform-playlist/engine': major
'@waveform-playlist/browser': minor
---

A download that stops arriving no longer keeps an arrangement waiting for ever.

- The default loader (`defaultLoadSource`) fails a download that stops arriving: no response yet, or no new bytes of the body, for 30 seconds. The source becomes `failed` with an `Error` whose `name` is `'TimeoutError'`, and `arrangement.retry(src)` starts it again. A download that keeps arriving is never cut off, whatever its total time. Reading a `Blob` or `File` and decoding are not timed. This is a change of behaviour: a request that hung stayed `pending` in the `next` prereleases, and in the last stable release `useAudioTracks` and `<daw-editor>` waited on it for ever. `<daw-editor>`'s own arrangement has the default, so a page of `<daw-track>` elements gets it too (`daw-clip-error`).
- `createArrangement({ sourceStallTimeout })` sets that time in milliseconds (`Infinity`: no limit). A `loadSource` of your own receives it as `stallTimeout` in its second argument and is not timed by it.
- `createArrangement({ sourceTimeout })` limits the total time of one load, decoding included, in milliseconds. It is off unless set, and the arrangement enforces it around any `loadSource`, also one that ignores its abort signal.
- An abort of the signal `defaultLoadSource` was given that lands in the same task as a stall, before the stall's rejection is handled, is reported as the abort and not as the stall.
- A limit that is not a number above 0 throws when the arrangement is made; `undefined` and `null` take the default. The wait for an audio context to decode with is not counted.
- `useCreateArrangement(init, { sourceTimeout, sourceStallTimeout })` passes both to the arrangement.
