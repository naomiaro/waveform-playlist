---
name: state-ownership
description: Use when designing, planning or reviewing a change in packages/ that adds, moves or shares state - a prop paired with a change callback, a provider or context value, a store or cache, engine or adapter state mirrored in React, undo history, a value two components or two packages both read or change - and when a bug looks like state reverting, a lost update, a value that is stale after loading, or two parts of the system disagreeing.
---

# State ownership

**Every piece of state has one owner. Everything else subscribes to it and
changes it by asking the owner.** (Maintainer, 2026-11-13.)

Scope: every package. It applies to a design before code, to a review, and to
a bug hunt.

## First: the owner table

Before any design text, write this table for every piece of state the change
reads or writes. It is the first thing in the design message, the plan and the
review.

| State | Stored where (EVERY place) | Who writes each place | Owner | How others change it |
| ----- | -------------------------- | --------------------- | ----- | -------------------- |

Fill "Stored where" from the code, not from the feature's description: every
`useState`, ref, field, Map and array that holds the value or a copy of it, in
React, in the engine, in an adapter and in the app. Count these as places:

- **The app's state behind a controlled prop.** `<X value={v} onChange={setV}>`
  stores the value in the app. If the library also keeps and changes it, that
  is two places.
- **A "working copy"** that is reset from a prop, or overwritten from an event.
- **A ref or a state that mirrors** another object's state.
- **A snapshot** (undo history, a drag's saved start) that captures values
  some other object owns.

Not a second place: a value computed from the owner during render, a cached
projection that is never written back, a one-way cache downstream (what an
audio adapter holds).

## A row with two places

When a row has more than one entry under "Stored where", the next message to
the maintainer is about that row and has these five parts, in this order, and
nothing after the fifth:

1. The owner table.
2. The row with two places, in a sentence: what is stored twice, and who
   writes each.
3. One sequence in which the two places disagree (next section).
4. The options, each named, with what it costs: make one place the owner and
   have the other subscribe (say which, for each candidate), or keep both for
   now and say which side wins in each order.
5. The recommendation, and the question.

The feature's own design, its API and its tests are the following message,
written for the option the maintainer chose.

This holds when the two places are older than the change. A feature that adds
a field to state with two owners gives the field two owners.

## The order of events

- **When a listener must tell apart why one event happened, put the reason on the event.** A field the caller sets around a call (`_takeDropped` around `updateTrack`, read by the subscriber the call delivers to) couples the listener to the delivery order: it holds only while delivery is synchronous and not already in progress. A `cause` on the event (`ArrangementRemovedClip.cause: 'noAudioLeft' | 'requested'`) holds in any order, and the caller reports its own reasons after the call returns.

For every row that is written from more than one place, or across a callback,
a promise or an effect, write the sequence both ways round: A writes then B,
B writes then A. For each step say what value each place holds.

Look for a write whose value was computed earlier than it lands. A callback
that hands back a whole array or object is one: the array was built from an
older state, and storing it overwrites whatever was written in between. A
functional update does not help when the payload itself is the old whole value.

In React the order within one commit is: render, layout effects, passive
cleanups, passive effects; then async continuations and store notifications.

## After choosing an owner

- **A record of what another part holds compares every field that part was given.** An editor that remembers what it registered with a subsystem, to send only changes, must key its comparison on everything the registration carries (the clip's audio AND its track AND the part it plays), not on the field that first needed it. Compared on the audio alone, a move between tracks, a trim and a split all read as "no change", and the subsystem keeps a stale track and range. Keep the record as one object while nothing in it changes, so an identity diff sees only real changes. Empty the record when the other part is disposed (a disconnect that disposes a controller), so the next sync registers everything again; a re-registration tied to another event (an engine attach) misses the cases where that event does not happen.
- **Moving a seam is not removing it.** List every other object that still
  stores the value. If one of them writes back to the owner, there are still
  two owners.
- **When the arrangement becomes the owner, list what each write now does there.** Every `updateTrack` is an undo step that clears redo, and the adapter gets every track change that is not of a view field (`TRACK_VIEW_FIELDS`); a drawn-only change that reaches the native transport stops the track's playing sources. A write that changes nothing the user can see returns the track it was given (no step), compared on what is drawn (`renderMode ?? 'waveform'`), not on the stored field: an unchanged Apply, or `setRenderMode('waveform')` on a track with no mode, is otherwise an empty undo step. And a value that gets undo steps gets them from the page's own code too: a page that sets it after the track has entered has `canUndo` before its user did anything. Say so when the maintainer is asked, and in the upgrade entry; a test fixture that starts to fail on `canUndo` is the sign.
- **A new owner keeps the shape the old one had.** Before moving a value, read how the old owner stores it and which inputs make that differ from the obvious shape: the zoom is kept as an INDEX into the app's `zoomLevels`, because with a level given twice, or unsorted levels, an index and a level step differently (a `zoomOut` that stops, a level that cannot be reached). List the rules the old owner applied by itself (the engine cleared the selected track for some kinds of change and not for `setTracks`): each one has to be carried over or asked about.
- Ask the reviewer one question before any other: "which state here is still
  stored in two places, and which place writes back?"
- State a consumer can see changes hands: list what each consumer tree does
  before and after (the skill `design-proposals`, "Nothing breaks is a claim
  about behaviour").

- **A consumer does not infer what the owner did from a diff of its state.** A diff of `getTracks()` across notifications reads another subscriber's edit in the same delivery as a removal, and misses an add made from inside a delivery. The owner says what it did, on the change it did it in (`ArrangementChangeInfo.removedClips`; the annotation store's `{ renamed }`, which lets the provider's selection follow a rename that a diff would read as a removal and an add).

## Run it where both sides are real

A sequence that crosses React and the engine is run in a browser before it is
called correct: unit tests with a fake adapter can pass while a real page
loses rows. The probes are in the skill `browser-probes`, the dev-server rules in
root `CLAUDE.md` and the skill `e2e-playwright`.

## Shapes that hold one owner

| Need                                                                       | Shape                                                                                                                                                                                                     | In this codebase                                                                                                                                                        |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Many readers, few of which care about each change                          | An owner object with `subscribe` / `getSnapshot`, read with `useSyncExternalStore` and a selector that returns a primitive or a cached object; changed through its methods                                | `ValueSource` (`packages/core/src/valueSource.ts`), `EffectsRack` (`packages/browser/src/effects/effectsRack.ts`)                                                       |
| Feedback during a gesture, one committed change at the end                 | A view-only preview that only the affected component follows; the owner is written once, on release; cancel clears the preview                                                                            | `annotationPreview` (`packages/browser/src/providerInternals/useAnnotationState.ts`), the trim preview (`providerInternals/useTrimPreview.ts`)                          |
| Data the app, the view and the audio engine all change                     | An owner object the app creates and hands to the provider; the provider derives what it publishes during render and writes nothing back; every change is a method call on the owner                       | The `Arrangement` (`packages/engine/src/arrangement/`), made with `useCreateArrangement`, read through `useArrangementView` (`packages/browser/src/providerInternals/`) |
| State with rules for what each event does in it, the same in several hosts | One pure function (`state`, `event`, facts) that returns the next state and what the host has to do, and one object that keeps the state and runs that; each host gives it a small port and holds no rule | The play state: `playTransition` and `createPlayback` (`packages/core/src/playback/`), over the engine or the media player of both React providers and `<daw-editor>`   |
| State that must survive a remount                                          | The owner lives outside the component; no effect cleanup clears it                                                                                                                                        | `EffectsRack`; the skill `react-patterns`, "A store owned by a hook"                                                                                                    |
| An option several components draw with                                     | One small context, read where it is used; no prop beside it                                                                                                                                               | `WaveformViewOptions`                                                                                                                                                   |

## Common mistakes

- Calling the app's state "the single source" while the engine keeps and edits
  a copy.
- Fixing one disagreement between two owners with a guard, a merge or a flag.
  Each closes one sequence; the next sequence needs another.
- Putting a new field on an object without asking who owns the object.
- Writing every pointer move of a drag into the owner.
- Declaring a value derived when something writes it back.
- An example or a guide that keeps an app copy of what the provider owns (the
  selected track) and joins the two with effects: a key pressed right after a
  focus moved acts on the old copy. Read `useSelectedTrackId()` under the
  provider and write with `useEditorControls()`; move the code that needs them
  below the provider. To test it, send the key from inside the page one
  `setTimeout(0)` after the focus: Playwright's own key press is often too late
  to hit the gap.
