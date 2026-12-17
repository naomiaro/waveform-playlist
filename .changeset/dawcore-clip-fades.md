---
'@dawcore/components': patch
---

`<daw-clip>` fades are carried into the arrangement (#489): a non-zero `fade-in` / `fade-out` and `fade-type` become the clip's `fadeIn` / `fadeOut` `Fade` objects on its loading clip and loaded clip (0 is no fade), `editor.updateClip(clipId, { fadeIn, fadeOut, fadeType })` changes them (one undo step), and the live `<daw-clip>` properties and attributes request the same changes. MIDI clips carry fades too.
