---
sidebar_position: 17
description: 'What the editor announces to screen readers, and how to translate, change or silence each message'
---

# Screen Reader Announcements

A pause, an undo or a finished export changes something the user's focus is not on. A sighted user sees it; a screen reader says nothing unless the page tells it to. Both providers do that: they say what happened through two live regions, and an app adds nothing for it.

`<daw-editor>` says the same things in the same words. Its side is at the [end of this page](#in-daw-editor), and so is that of [`<daw-player>`](#in-daw-player), which says what `MediaElementProvider` does.

## What Is Announced

| What happened                                              | The English message                                                                     |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| A clip was moved, trimmed, split, added or removed         | `Kick moved to 4.5 seconds`, `Kick trimmed, 1 second to 3 seconds`                      |
| A key, a button or a typed time can take a clip no further | `Kick cannot be moved further`                                                          |
| A track was added, removed or moved                        | `Track Bass removed`, `Track Bass moved to position 2 of 4`                             |
| Undo, redo                                                 | `Undone: move clip Kick`, `Redone: volume, Bass`                                        |
| Everything that was loading has loaded                     | `Bass loaded`, `4 tracks loaded`                                                        |
| Pause, Stop                                                | `Paused at 12.34 seconds`, `Stopped at 1 minute 4.5 seconds`                            |
| A play came to the end it was given                        | `Playback ended, cursor at 2 seconds`                                                   |
| An export finished                                         | `Export finished`                                                                       |
| A recorded take ended                                      | `Recorded 8.2 seconds on Vocals`; `Recording stopped` when it is not saved within 3 s   |
| Audio could not be loaded                                  | `Bass could not be loaded`, `5 files could not be loaded: Bass, Drums, Keys and 2 more` |
| An export, a recording or the start of a take failed       | `Export failed: …`, `Recording failed: …`                                               |
| No microphone, with no take asked for                      | `Microphone not available: …`                                                           |

The failures interrupt what is being read; everything else waits for a pause in it. Each failure is said, and of several undos in quick succession the last two.

**"Playback ended" is said only for a play that had an end.** Under `WebAudioProvider` a plain Play has none: it rolls on past the last clip until Stop or Pause. A play has an end when it plays a selection, when it plays an annotation with continuous play off, or when the app gave it one (`play(start, duration)`). Under `MediaElementProvider` the end of the audio is an end too.

Under `MediaElementProvider`, which has no clips to edit, only the audio that loaded or could not be loaded, Pause, Stop and the end of playback are announced.

## What Is Not Announced

- **The start of playback.** It is heard.
- **What the focused control says itself**: mute, solo, volume, pan, loop, a selected track, a new track name. An undo or a redo of one is announced, because then the focus is on something else.
- **Anything that changes all the time**: the position (`AudioPosition` is a `timer`, read when the user asks), "Loading…".
- **A change that is no undo step**: `arrangement.setTracks()`, `addTrack()` without `{ undoable: true }`, a removal with `{ undoable: false }`. It is your app that decides what these mean to the user: say it with [`useAnnounce()`](#announce-something-of-your-own).
- **An undo or a redo that changes nothing**, because the step it goes back over left everything as it was.
- **What another arrangement, or new audio, does to playback.** `WebAudioProvider` given another `arrangement`, and `MediaElementProvider` given another `source`, end the play of the one before and say nothing of it (that the new audio has loaded is said): a "Stopped" there would report something the user did not do. Say what was opened with `useAnnounce()`, in the same handler if you like; the live regions stay. A Pause or a Stop of the user from just before is still said. A take that another arrangement ends is saved into its own arrangement, and not announced either; one that is lost is.
- **An edit made of several kinds of change**, such as a transaction that moves a clip and renames a track. Say what it was with `useAnnounce()`; its undo says `Undone: several changes`.
- **A take that starts**, because the open microphone would record the words. Silence means that it records: a start that fails is always announced. For users with headphones, give `recordingStarted` a text (below).

While a take records, no message of the library is said except a failure of the recording. What happened meanwhile is said after the microphone has stopped, and so is a microphone that was unplugged (the take up to there is kept). A microphone change that is refused because a take is running is not announced: the take goes on, and `error` has the reason. A level meter that fails to start is in `error` only, too: the microphone may still record.

## Change, Translate or Silence a Message

`announcementText` on either provider replaces any message. Each one is a function of what happened, and a message you leave out stays English:

```tsx
import type { AnnouncementText } from '@waveform-playlist/core';

const seconds = (time: number) =>
  `${time.toLocaleString('de', { maximumFractionDigits: 2 })} Sekunden`;

const ANNOUNCEMENTS: Partial<AnnouncementText> = {
  untitledTrack: 'Ohne Namen',
  paused: ({ position }) => `Pause bei ${seconds(position)}`,
  stopped: ({ position }) => `Gestoppt bei ${seconds(position)}`,
  clipMoved: ({ clip, count, start }) =>
    count > 1 ? `${count} Clips verschoben` : `${clip} verschoben nach ${seconds(start)}`,
  // An empty string silences a message
  exportFinished: () => '',
  // Silent unless you give it a text: the microphone is open
  recordingStarted: ({ track }) => `Aufnahme auf ${track}`,
};

<WebAudioProvider
  arrangement={arrangement}
  createAdapter={createAdapter}
  announcementText={ANNOUNCEMENTS}
>
  <Waveform />
</WebAudioProvider>;
```

Times arrive in seconds. Write them as words (`1 minute 4.5 seconds`): a screen reader reads `01:04.500` as single digits, or as a time of day.

`count` is above 1 when one edit changed several clips or tracks; the other fields are then those of the first one. `undone` and `redone` get the kind of edit (`edit`, an `ArrangementEditKind`) with its track and clip. An undo of tempos (`'tempoChange'`) and one of several kinds of change (`'several'`) name no track: `track` is an empty string. The [LLM reference](/docs/llm-reference#announcements) lists every message with its fields.

The texts are read when a message is said, so a change of language needs nothing more than the new prop. A function that throws, or returns something that is not a string, gives the English message, with a warning in development.

## Announce Something of Your Own

`useAnnounce()` returns a function that says a message through the same live regions. It works under either provider and never re-renders the component:

```tsx
import { useAnnounce } from '@waveform-playlist/browser';

function SaveButton() {
  const announce = useAnnounce();
  const handleSave = async () => {
    try {
      await save();
      announce('Mix saved');
    } catch {
      announce('The mix could not be saved', { assertive: true });
    }
  };
  return <button onClick={handleSave}>Save</button>;
}
```

`{ assertive: true }` interrupts what is being read. Keep it for failures.

Your own messages are said during a take as well.

## Do Not Announce Twice

- **Remove your own live region for what is in the table**: a `role="alert"` around the message of a failed export or the `error` of `useIntegratedRecording` is read besides the announcement. Keep the text on the page, without the role.
- `useRecording` and `useMicrophoneAccess` used by themselves belong to no arrangement, and their errors are not announced. An alert of your own is right there.
- `onPlayRefused` and `onAdapterError` are not announced either.

## Dialogs

A modal dialog makes the rest of the page inert, and live regions in the inert part are not read. The provider's regions are where the provider is: an editor inside the dialog is heard, one behind it is not. For something the user starts from a dialog, close the dialog first, or show the result in it.

## In `<daw-editor>`

The table, the texts and the rules above are the element's too:

```js
const editor = document.querySelector('daw-editor');

editor.announcementText = {
  paused: ({ position }) => `Pause bei ${position.toFixed(1)} Sekunden`,
  exportFinished: () => '',
};

editor.announce('Mix saved');
editor.announce('The mix could not be saved', { assertive: true });
```

`microphoneFailed` is said here for a microphone that goes away during a take only: the page opens the microphone and hands the element a stream, so a refused permission is your page's to report, with `editor.announce(message, { assertive: true })`. `startRecording()` without a stream says `Recording failed: No microphone stream available`, and with a stream whose microphone has ended it says that.

Both are JavaScript only; there is no attribute. A `<daw-track>` or clip element your page appends or removes is no undo step, so only the audio that loads for it is announced; a user's edit (a drag, a key, a remove button, a dropped file) is.

## In `<daw-player>`

The element has the same `announcementText` and `announce()`, and says of its one track what `MediaElementProvider` says: that the audio loaded or could not be loaded, Pause, Stop and the end of playback. A new `src` during playback says nothing of the play it ends, and neither does a `load()` or a `src` that the page gives the audio element itself. `MediaElementProvider` does the same.

Give the player a `name`, or the messages about its audio say `Untitled`:

```html
<!-- "Episode 12 loaded" -->
<daw-player src="/audio/episode-12.mp3" name="Episode 12"></daw-player>
```

A new `name` alone is not announced.

The same `src` set again, or a player moved in the page, loads its audio again without saying so.

A `peaks-src` that cannot be read is not announced: the player plays without a waveform.

## Next Steps

- [Playback Controls](/docs/react/guides/playback-controls) - What plays, and where it ends
- [Recording](/docs/react/guides/recording) - Takes and their errors
