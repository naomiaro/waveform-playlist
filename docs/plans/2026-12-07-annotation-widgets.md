# Plan: annotation widgets (#723, #1085)

Design: `docs/specs/2026-12-07-annotation-widgets-design.md`.

1. Core `annotations/widgetKeys.ts` + tests; export from the index; `AnnotationListOptions.shortcuts`; `RenderAnnotationItemProps.fieldTabIndex`. Build core.
2. dawcore (parallel with 3): lane listbox, list grid, track loses `keyboard-controls` and its document listener; tests; COMPONENTS.md, README "Upgrading", notes, the migration spec, the examples' markup.
3. React: hook (`onKeyDown`, `onPlay(annotation)`), the "takes first" registry, lane listbox, list grid, `<KeyboardShortcuts>` props, playback keys under `MediaElementProvider`; tests.
4. Docs: upgrading.md, llm-reference.md, llms.txt, the guides, the example pages, the notes; the changesets.
5. e2e: lane and list keys, F2 row entry, the MediaElement Space; axe entries for the annotation handles removed from `e2e/axe-known.ts`.
6. Remove this plan and the spec before the merge.
