---
'@dawcore/components': patch
---

Fix stale track order in the controls column and timeline, and a stale timeline length after a clip change, in a `<daw-editor>` that has no engine (reparented without a new adapter, or given no adapter yet). The timeline length also follows a change made while the editor was out of the page.
