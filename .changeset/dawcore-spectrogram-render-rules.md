---
'@dawcore/spectrogram': patch
---

New exports: `clipErrorAction(error, passIsCurrent)` and `clipAudioChanges(previous, current)`, with their types `ClipErrorAction` and `ClipAudioChanges` (#1003). They are the two rules both editors' spectrograms follow. `clipErrorAction` says what a render pass does when one clip's computation or draw fails: `'end-pass'` when the pass is no longer current, `'next-clip'` for a `SpectrogramAbortError` in the current pass (the clip's audio was replaced or removed while it ran), and `'report'` for any other error. `clipAudioChanges` compares each clip's audio (`null` for none) with the last look and returns the clips `added` with audio, the clips whose audio was `replaced`, and the clips `dropped` (seen with audio, now without). `SpectrogramOrchestrator` uses `clipErrorAction`; `<daw-editor>` and the React `SpectrogramProvider` use both.
