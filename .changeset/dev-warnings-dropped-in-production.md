---
'@waveform-playlist/browser': patch
'@waveform-playlist/core': patch
'@waveform-playlist/engine': patch
---

Development warnings no longer add their text to a production bundle. Each warning (and the development freeze of what the arrangement and the annotation store hand out) now tests `process.env.NODE_ENV` written out where it is used, which a bundler replaces and removes together with the message; before, the test was inside a helper function, which bundlers keep, so the messages stayed in the bundle. Nothing else changes: a production build prints none of the warnings and freezes nothing, a development build does both, and a page that loads the modules without a bundler (no `process`, or a `process` with no `env`) counts as production.
