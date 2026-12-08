---
'@waveform-playlist/core': minor
---

One fetch with a stall limit for every fetch the library makes, except the range probe, which has a timer of its own (#1074; a WAM plugin's module `import()`, an AudioWorklet module's `audioWorklet.addModule(url)` (the worklets, `<daw-editor>`'s `addWorkletModule`) and an `<audio>` element's source are not fetches of the library): `fetchArrayBuffer(url, { signal, stallTimeout })` reads a whole body and fails with an `Error` named `'TimeoutError'` when no response, or no new bytes, arrived for `stallTimeout` milliseconds (`DEFAULT_STALL_TIMEOUT`, 30000; `Infinity` for no limit). A download that keeps arriving is never cut off. An abort of `signal` rejects with its reason, a response that is not ok with `Failed to fetch <url>: <status> <statusText>` (the status alone when the text is empty, as on HTTP/2), a network failure with `Failed to fetch <url>`. Messages name the URL without its query string, fragment, user name and password.

- A response that is not ok has its body cancelled before the call rejects.
- `fetchPeaksFile(src, options)` fetches a pre-computed peaks file through it: a `.dat` (by the URL's path, any case) as an `ArrayBuffer`, anything else as JSON, which must be an object. `PeaksFileData` is its result type.
- `probeRangeSupport(url, fetchImpl, { stallTimeout })` answers `'unknown'` when no response has started within `stallTimeout` (30 seconds by default) and aborts the request; it waited for ever. `ProbeRangeSupportOptions` is new.
- The pieces the loaders share are exported for packages built on core: `FetchArrayBufferOptions`, `sourceLabel(src)` (what a message calls a source), `isTimeLimit`, `assertTimeLimit`, `timeoutError`, `followSignal`, `isAbortSignal(value)` (a duck test, so a signal of another realm passes too) and `refuseSignalAsOptions(options, entry, shape)`, which throws the `TypeError` every call of the library that takes its signal in an options object gives for a signal passed in the options' place (the loaders, and `<daw-editor>`'s `addTrack`, `addClip` and `loadFiles`).
- `fetchArrayBuffer(url, signal)` and `fetchPeaksFile(src, signal)`, a signal where the options go, reject with that `TypeError`.
- `null` options are options not given, in `fetchArrayBuffer`, `fetchPeaksFile` and `probeRangeSupport`.
