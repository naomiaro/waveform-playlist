# What the timeline spaces evenly: time or beats

A working document for parts 3 and 4 of #1234, one pull request for both editors. It is removed from the branch before the merge. It replaces the parts on the axis in the design of 2026-12-26, which was written when the song still counted in ticks.

## Decided (maintainer, 2026-12-26 to 2026-12-28)

- Even time is the default in both editors. Even bars are asked for.
- `<daw-editor timeline-axis="beats">`, after `import '@dawcore/components/beats-axis'`. React: `timelineAxis={beatsAxis}` with `beatsAxis` from core, no string values, on both providers.
- `samplesPerPixel` is the only zoom. With even bars it is the zoom at 120 bpm. `ticks-per-pixel` is removed.
- Code for even bars is in no bundle that does not ask for it. A test bundles an app for each editor.
- What an audio track without a `timebase` keeps at a tempo change goes by the axis: seconds in even time, beats in even bars. It went by `scale-mode` in `<daw-editor>`.
- React hook: `useTimelineAxis()`. The axis has `pixelAtSeconds`, `secondsAtPixel`, `pixelAtBeat` and `beatAtPixel`.
- `editor.timelineAxis` takes the words of the attribute, `'time'` and `'beats'`, and no object.
- An import of `beats-axis` that arrives after the editor is drawn is followed: it draws even time until then. It warns only when none has arrived shortly after the start.

## Who owns what

| Value                              | Owner                             | Readers                                            |
| ---------------------------------- | --------------------------------- | -------------------------------------------------- |
| Tempos and time signatures         | the arrangement                   | the axis                                           |
| The zoom, `samplesPerPixel`        | the view                          | the axis                                           |
| Which axis                         | the app: attribute, or prop       | the view, the engine's `audioTimebase`             |
| What the ruler shows, `scale-mode` | the app                           | ruler, grid, snap                                  |
| The axis object                    | computed from the above, replaced | everything that turns a place into a pixel or back |

`scaleMode === 'beats'` means two things in `daw-editor.ts` today: the ruler shows bars, and bars are drawn evenly. Each reader gets the one it means.

## The registration in `<daw-editor>`

Run in Chromium, Firefox and WebKit: with `import '@dawcore/components'` before `import '@dawcore/components/beats-axis'`, an editor in the page connects BEFORE the second module runs; a microtask queued in its connect runs after it. So:

- the import is followed when it comes later: editors that ask for even bars draw them from then on;
- the warning is given from a timer, never at connect.

`tsup.config.ts` has one entry and `splitting: false`: with a second entry the registry would exist twice. The two entries have to share it, in both formats.

## The exported React parts

One value named `axis` replaces `samplesPerPixel` where it places things, and `sampleRate` where it was only needed for that (maintainer, 2026-12-28): `Clip`, `Playhead`, `PlayheadWithMarker` and what `renderPlayhead` receives, `SnapToGridModifier`, `ClipCollisionModifier`, `useAnnotationDragHandlers`. An app passes what `useTimelineAxis()` returns.
