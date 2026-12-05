---
name: shared-code
description: Use when adding, changing or fixing behaviour in one of the two editors (React in packages/browser, ui-components, annotations, recording, spectrogram; web components in packages/dawcore) or in one of two sibling packages - a key binding, a default value, a limit, a formula, a parser, a validation, a table of names - before writing it, to find whether the other side already has it; when a bug is fixed on one side only; when a review or an issue says the two editors behave differently; and when a test file copies another package's tests.
---

# Shared code: one implementation for both editors

**Logic that both editors need exists once, in the lowest package both can
reach, and both read it.** (Maintainer, 2026-12-03: "make react and dawcore
share code".) A second copy is a second owner of a rule: a fix lands in one
editor, the other keeps the bug, and the copies drift until the editors
disagree.

This is the code-level sibling of the skill `state-ownership` (one owner per
piece of state) and of root `CLAUDE.md`, "One Owner per Exported Name".

## When to look

Before writing, and again in review of the final diff:

- **Any change to what a user or an app can observe in one editor.** Ask
  "does the other editor do this too?" before the first line. If it does, the
  change is to the shared code, or it creates the shared code.
- **A bug fix on one side.** Find the twin (table below) and run the same
  reproduction there. A twin that does not have the bug usually has the fix
  written inline: that inline fix is what to move down.
- **A literal that states a rule:** a key name, a default (`30`, `0.1`,
  `1024`), a threshold, a list of accepted values, an error message's
  condition. Rules are shared; a literal that only styles one view is not.
- **A function with no framework in its body** inside a React hook or a Lit
  element: no hook call, no `this`, no DOM of the component. It is a candidate
  for core whether or not the twin has it yet.
- **A test file that imports only another package's function.** It is a copy
  of that package's tests: delete it, and keep in this package the tests of
  what this package adds (the list it builds, the order, the wiring).

## How to find the twin

| React | dawcore |
| --- | --- |
| `packages/browser/src/components/KeyboardShortcuts.tsx`, `hooks/usePlaybackShortcuts.ts` | `packages/dawcore/src/elements/daw-keyboard-shortcuts.ts` |
| `packages/browser/src/hooks/useAnnotationKeyboardControls.ts`, `useAnnotationDragHandlers` | `packages/dawcore/src/elements/daw-annotation-track.ts`, `interactions/annotation-drag.ts` |
| `packages/browser/src/hooks/useClipSplitting.ts` | `packages/dawcore/src/interactions/split-handler.ts` |
| `packages/browser/src/hooks/useClipDragHandlers.ts` | `packages/dawcore/src/interactions/clip-pointer-handler.ts` |
| `packages/browser/src/hooks/useExportWav.ts` | `packages/dawcore/src/interactions/export-audio.ts` |
| `packages/browser/src/components/TrackControlPieces.tsx` | `packages/dawcore/src/elements/daw-track-controls.ts` and the track control elements |
| `packages/recording/src/hooks/` | `packages/dawcore/src/controllers/recording-controller.ts`, `interactions/recording-clip.ts` |
| `packages/spectrogram/src/` (React) | `packages/dawcore/src/controllers/spectrogram-controller.ts`; both over `@dawcore/spectrogram` |

The table is a start, not the search. Search by what the code DOES, because
the two sides name things differently:

- the literal: `git grep -n -F "'Escape'" -- packages` (quote globs; root
  `CLAUDE.md`, "Searching");
- the user-facing word, in both spellings: `clipSplitting` / `splitting`,
  `additionalShortcuts` / `customShortcuts`, `linkEndpoints` / `link-endpoints`;
- the core helper one side already calls, and its wrapper: `git grep -n -w -e
  matchesKeyBinding -e handleKeyboardEvent -- packages` lists every caller,
  and a side that calls neither has its own copy.

An empty result for something both editors plainly do means the search is
wrong, not that the twin is missing.

## Where the one implementation goes

| The logic is | It goes in | Examples there now |
| --- | --- | --- |
| framework-free and needs no audio engine | `@waveform-playlist/core` | `keyboard.ts`, `shortcuts.ts` (the built-in keys and `bindShortcuts`), `annotations/boundaries.ts`, `mixerGesture.ts`, `clipFades.ts`, `panStage.ts`, `utils/meterLevels.ts`, `effects/registry.ts` |
| about tracks, clips, undo or loading | `@waveform-playlist/engine` (the arrangement) | move, trim, split, the mixer setters |
| a framework-free half of a feature package | `@dawcore/<feature>` with the React wrapper depending on it | `@dawcore/spectrogram` (`@dawcore/midi` is framework-free with no wrapper) |

- **A shared formula takes the unit each editor keeps its state in.** Write it
  unit-free and let each side pass its own: core's `endlessTimelineEnd` gets
  seconds from React, whose zoom is anchored in seconds, and pixels from
  `<daw-editor>`, whose zoom keeps the scroll position in pixels. A width
  computed in seconds can land a hair under its pixel (2399.9999…) and a
  floor drops a pixel: snap the result to whole pixels on the side that
  computes in seconds.
- **Data plus one small function, not a framework.** Shared keys are a
  set of bindings per action (`ShortcutBindings<action>`) and `bindShortcuts(bindings, handlers)`; each
  editor still owns its handlers and its listener. The remap is shared too
  (`remapBindings`): both editors take the same maps under the same names.
- **No re-export to save an import** (root `CLAUDE.md`, "No Cross-Package
  Re-Exports"): both editors import the name from the package that owns it.
- **A new export is public API.** Name it in the design message, check the
  name is free in every package (`oneOwnerPerExport.test.ts` scans them), and
  add it to `website/docs/llm-reference.md` and the owner package's notes.
- **Moving code down changes its tests' home.** The rule's tests go with it
  (core); each editor keeps a test that presses or calls through its own
  surface, so a copy written back inline fails there.

## What stays separate

- Rendering and lifecycle: a React component and a Lit element that draw the
  same thing are two implementations by design. Share what they compute, not
  what they render.
- Two values that differ (dawcore's `<daw-annotation-track height>` default is
  32, React's 30): a difference can be a ruling. Grep the notes for
  "(maintainer" before merging them, say what differs and ask.
- Descriptions and other drawn text: each editor passes its own (skill
  `translatable-strings`).

## Before telling the maintainer the two sides now share

Merging two copies picks one behaviour for both. List where the copies
differed (each input, what each side did) and put the differences to the
maintainer with the result: every one is a behaviour change for one editor,
and it needs a line in that editor's upgrade notes (`website/docs/react/upgrading.md`,
or "Upgrading" in `packages/dawcore/README.md`) and in the changeset.
