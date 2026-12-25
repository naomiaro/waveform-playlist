---
'@waveform-playlist/core': minor
'@waveform-playlist/annotations': major
'@waveform-playlist/browser': major
'@waveform-playlist/ui-components': patch
'@dawcore/components': patch
---

An Enter held on an action button of the annotation list (`AnnotationList`'s `actions`, `AnnotationText`'s `controls`) runs the action once. It ran again at every repeat of the key, so holding Enter on a split button split the annotation again and again. An action that is a step sets the new optional field `repeats: true` of core's `AnnotationAction`, and a held Enter then goes on as before.

A held Enter flips a toggle once: Mute and Solo in both editors (`<TrackMuteButton>`, `<TrackSoloButton>`, `<daw-mute-button>`, `<daw-solo-button>`, and ui-components' `Button` and `BaseControlButton` with `aria-pressed`), and React's `<LoopButton>` and `<SetLoopRegionButton>`.

A held Enter presses `<daw-record-button>` once: with no track selected it sent a `daw-recording-error` per repeat.
