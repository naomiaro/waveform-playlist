---
'@waveform-playlist/browser': patch
'@waveform-playlist/core': patch
'@waveform-playlist/engine': patch
---

Development warnings no longer add their text to a production bundle. Each warning, and the development freeze of what the arrangement and the annotation store hand out, now tests `process.env.NODE_ENV` written out where it is used, inside a `try`. A bundler replaces the test, and the minifier drops each warning with its message. Before, the test was inside a helper function, which bundlers keep, so the messages stayed in the bundle. The freeze code itself can stay in a production bundle (esbuild and terser keep it; swc drops it), without running; it holds no text.

What a page prints and freezes is unchanged: a production build prints none of the warnings and freezes nothing, a development build does both, and a page that loads the modules without a bundler (no `process`, or a `process` with no `env`) counts as production. One thing a page can see: a throw while a warning is built or printed is now caught where the warning is. For example, a `height` for `<WaveformAnnotationBoxes>` that cannot be turned into text (an object with no prototype, from plain JavaScript) threw a `TypeError` in render; it now gets the default height, with no warning.
