---
'@dawcore/components': patch
---

`<daw-editor>`: a clip whose audio is still loading dims its body (the box and its `.dat` peaks, `.placeholder-body`) by `--daw-placeholder-clip-opacity`, and its header keeps full opacity (#1110), as in the React editor. Before, the whole clip was dimmed, header included, and its name fell under the 4.5:1 WCAG 1.4.3 asks for text. The box's `--daw-wave-color` tint starts below the header too. A clip whose audio failed is drawn as before.
