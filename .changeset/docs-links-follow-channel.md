---
'@waveform-playlist/browser': patch
'@waveform-playlist/spectrogram': patch
---

A runtime message that links the documentation links the docs of the build's own channel (#894): a `next` build links `https://naomiaro.github.io/waveform-playlist/next/docs/…`, a release the stable docs. Before, every build linked the stable docs, whose API can differ from a `next` build's. In browser: the error of `useAnnotationIntegration` outside `<AnnotationProvider>`, the warning of `<AnnotationList>` without the annotation integration, and the error of `WebAudioProvider` without an `arrangement`. In spectrogram: the development warning about two canvases registered with the same id.
