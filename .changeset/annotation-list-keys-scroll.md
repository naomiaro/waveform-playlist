---
'@waveform-playlist/browser': patch
---

An arrow key, Home or End pressed in the annotation list keeps the focused row on screen: the page scrolls to it when it is outside the window, as with `<daw-annotation-list>`. Before, the focus could move to a row that was out of sight. For a widget of your own, `useAnnotationKeyboardControls` leaves the scrolling to the browser unless the widget is inside one of the `getScrollContainers`, which the hook scrolls itself.
