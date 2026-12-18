---
'@dawcore/components': patch
---

`<daw-editor>` sends `daw-error` with `operation: 'adapter'` for every change the playout adapter threw on (#1237): also when audio arrives after its clip was added (only logged before), on a call the page makes on the arrangement itself (the call still throws), and on a change made from inside a listener while another is delivered (#1255; its error was lost). These are sent at the end of the task; an edit of the editor's own is reported before its method returns, as before. Each failure is one `daw-error`, so a `<daw-clip>` moved between tracks sends two when the adapter throws on both halves of the move (with two error objects). Needs `@waveform-playlist/engine` 16.0.0-next.4 or later (the `adaptererror` event).
