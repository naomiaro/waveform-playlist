# Annotation widgets: keys scoped to a focused lane or list (#723, #1085)

Rulings: the top of #723's body (2026-12-04 and 2026-12-07) and of #1085's.

## Owner table

| State | Owner | Others |
| --- | --- | --- |
| The selected annotation | React: the provider (`activeAnnotationId`); dawcore: the `<daw-annotation-track>` (`activeAnnotationId`) | Lane and list read it; a key or click asks the owner |
| Which element is the Tab stop | derived during render: the selected annotation, else the first | nothing stored |
| Whether a key press in this widget should move DOM focus after the commit | the widget, a ref set by its own key handler and cleared after the focus | never shared |
| Which list row is "entered" (F2) | the list component, local state | — |
| The remap | React: provider option `annotationList.shortcuts` (`useAnnotationOptions().shortcuts`); dawcore: `track.annotationShortcuts` | both widgets read it |

## Core (both editors call it)

`annotations/widgetKeys.ts`:

- `annotationWidgetAction(event, bindings, { count, index, selected, editable })` → `AnnotationShortcutAction | null`. `index`: the annotation the widget's Tab stop is on (-1 when none). Rules: a repeat is ignored; a key the focused control owns (`keyBelongsToFocusedControl`) is not an annotation key; selection keys need `count > 0`; `clearSelection` needs `selected`; the boundary keys need `editable` and `selected` (dawcore's rule; React's keys did not ask for `editable`); `playActive` needs `index >= 0`.
- `annotationIndexAfter(action, count, index)` → the index a navigation action moves to (next/previous wrap; from -1 next is 0 and previous is the last), or `null` for an action that does not navigate.
- `annotationBoxName(label, start, end)` → `"<label> 0:01.000–0:03.500"` (no English word: the label is the app's text).
- `annotationRowKey(event, entered)` → `'enter' | 'leave' | null`: F2 on a row enters it, Escape in an entered row leaves it.
- `DEFAULT_ANNOTATION_WIDGET_LABEL` = `'Annotations'`.

## React

- Lane (`AnnotationBoxes`): the wrapper gets `role="listbox"`, `aria-orientation="horizontal"`, `aria-label`, `onKeyDown`; each box `role="option"`, `aria-selected`, `tabIndex` 0/-1, `aria-label` from `annotationBoxName`. Integration props: `AnnotationBoxesWrapperIntegrationProps.widgetProps`, `AnnotationBoxIntegrationProps.tabIndex` / `accessibleName`. Handles: `tabindex=-1`, no button role.
- List (`AnnotationText`): `role="grid"` with `aria-label`; each row `role="row"` > `role="gridcell"` with `tabIndex` 0/-1 and `aria-selected`; fields and buttons `tabIndex=-1` until the row is entered. A custom row gets `fieldTabIndex` in `RenderAnnotationItemProps`.
- `useAnnotationKeyboardControls`: no listener, no `enabled`, no `continuousPlay`; `onPlay(annotation)`; returns `onKeyDown`. The library's widgets call it.
- The app's shortcuts and Stop while playing still go first: `<KeyboardShortcuts>` publishes a "takes first" check through a provider-held registry that the widgets ask, as dawcore's `shortcuts-first.ts`.
- `<KeyboardShortcuts>` loses `annotations` and `annotationShortcuts`; `playback` and `undo` work under `MediaElementProvider` (splitting stays off there).

## dawcore

- Lane (annotation controller): `role="listbox"`, `aria-orientation="horizontal"`, `aria-label` (track `name`, else the default), boxes as options; keydown on the lane element.
- `<daw-annotation-list>`: grid as in React; the text span leaves the Tab order until F2.
- `<daw-annotation-track>`: no `keyboard-controls`, no `document` listener; the lane and the list hand their key presses to it.
