---
sidebar_position: 3.5
description: 'Select, move, trim and remove clips with the pointer, the keyboard or the clip panel'
---

# Editing Clips

A user can edit the clips of the multitrack editor in three ways: by dragging, with keys on the focused clip, and with a panel of buttons and time fields. All three have the same limits and the same snap, and each edit is one undo step.

```tsx
import { audioTrack } from '@waveform-playlist/core';
import {
  ClipInteractionProvider,
  useCreateArrangement,
  WaveformEditor,
  WebAudioProvider,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';

function Editor() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/kick.mp3', name: 'Kick' }),
  ]);
  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      <ClipInteractionProvider snap="smart">
        <WaveformEditor />
      </ClipInteractionProvider>
    </WebAudioProvider>
  );
}
```

`ClipInteractionProvider` makes the clips editable. `<WaveformEditor>` then also draws the panel, `<ClipControls />`, below the tracks. A view you [compose yourself](./composing-the-view.md) has the keys too, and you place the panel.

## Select a Clip

A click on a clip selects it, and its track with it; a click beside the clips selects none. A press on the clip's header or on a trim handle selects it too, and puts the focus on it. The selected clip has a mark, a line around it in the theme's [`selectedClipIndicatorColor`](./theming.md#the-selected-clip).

```tsx
import { useEditorControls, useSelectedClipId } from '@waveform-playlist/browser/web-audio';

function DeselectClip() {
  const { selectedClipId } = useSelectedClipId();
  const { setSelectedClipId } = useEditorControls();
  return (
    <button onClick={() => setSelectedClipId(null)} aria-disabled={selectedClipId === null}>
      Deselect clip
    </button>
  );
}
```

The selected clip is always a clip of the selected track. Selecting another track, removing the clip or moving it off the track leaves no clip selected. `setSelectedClipId(id)` selects the track as well; `null` leaves the track as it is.

## Keyboard

The clips are one list, and one stop of the `Tab` key: the selected clip, else the one selected last, else the first. While a clip has the focus:

| Key                           | Action                                                        |
| ----------------------------- | ------------------------------------------------------------- |
| `Left` / `Right`              | Previous or next clip of the track; at the end, the first one |
| `Up` / `Down`                 | The nearest clip of the track above or below that has clips   |
| `Home` / `End`                | First or last clip of the track                               |
| `Shift` + `Left` / `Right`    | Move the clip one step                                        |
| `[` / `]`                     | Move its start one step earlier or later                      |
| `{` / `}`                     | Move its end one step earlier or later                        |
| `Alt` with any of these edits | Ten steps                                                     |
| `Delete` or `Backspace`       | Remove the clip; the focus goes to the next one               |
| `Escape`                      | While an edit key is held: put the clip back where it was     |

A step goes to the next place the `snap` of the `ClipInteractionProvider` gives, or without a snap one pixel. A key that is held repeats, and is one undo step when it is released. With `Escape` the modifiers of the edit key may still be down (`Alt` of `Alt+[`). Windows takes `Alt+Escape` for itself, to switch windows: let go of `Alt` first there, which leaves the edit held as long as the other key is down. The key of a remapped `cancelEdit` works with other modifiers down too, but on macOS not a letter with `Alt`, which types another character there. What ends it without a release puts the clip back, as `Escape` does: a zoom, a change that moves, trims or removes the clip (an edit by your app, another tempo), clip interaction that is switched off, and a view that is removed or hidden. A change that leaves the clip in its place, such as a name, a gain, other audio or a `setTracks()` with the clip where it was, lets the key go on, as it does a drag: the clip keeps the change and gets the edit. With shorter audio, or a neighbour that comes closer, the edit goes only as far as it still can. Leaving the clip or the window makes the edit where it is, and so does `Cmd` going down: macOS then tells most browsers no more of the other key. The timeline scrolls with the clip: the whole clip stays in view, of a clip wider than the view the edge that was in view, and after a trim the edge that moved. Automatic scroll waits while the key is held. At a limit (another clip, the end of the audio, the start of the timeline) nothing changes, and a screen reader hears `Kick cannot be moved further`.

`Space`, `S`, `Cmd/Ctrl+Z` and the other [shortcuts](./playback-controls.md#keyboard-shortcuts) of `<KeyboardShortcuts>` work on a focused clip as elsewhere. A shortcut of your own in it (`additionalShortcuts`) that uses one of the keys above goes first, and so does its `Escape` for Stop while playing or recording: `Escape` then stops, and a second one puts the clip of a held key back.

On a keyboard layout that writes `[` `]` `{` `}` with `Alt` or `AltGr`, the trim keys do not do one step: on a German Mac keyboard `[` is `Alt+5`, which is the key for ten. Give the trim actions keys of that layout with `shortcuts` (below), or use the buttons of the [panel](#the-clip-panel).

To give an action another key, pass `shortcuts`. An action you leave out keeps its keys:

```tsx
<ClipInteractionProvider shortcuts={{ moveEarlier: { key: ',' }, moveLater: { key: '.' } }}>
  <WaveformEditor />
</ClipInteractionProvider>
```

The actions are the keys of core's `DEFAULT_CLIP_SHORTCUTS` (type `ClipShortcutMap`). With a `DragDropProvider` of your own, `shortcuts` is a prop of [`ClipInteractionOptions`](./custom-drag-setup.md#clipinteractionoptions).

## The Clip Panel

`<ClipControls />` shows the name of the selected clip, a field for its start and one for its length, a button for each step, and `Remove clip`. It is for users who cannot drag (WCAG 2.5.7) and for exact times.

- A step of a button is a step of a key: put the panel under the same `ClipInteractionProvider` as the view, or it has no snap.
- A time is typed as `83.5`, `1:23.5` or `0:01:23.500`, and `Enter` or leaving the field sets it. It is not snapped, and one past a limit stops at the limit. `Escape` puts the old time back.
- Text that is not a time stays in the field, with a message below it. The space for that message is always there, so a button does not move away under the pointer.
- With no clip selected the buttons are unavailable (`aria-disabled`) and the fields read-only, and all stay in the `Tab` order.
- After `Remove clip` the focus stays on the button, and no clip is selected.

In a view of your own:

```tsx
<ClipInteractionProvider snap="smart">
  <WaveformRoot>
    <WaveformTracks clipLabel="Takes">
      <WaveformClipHeaders />
    </WaveformTracks>
  </WaveformRoot>
  <ClipControls />
</ClipInteractionProvider>
```

## Translate the Words

`text` replaces the words of the panel; one you leave out, or a blank one, is English. `clipLabel` on `<WaveformTracks>` is the spoken name of the list (`Clips`).

```tsx
const TEXT = {
  label: 'Ausgewählter Clip',
  noClip: 'Kein Clip ausgewählt',
  start: 'Anfang',
  length: 'Länge',
  notATime: 'Keine Zeit. Beispiel: 1:23.500',
  removeClip: 'Clip entfernen',
};

<ClipControls text={TEXT} />;
```

The message for a clip at its limit is `clipAtLimit` of [`announcementText`](./screen-readers.md#change-translate-or-silence-a-message).

`<WaveformEditor>` takes no options for its parts: for a panel with your words, write the composition yourself as above.

## For a Screen Reader

The list is a `listbox` named `Clips`. In it each track is a `group` with the track's name, and each clip an `option` named after the clip and its times (`Kick 0:04.000–0:12.000`), in the order of the timeline. The headers and the trim handles are for the pointer only.

A view that is not editable has no list, no `Tab` stop for its clips and no selected clip by a click.
