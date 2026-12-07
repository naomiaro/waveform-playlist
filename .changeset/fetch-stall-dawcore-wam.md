---
'@dawcore/wam': patch
---

`fetchWamLibrary` and `fetchWamDescriptor` take `signal` and `stallTimeout` (#1074). The default fetch fails a manifest or descriptor that receives no data for `stallTimeout` milliseconds (30000 by default; `Infinity` for no limit): `fetchWamLibrary` rejects with the `Error` named `'TimeoutError'`, `fetchWamDescriptor` gives `null` as for any descriptor it cannot read. An abort of `signal` rejects with its reason; neither is wrapped in a message of the library. A `fetchFn` of the app receives `{ signal }` as its second argument (`WamManifestFetch`) and is not timed. Loading the plugin's module (`import()` of its URL) has no time limit: the browser gives no way to cancel it. `@dawcore/wam` depends on `@waveform-playlist/core`.
