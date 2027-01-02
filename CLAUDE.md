# Claude AI Development Notes

This file contains important context, decisions, and conventions for AI-assisted development on the waveform-playlist project.

## Project Overview

Waveform-playlist is a multitrack Web Audio editor and player with HTML canvas waveform visualizations.
**Two branches:**

- **`dev`** is the default branch and the base of every PR: the current work. Its docs are published at `/waveform-playlist/next/`, and prereleases go to npm under `@next`.
- **`main`** is the stable line: the commit of the last release to npm `latest`, published at `/waveform-playlist/`. Nothing is developed there. A release moves it forward to the release commit on `dev` (a fast-forward; the project skill `release`, "From dev to main"); a fix for the stable line alone is a commit on `main` that is merged back into `dev` before the next release, with a real merge commit: a branch made from `dev`, `git merge origin/main` on it, and a PR of that branch merged with `gh pr merge --merge` (the exception to squash merging: a squash does not link the histories and the next fast-forward is refused; a PR whose head is `main` itself resolves a conflict by committing to `main`).
- **A release has one number,** `version` in the root `package.json` (`release` skill, "The release number"); the packages keep their own versions.

**Key Dependencies:**

- **Tone.js 15.1.22** (stable; the lockfile, website and examples) - Audio engine for playback, scheduling, and effects. `tone@next` (15.5.x) is also supported and gets its own CI job — see "Two Tone.js lines" in `packages/playout/CLAUDE.md`.

**Website aesthetic** — see `website/CLAUDE.md` for the Berlin-underground design system, dark-mode palette, and example styling guidelines.

## Project Roadmap

**Source of Truth:** `TODO.md` contains the complete multi-track editing roadmap and recently completed work.

**Whether a change is breaking never decides what is built, or when (maintainer, 2026-12-05).** Build the shape best practice asks for (the platform's guidance, WCAG and the ARIA patterns, this project's rules), also when it breaks consumers and also right after a release: another major is acceptable. A design or a question to the maintainer does not offer a weaker shape as "the non-breaking option", and nothing is pulled into a release to avoid a later major. The semver rules below say how a breaking change is labelled and documented, not whether to make it: the changeset's bump and the upgrade entry stay exact.

**Semantic Versioning:** Follow semver for all changes. Breaking changes require a major version bump. **Bumping a 0.x peer range is a MAJOR** for every package declaring it (e.g. `@dnd-kit/*` ^0.3→^0.5 → a `@dawcore/react` major): 0.x minors are breaking upstream, and consumers on the old range can't install. Removing an export in the same PR rides the same major. **A new REQUIRED field on an exported type a consumer can build is a major too**, also in a PR that only adds things: TypeScript code that builds the value (a `ClipPeaks`, for example) stops compiling. **So is widening a union a consumer can switch over exhaustively** (maintainer, 2026-12-06): new values of `SnapTo` stop a `switch` with no `default`, or a `Record<SnapTo, …>`, compiling. The bump level in a plan and the text of its upgrade entry must agree.

## Publishing Convention

**Every PR that changes `packages/*/src` adds a changeset** (`pnpm changeset`; pick `patch` for `@dawcore/*` — zerover, never minor/major; the one exception is `@dawcore/react`, which follows semver: `isZerover` in `scripts/release/workspace.mjs`). **Merging it publishes:** a push to `dev` runs `.github/workflows/publish-next.yml`, which versions the packages the new changesets name and their dependents as `x.y.z-next.N`, commits that bump to `dev` as `github-actions[bot]` and publishes them to npm under the dist-tag `next`. The next merge waits for that bump commit: a push to `dev` while the versions are being computed fails the run ("dev moved on"), and its changesets wait for the next one. Pull before branching again, and read `origin/dev`'s manifest and `npm view <pkg> dist-tags` before naming a version (a peer floor, for example): a branch cut before the bump commit names a version npm already has without the new export. **A PR that makes a package import a name its peer's released version lacks raises the package's hand-written range on that peer in the same PR** (skill `release`, "Hand-written peer floors"): the merge publishes the importer to `@next`, and the old floor admits a peer without the name. A merge without a changeset publishes nothing. A stable release (`latest`) is made by hand. Each package follows its own semver independently, and `changeset version` computes the bumps and the dependent cascade at the release.

**API that is on `dev` and not on `main` was never in a stable release** (`git show origin/main:<file>`): changing it is a correction of its pending changeset, not a removal, and the bump level is counted from `main`. **Correcting the text of a changeset that `@next` has already versioned publishes nothing to `@next`:** `.changeset/pre.json` lists those changesets (`changesets`), and while `dev` is in pre mode `changeset version` leaves them out of the release plan (they are read again when pre mode is exited, for the stable release's bumps), so the code change also needs a line in a NEW changeset for each package whose `src` it touches.

**A PR that removes or renames public API also greps `.changeset/` for the old names** (bodies and frontmatter), **and a PR that removes a behaviour greps for the behaviour's words** (a changeset can describe a behaviour without naming its API). The pending changesets are the source of the stable release's bumps and of its hand-written notes (`changelog: false`: no changelog file is written), so one that names removed API, or bumps a package for a peer it no longer has, is wrong in the release. Removing a peer dependency also touches the requirements line of `website/static/llms.txt` and the package's "Peer Dependencies" line in `PROJECT_STRUCTURE.md`. **Re-run that grep after every later removal in the same PR:** the first grep cannot find the names of a later batch.

**A change cut into parts that are not each a finished state goes as ONE PR (maintainer).** Every merge to `dev` publishes `@next`, so merging part 1, then 2, then 3, even minutes apart, publishes part 1 alone.

**Do not start a release unless the maintainer asks for one.** Everything about releasing (versioning, publishing with the hardware key, the republish cascade, peer floors, the release commit and the GitHub release) is the project skill `release` (`.claude/skills/release/SKILL.md`): load it before any `release:version`, `publish` or `gh release` command.

---

## Documentation Guidelines

**Where to track progress/updates:**

- ✅ **TODO.md** - Roadmap, recently completed work, session notes, progress updates
- ✅ **CLAUDE.md** - Architectural decisions, conventions, patterns (minimal, timeless)
- ✅ **PROJECT_STRUCTURE.md** - Architecture, file organization, data flow (NO progress/todos)

**PROJECT_STRUCTURE.md is audited after structural changes:** after adding packages, directories, or architectural subsystems, audit PROJECT_STRUCTURE.md and update it in the same PR. Structure/data-flow only — never progress notes or a changelog.

**When completing work:** update CLAUDE.md only if an architectural decision or pattern was established, and PROJECT_STRUCTURE.md only if structure/architecture changed.

**Design docs and implementation plans:** Design docs go in `docs/specs/YYYY-MM-DD-<topic>-design.md`; matching implementation plans go in `docs/plans/YYYY-MM-DD-<topic>.md`. Commit both during development — they drive the spec-review and task-execution workflow. **When implementation is finished, `git rm` both from the branch before the PR merges** — they're working documents, not durable records. The PR description carries the lasting summary of what was built and why.

### Documentation Maintenance

**API Source of Truth:**

- `WebAudioProvider`, `TrackState`, `ClipPeaks`, `TrackClipPeaks`: `packages/react/src/WebAudioProvider.tsx`
- Context value types and hooks of both providers: `packages/react/src/contexts/providerContexts.ts`, except the `MediaElementProvider`-only ones (`usePlaybackRate`, `useMediaElementTrack` and their value types), in `contexts/mediaElementContexts.ts`
- Context hooks, one per group of fields that change together (the table is in `packages/react/CLAUDE.md`, "Contexts Are Grouped by Change Rate"). Under either provider: `useIsPlaying`, `useCurrentTime`, `useSelection`, `useActiveAnnotation`, `useAnnotations`, `useAnnotationOptions`, `usePlaybackControls`, `usePlaybackRefs`, `useAudioSettings`, `useDisplaySettings`, `useZoom`, `useTimelineAxis`, `useAnnounce`. `WebAudioProvider` only (exported by `/web-audio`): `useEditorControls`, `useEngineRefs`, `useTimeline`, `useMixer`, `useTrackReorderPreview`, `useLoop`, `useSelectedTrackId`, `useSelectedClipId`, `useUndoRedo`, `useArrangement`. `MediaElementProvider` only (exported by `/media-element`): `usePlaybackRate`, `useMediaElementTrack`
- `MediaElementProvider`, `MediaElementTrackConfig`: `packages/react/src/MediaElementProvider.tsx`
- `useToneAdapter`, `UseToneAdapterOptions` (the Tone.js `createAdapter`; `WebAudioProvider` loads no engine itself): `packages/react/src/playout/useToneAdapter.ts`. Which names each entry of `@dawcore/react` exports: `src/index.tsx`, `web-audio.ts`, `media-element.ts`, `tone-adapter.ts`, `tone.ts`, and the `index` file of `src/ui`, `src/annotations`, `src/recording` and `src/spectrogram`
- `audioTrack()` and `AudioTrackOptions` (how a track names its audio): `packages/core/src/audioTrack.ts`
- The `Arrangement` (tracks, mix, undo history, loading): `packages/engine/src/arrangement/`; its React hooks `useCreateArrangement`, `useArrangementTracks`, `useArrangementSources`: `packages/react/src/hooks/`
- The annotation store (`AnnotationStore`, `AnnotationStoreOptions`, `createAnnotationStore`; the one owner of the annotations, both providers' `annotationStore` prop): `packages/core/src/annotations/store.ts`, `applyAnnotationBounds` in `bounds.ts`, the rule for moving an edge (keys and drag, both editors) in `edgeMove.ts` and `edgeDrag.ts`; its React hooks `useCreateAnnotationStore`, `useStoredAnnotations`: `packages/react/src/hooks/`
- Effects hooks return types: `packages/react/src/hooks/useDynamicEffects.ts`, `useTrackDynamicEffects.ts`
- Peak types (`Peaks`, `Bits`, `PeakData`): `packages/core/src/types/index.ts` (`webaudio-peaks` uses them and does not re-export them)

**Common Doc Drift:** Docs may reference deleted hooks, wrong property names (e.g., `gain` vs `volume`, `seek` vs `seekTo`), or properties attributed to wrong context hooks. Always cross-check docs against source interfaces.

**Verify docs render:** `pnpm --filter website build` (CSS calc warnings are pre-existing, harmless)

**Heading ids:** `## Title {#custom-id}` does not compile here (`MDX compilation failed`, with no line number). Link to the generated id and check it in the build output: the `id` of the `<h2>` in `website/build/docs/.../index.html` (code spans and punctuation are dropped, e.g. "`useIntegratedRecording`: a take stays on its track; pass `recordingTrackId` to the preview" becomes `useintegratedrecording-a-take-stays-on-its-track-pass-recordingtrackid-to-the-preview`).

**The built HTML writes heading ids without quotes** (`<h2 … id=core-context-hooks>`): a link checker over `website/build` matches `id="?([^"\s>]+)`.

**Package READMEs are a doc surface.** `packages/*/README.md` is what npm shows, and it is not under `website/docs`. When an attribute, prop or required field changes, grep `packages/*/README.md`, the root `README.md` and `examples/` as well as the website.

**Wrong documentation found on the way is corrected in the same PR (maintainer's rule, 2026-11-12).** Also when it is older than the PR and outside its subject: fix it, check the new sentence against the source line, and list it in the PR text. To check every documentation URL in the repository against the doc files that exist: extract `https://naomiaro.github.io/waveform-playlist/docs/<path>` from the tracked `.md`, `.txt`, `.ts` and `.tsx` files and test for `website/docs/<path>.md`.

**Do not write a PR's number into a file before the PR exists.** Issues and PRs share one counter, so an issue filed in between takes the number. Refer to the issue the work closes, or add the PR number after `gh pr create` has printed it.

**A new refusal makes older sentences about reaching the refused state half true.** When a rule starts refusing a state (a list of two kinds), search the docs for the transitions into it, not only its name ("setting `startBeat` and then `endBeat` makes it beat-based" holds only for an annotation alone on its track), and run the transition before rewriting the sentence.

**Check where an error lands before documenting how to catch it.** Trace the throw to where it stops, in each library, before writing the advice. In the React provider the engine calls are inside `try`/`catch` in an async function: React never sees the throw (an error boundary is the wrong advice), and the provider reports it through `onError` and stays in its loading state.

**Decide the doc surface in the design, before the first review.** When a change adds anything a consumer can see (attribute, prop, theme key), name the guide page in the design message; docs added after the review has started need review rounds of their own.

**The "Before" half of an upgrade snippet is checked against the old source too.** For each option copied across, read what the removed code did with it (`git show dev:<file>`): an option the old API ignored and the new one applies makes the two halves not equivalent.

**A sentence of the upgrade guide describes the release of the section it is in.** `upgrading.md` has one part per release ("From v16 to v17", "From v17 to v18"): before editing a sentence there, read the `## From …` heading above it, and change a sentence of an older part only when it was wrong for that release (check with the release's tag, `git show v17.0.0:<file>`). A behaviour that changes now goes in an entry of the current part or in a changeset.

**A rename entry goes first, and the rest of the upgrade guide uses the new names, "Before" samples and Find patterns included (maintainer).** The "Rename first" entry has the old-to-new table and a `grep -rnwE` Find. Names on `dev` only get no row (skill `design-proposals`, "Removing, moving and renaming"): check each with `git show origin/main:<file>`, since a type can exist there unexported.

**Render a CSS or markup example before committing it.** Inject it with `page.addStyleTag` on an example page and look at a screenshot: an example can be valid CSS and invisible (an `outline` on a track row was, in one case).

**Moving/Renaming Doc Pages:** Run `pnpm --filter website build` after moving docs — Docusaurus broken link checker will find all internal links that need updating.

**Root README.md lists every demo:** Whenever an example page or a new `examples/*` app is added, update the root README.md's examples section (run commands + per-page lists) in the same PR. The README is the front door — a demo that isn't listed there doesn't exist for most visitors.

**A new website example page touches seven places:** the component (`website/src/components/examples/`), the page (`website/src/pages/examples/`, `createLazyExample`), the card in `pages/examples/index.tsx`, the root README table, the route in `react`'s list in `e2e/areas.ts` (and in each feature area whose tests open the page; `pnpm test:areas` fails while the list and the page files differ), a spec in `e2e/` with its area tags, and the 1200x630 social image. The axe spec scans every route in `react`'s list, and every `examples/dawcore-native` page without a list: a violation is fixed, or, when an open issue describes it, listed in `e2e/axe-known.ts` against that issue. A MediaElement demo also needs peaks: `audiowaveform -i x.mp3 -o x.dat -z 256 -b 8` (the sample rate in the file is the source's, e.g. 44100 for an mp3).

**Avoid Duplicating Code in Example Pages:** Example pages (`website/src/pages/examples/`) should link to guide docs for code walkthroughs, not inline full code blocks. Duplication creates maintenance burden when APIs change.

**LLM-Readable Docs:**

- `website/static/llms.txt` — Library discovery page, served at `/llms.txt`. Update when packages, architecture, or key APIs change.
- `website/docs/llm-reference.md` — All TypeScript interfaces from source, no prose. Update when any context type, hook signature, or component prop changes.
- **Keep all doc surfaces in sync** — When adding new context fields, hook returns, or component props, update: (1) `llm-reference.md` (interfaces), (2) `llms.txt` (descriptions), (3) `docs/api/hooks.md` (context value interfaces), (4) `docs/examples.md` (code snippets), (5) example page files in `src/pages/examples/` (keyboard shortcuts sections, feature lists), (6) provider API docs (`docs/react/api/providers/*.md`) AND guide hook tables (e.g. `media-element-playout.md`), (7) the root README demo table. **Breaking changes** additionally get an entry in `website/docs/react/upgrading.md` (one section per change: what changed, a **Find** pattern, a **Replace with** before/after) — that page is linked from `llms.txt` and `llm-reference.md` so a coding agent can migrate a consumer from it alone. A change a `<daw-editor>` page can observe gets its entry in the "Upgrading" section of `packages/dawcore/README.md` (there is no web-components upgrade page on the website). For dawcore element attributes also: `packages/dawcore/COMPONENTS.md`, the element's entry in `packages/dawcore/CLAUDE.md`, and the attribute tables in `docs/specs/web-components-migration.md`.

---

## Project skills

Task-specific notes live in project skills (`.claude/skills/<name>/SKILL.md`), loaded when the task calls for them. This file keeps what applies to every session. A learning goes into the skill it belongs to, or into the package's notes when it is about one package; into this file only when it applies whatever the task.

| Skill                  | Load it when                                                                                                         |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `state-ownership`      | designing, planning or reviewing a change that adds, moves or shares state                                           |
| `shared-code`          | a rule in any package (it goes in core by default); the two editors always behave the same, which needs no question  |
| `translatable-strings` | a React component draws or announces text                                                                            |
| `accessibility`        | building, changing or reviewing anything a user operates or perceives; WCAG questions; accessibility tests or issues |
| `design-proposals`     | proposing a design, a fix or an option; removing or moving anything public                                           |
| `react-patterns`       | writing or reviewing effects, contexts, stores, provider values                                                      |
| `tempo-and-clocks`     | tempo maps, beats and seconds, time signatures, MIDI timing, sync with an outside clock                              |
| `ppqn`                 | a ppqn or a tick: read, set, made from a beat; 960 against 192; triplets and tuplets on a tick grid                  |
| `beat-detection`       | beat maps, a tempo map from a recording, hits, cutting a take at its hits                                            |
| `warp-markers`         | time stretch, warp markers, audio that follows the tempo (not built yet)                                             |
| `dnd-kit`              | any code that uses @dnd-kit; a drag that misbehaves                                                                  |
| `unit-testing`         | writing or debugging a vitest test                                                                                   |
| `mutation-testing`     | checking that new tests can fail                                                                                     |
| `e2e-playwright`       | writing, running or debugging a Playwright spec                                                                      |
| `voiceover-checks`     | finding out what VoiceOver really says on a Mac                                                                      |
| `browser-probes`       | measuring a page from a script or an MCP browser                                                                     |
| `browser-audio-policy` | a browser update, audio or a take that does not start; before changing `askToStart`, `askToPlay` or a `resume()`     |
| `web-component-design` | designing or changing a dawcore element: attributes, properties, children, lifecycle, cancellation; writing Lit code |
| `review-rounds`        | briefing a review, audit or documentation agent                                                                      |
| `dependency-updates`   | Dependabot alerts, `pnpm update`, overrides, adding or removing a peer                                               |
| `release`              | versioning, publishing, the GitHub release                                                                           |

---

## Code Conventions

### No Cross-Package Re-Exports

**Rule:** Packages must not re-export symbols from other packages. Consumers import from the canonical source directly. A re-export carries the other package's dependencies with it (through one, dawcore would pull in React). When moving functions between packages, update all import sites — don't leave re-exports for backwards compat.

### Unused Code Is Removed

**Unused code is removed, without asking (maintainer, 2026-11-28).** The one exception is a name exported on purpose for third parties. "Unused" is checked by its readers first (skill `design-proposals`).

### One Owner per Exported Name

**Rule:** a name is exported by one entry of one package. Bound controls live in the lowest entry that can reach their state (the four annotation controls are in `@dawcore/react/annotations`, which reads the main entry's hooks). The pairs that remain on purpose are the five controlled/bound controls of `@dawcore/react/ui` and the provider entries, and four names that are different things in two packages (`Track`, `ExportOptions`, `MeterEntry`, `RecordingOptions`, each listed with its reason). `packages/react/src/__tests__/oneOwnerPerExport.test.ts` scans every `exports` entry of every package (the entries are read from each `package.json`, so a new package or subpath is covered without editing the test); its header lists what it cannot see. A subpath that offers part of its own package's main entry (`@dawcore/spectrogram/orchestrator`) is listed in `PART_OF_MAIN_ENTRY`. To find overlaps yourself, compare the name sets of each built entry's `.d.ts` (`dist/index.d.ts`, and `dist/ui.d.ts`, `dist/tone.d.ts` and the other entries of a package that has several). **`export *` makes every `export` of a file public:** `packages/react/src/ui/components/index.tsx` re-exports each component file whole, so a constant exported from a component file reaches the `/ui` entry. After adding an `export` to such a file, look for the name in the built `dist/ui.d.ts`; export only what a consumer is meant to import.

**No literal element id, and nothing read from the page (maintainer, 2026-11-13).** Ids come from `useId()`; a value another component holds arrives as a prop or a context, never through `document.querySelector`. The same test scans for a literal `id=` / `htmlFor=`.

**Every string a component draws can be supplied by the app (translation frameworks).** `children` for a label, `title` for a tooltip; no English-only helper. The rest of the library is #808.

### Names Say What the Thing Means Now

**Rule (maintainer, 2026-12-31): pick names that suit the code and its context, without asking, and rename them when their meaning changes.** This holds for variables and for exported names; a new export's name is in the report, not in a question (its shape is another matter: "A change to the shape of a public value" below).

- A change that makes a name say less, more or something else than the code does renames it in the same PR, with its uses in code, comments, tests and docs (`EDGE_SCROLL_MAX_STEP` became `EDGE_SCROLL_STEP` when the step turned out to grow past the edge, so it was no maximum).
- A renamed export that a stable release has is a breaking change: a major where the package follows semver, and a row in the upgrade guide's rename table. That is not a reason to keep a name that is wrong.

### Development-Only Code Tests the Condition at the Site

**Rule:** a development warning or check is guarded by `try { if (process.env.NODE_ENV !== 'production') { … } } catch { /* no process: production */ }`, written out where it is used, never by a helper function. Bundlers replace `process.env.NODE_ENV` and drop the branch with its message; a call to a helper (`isDev()`, `warnOnce(message)`) keeps the message in the bundle. A function that only does development work returns early instead, `try { if (process.env.NODE_ENV === 'production') return x; } catch { return x; }`, with the work after it, outside the `try` (core's and engine's `devFreeze.ts`): that code can stay in a production bundle without running (esbuild and terser do not drop what follows such a `try`; swc does), which is acceptable for code without text. On a page that loads the module without a bundler (no `process`, or one with no `env`) the read throws and the `catch` makes it production. Not `typeof process !== 'undefined' && …`: rspack (the docs site) replaces `process.env.NODE_ENV` in development but defines no global `process`, so that test switches the warnings off in development. Keep the body inside the `try` to the warning: the `catch` hides anything it throws (a message that cannot be built, a throwing `console.warn`). `packages/react/src/__tests__/productionBundleDropsWarnings.test.ts` bundles the entries of `@dawcore/react` and dawcore's, and lists one piece of each warning (add the new one there; a package of its own needs its entry added); it also fails on any unguarded `warnOnce` call, and on a `typeof process` test in `@dawcore/react`, core, engine or dawcore. It proves that the text is dropped, not that the guard is there: esbuild's `define` drops an unguarded branch too, so check a new warning's guard by reading it. In a React component the guard changes nothing a page without `process` can see: styled-components reads `process.env` itself, so such a page fails before the warning.

### One Owner per Piece of State

**Rule (maintainer, 2026-11-13): every piece of state has one owner. Everything else subscribes to it and changes it by asking the owner.** No second stored copy that has to be kept in step: two owners joined by a callback give lost updates, stale values after loading and an undo that disagrees with the app.

- A controlled prop with a change callback is two owners when the library also keeps and changes the value: the app's state is one place, the library's copy the other. A callback that hands back a whole array or object is a write computed earlier than it lands, and storing it overwrites whatever was written in between.
- A guard, a merge or a flag between two owners closes one sequence of events; the next sequence needs another. Name the owner instead.
- Moving a seam is not removing it. After choosing an owner, list every other object that still stores the value and writes back.
- A value computed from the owner during render, a cached projection that is never written back and a one-way cache downstream (what an audio adapter holds) are not second owners.
- The tracks have one owner: an `Arrangement` the app makes with `useCreateArrangement` and gives to `WebAudioProvider`, which derives what it publishes and writes nothing back (`packages/react/CLAUDE.md`, "The Provider Plays an Arrangement").

The project skill `state-ownership` (`.claude/skills/state-ownership/SKILL.md`) is how to apply it: the owner table that opens a design, a plan or a review, what to send the maintainer when a row has two places, and the shapes in this codebase that hold one owner (`ValueSource`, `EffectsRack`, `annotationPreview`).

### Declarative Over Imperative

**Rule:** Consumer code should read as a declaration of what they want, not how to set it up. When multiple hooks/providers must be wired together, create a higher-level component that reads from context internally and exposes simple boolean props.

**Examples:** `ClipInteractionProvider` (replaces DragDropProvider + sensors + modifiers + handlers), `KeyboardShortcuts` (replaces usePlaybackShortcuts + useClipSplitting wiring), `ClearAllButton` (wraps stop + clear). Keep the low-level hooks exported for power users who need custom behavior.

**Which low-level parts are exported (maintainer, 2026-11-30): those a consumer can use by passing only public values.** A React hook passes: it reads the provider's wiring itself, internal contexts included (`useClipDragHandlers` reads the trim preview and drag guard and takes only `{ snapSamplePosition }`; `useClipSplitting` takes nothing). A part whose caller must supply the component's private wiring stays internal: dawcore's `splitAtPlayhead`, `ClipPointerHandler` and the editor's controllers take a host object of the editor's private fields and closures, and are not exported (`packages/dawcore/CLAUDE.md`, "What the Package Exports"). `AnnotationIntegrationContext` and `SpectrogramIntegrationContext` pass too: `AnnotationProvider` (annotations) and `SpectrogramProvider` (spectrogram) supply them, and an app may supply its own with a documented public value (`AnnotationIntegration`, `SpectrogramIntegration`; `llm-reference.md`, the React upgrade guide).

The view follows the same rule: `<Waveform />`, `<WaveformEditor />` and `<MediaElementWaveform />` are compositions of exported parts, and a part wires what it needs itself (`WaveformAnnotationBoxes` owns its drag provider and sensors).

### A Button That Is Unavailable for Now Uses `aria-disabled`

**Rule (maintainer, 2026-12-04 and 2026-12-05):** in both editors a button that cannot act in the current state carries `aria-disabled="true"`, never `disabled`, so it keeps focus. It ignores a press and stops its click from bubbling, as a disabled button's click reaches no listener: core's `stopUnavailablePresses(button)` is the one owner of that, React through the `stopUnavailableClicks` callback ref (`@dawcore/react/ui`; `stopPropagation` in `onClick` is too late, React handles clicks at its root), Lit through `ignoreUnavailablePresses(this, drawNow)` in the element's constructor, so the rule runs before a page's own listener on the element, one of the capture phase included. A press that began while the button was unavailable does nothing either, also when it is available before the release (maintainer, 2026-12-24). Space and Enter on it go to the shortcuts (core's `activates()`). A dawcore host also gets `:state(unavailable)`, the page's only selector for it (no attribute selector is valid after `::part()`). Style with `[aria-disabled='true']` beside `:disabled`, and keep hover off it. Selects and checkboxes keep native `disabled`. A label that changes with state (Play/Pause) names the action, with no `aria-pressed`.

### React/TypeScript

- **React 19 only**: `@dawcore/react` peers on `react`/`react-dom` `^19.0.0` and `styled-components` `^6.0.0`, and all workspace devDependencies pin the same React, so there is ONE React copy in the workspace. Keep it that way — a workspace member without an explicit `react` devDependency gets whatever pnpm auto-installs for the peer, and a second copy breaks any jsdom test that mounts components ("Cannot read properties of null (reading 'useContext')", or `(reading 'use')` from a library hook, which is what `use()` gives with no dispatcher (run in a test; the two-copies case itself was not run); "A React Element from an older version of React was rendered"). `packages/react/src/__tests__/helpers/arrangementProvider.tsx` (`renderWithArrangement`, `TestProvider`) is the template for mounting the full `<Waveform />` under jsdom.
- Use functional components with hooks
- **Contexts are read with `use(Context)` and provided with `<Context value>`.** In React 19 `X.Provider === X`, so the provider tag changes nothing React sees. Lint fails on a new `useContext()`, `<XContext.Provider>` or `forwardRef` (`@eslint-react/eslint-plugin`: `no-use-context`, `no-context-provider`, `no-forward-ref`, for `packages/*/src`). The two call rules match a direct call by name (an aliased import, `useContext as read`, is not reported). The plugin does not report a provider held in an alias, passed to `createElement`, an `<X.Consumer>`, or a context whose name does not end in `Context`: name every context `…Context`. `react-hooks/rules-of-hooks` does not report a conditional `use()`; the `no-restricted-syntax` rule in `eslint.config.mjs` reports the common forms (`reactContextLint.test.ts` in `packages/react` runs the real config over snippets of each) and not a `use()` inside a callback, which neither rule sees (the comment above the rule lists what it misses). Keep every read at the top level of its component or hook, before any early return.
- Props interfaces: `{ComponentName}Props`
- Use `React.FC<Props>` for component types
- Prefer `const` over `let`
- **One rule for "is this a MIDI clip": `midiNotes != null`, core's `clipKind`.** With `!== undefined` a plain-JS audio clip with `midiNotes: null` is drawn as a piano roll while the engine accepts it as audio.
- **Per-track things that are not plain data go through a lookup keyed by track id (`useToneAdapter`'s `trackEffects`), never onto the track object.** A track is plain data the arrangement holds, copies and puts in undo steps; a function on it is not. Details: `packages/react/notes/playback-and-engine.md`, "Per-Track Things That Are Not Plain Data Go Through a Lookup by Track Id".

**One source per option in the React components (maintainer's rule, 2026-11-11).** No prop beside a context for the same thing, and no option passed down through components that do not use it: a small context whose value rarely changes, read where it is used. Keeping the old prop "so nothing breaks" is the doubling that was rejected; in this major, remove it and write the upgrade entry. `packages/react/CLAUDE.md`, "Clip Interaction Options Have One Source", is the worked case.

### Boolean Props Convention

**Rule:** a boolean prop is for an independent option of ONE component, and it defaults to `false` so it can be enabled with shorthand syntax.

```typescript
// ✅ GOOD - an option of the component that takes it, off by default
<WaveformTracks gainScaled />
<ClipInteractionOptions touchOptimized>

// ❌ AVOID - a (made-up) prop that defaults to true needs an explicit false
<SomePart shown={false} />
```

**Why:** JSX shorthand `<Component prop />` is equivalent to `<Component prop={true} />`. Defaulting to `false` enables this clean opt-in pattern.

**Not for "does this part exist".** Whether something is drawn is decided by rendering its component, not by a boolean on a parent: `<WaveformClipHeaders />` inside `<WaveformTracks>`, not `<Waveform showClipHeaders />`; `<WaveformTimescale />` in the root, not `timescale` on the provider. A boolean that switches a part on puts every part's options on one root and needs a second source as soon as the part has options of its own. When a combination is common, give it a name as a ready-made composition (`<WaveformEditor />`), which takes no options for its parts.

The exceptions that stay (do not copy them as precedent): `preservesPitch` on `MediaElementProvider` defaults to `true` because it mirrors `HTMLMediaElement.preservesPitch`; the `enabled` option of the shortcut hooks defaults to `true` (a hook option, not a JSX prop); the `ui` entry's low-level `Clip` keeps `showFades` and `disableHeaderDrag` (the view parts map `<WaveformFades>` onto `showFades`).

### Styled Components

- Use transient props (prefix with `$`) for props that shouldn't pass to DOM
- Example: `$left`, `$width`, `$color`
- **Use `.attrs()` for frequently changing props** — props that change on every render (positions, sizes, colors) must use `.attrs()` with a `style` object. Putting them in the template literal generates a new CSS class per render, causing "over 200 classes generated" warnings and memory bloat.

  ```typescript
  // ✅ GOOD - inline style via .attrs(), single CSS class reused
  const Box = styled.div.attrs<{ $left: number }>((props) => ({
    style: { left: `${props.$left}px` },
  }))<{ $left: number }>`
    position: absolute;
  `;

  // ❌ BAD - new CSS class generated on every render
  const Box = styled.div<{ $left: number }>`
    position: absolute;
    left: ${(props) => props.$left}px;
  `;
  ```

### Building and Testing

#### Commands

- **Build packages**: `pnpm build` - Build all packages
- **TypeScript check**: `pnpm typecheck` (test files included; a step of `ci.yml`. Of the build scripts only those of `@dawcore/react`, dawcore, engine and transport run it)
- **Lint**: `pnpm lint` - Prettier check + ESLint across all packages. **Always run before committing.** This is a root-only script; run from repo root or use `pnpm -w lint`. Fix formatting issues with `pnpm format`.
- **Unit tests**: Run from each package directory with `npx vitest run` (every package under `packages/` has a `test` script that runs it)
- **Dev server**: `pnpm --filter website start` - Docusaurus dev server
- **Example: dawcore-native**: `pnpm example:dawcore-native` — Vite dev server at localhost:5173
- **Example: dawcore-tone**: `pnpm example:dawcore-tone` — Vite dev server at localhost:5174
- **Example: dawcore-wam**: `pnpm example:dawcore-wam` — Vite dev server at localhost:5175. WAM plugins load from webaudiomodules.com (network required)
- **New packages**: After adding a new `packages/*/package.json`, run `pnpm install` and commit `pnpm-lock.yaml`. CI uses `--frozen-lockfile` and will fail if the lockfile is stale. A new public package also needs a first version on npm and a trusted publisher entry before its PR merges, or the publish run of the merge fails its check (skill `release`, "A NEW package").

#### Typecheck and build

- **`noUnusedLocals` rejects unused private methods (`TS6133`).** When extracting a helper, wire it into all call sites in the same change; an "add helper now, use it later" commit fails typecheck.
- **`'key' in value` is true for an array whenever arrays have that member** (`every`, `includes`, `length`, `map`): to tell an array from an object in a union, give the object a key arrays lack (`{ all: … }`) and test that, since `Array.isArray` does not narrow a `readonly` array type.
- **`Uint8Array.buffer` is `ArrayBufferLike`, not `ArrayBuffer`** (it could be a `SharedArrayBuffer`), so `midi.toArray().buffer`-style expressions fail `TS2322/TS2345` where `ArrayBuffer` is required. Copy into a fresh buffer: `const buf = new ArrayBuffer(bytes.length); new Uint8Array(buf).set(bytes)`.
- **`pnpm test:unit` stops at the first package that fails too.** To see every failure in one run: `pnpm -r --no-bail --filter './packages/*' run test`.
- **`pnpm typecheck` is first-fail** (`ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL`): one failing package masks all later ones. After fixing a blocking package, re-run the FULL sweep; the same bug often exists in a sibling package.
- **Type Migration Gotcha:** When moving types between packages, `pnpm typecheck` resolves workspace packages via `dist/` (not source). Build the source package first: `pnpm --filter @waveform-playlist/PACKAGE build` before `pnpm typecheck`. Same applies to _adding_ fields to interfaces in upstream packages — downstream `pnpm typecheck` won't see new optional properties (`TS2353` / `TS2339`) until the upstream is rebuilt. Also grep the entire repo for old import paths — easy to miss straggling imports.
- **pnpm Build Ordering:** `pnpm recursive run` determines build order from `dependencies` and `devDependencies` only — **not** `peerDependencies`. If package A needs package B's types at build time (e.g., for DTS generation), B must be in A's `devDependencies` even if it's already a `peerDependency`. Without this, CI builds fail because packages build in parallel/alphabetical order.
- **After `git pull` on `dev`: `pnpm install`, then `pnpm build`, before reading a typecheck or a test.** Otherwise typecheck fails in files the branch did not touch (a field missing from an upstream `dist`, or `Cannot find module` for a newly added workspace dependency).
- **Typecheck does not find a removed field passed through a non-literal object** (a prop built in a variable or in a mount helper's options). Run the package's whole suite after removing a field, not only typecheck.
- **`packages/react/src/ui/stories` are outside every typecheck** (`tsconfig.json` excludes them). To check a changed story: a temporary `tsconfig.storycheck.json` that extends the package's and includes only that file, `npx tsc --noEmit -p` it, ignore the `TS2307` module errors (Storybook aliases), delete the config.
- **Verify bundler tree-shaking with the real binary** — `npx esbuild`/`npx rollup` can be command-not-found; with stderr suppressed, grep on empty output gives a FALSE clean pass. Use `node_modules/.pnpm/esbuild@*/node_modules/esbuild/bin/esbuild` directly, don't suppress stderr. esbuild emits `from "x"` (with a space); single-file `--outfile` inlines dynamic `import()` targets — use `--splitting --outdir` to distinguish eager (entry chunk) from lazy.
- **esbuild defines `process.env.NODE_ENV` as `"production"` by itself when it minifies with `platform: 'browser'`.** A "development" bundle to compare against needs an explicit `define: { 'process.env.NODE_ENV': '"development"' }`, or both bundles are production and a test of what production drops passes for nothing.
- **Reading pnpm's own code: the pnpm that runs here is the one `packageManager` pins (8.15.0), in `~/Library/pnpm/.tools/pnpm/8.15.0/node_modules/pnpm/dist/pnpm.cjs`.** `pnpm --version` says 8.15.0 inside the repository (10.x outside it), but `$(which pnpm)` resolves into nvm's global pnpm, which is 10.x and behaves differently. Check the version string in the file you read.

#### Prettier and lint

- **`pnpm lint` is `prettier --check && eslint` (prettier FIRST)** — a formatting issue exits 1 with NO `✖ N problems` ESLint summary (eslint never runs after prettier fails). Exit 1 + missing summary = a prettier failure, not lint errors → `pnpm format` (or `prettier --write <file>`).
- **Format the files you changed, not the package.** `npx prettier --write src` in a package rewrites files that are not prettier-clean on `dev` (`packages/dawcore/src/styles/theme.ts` is one). Pass the changed paths.
- **`prettier --check` a file at its own path before `--write`.** A copy elsewhere (an ignored folder such as `.superpowers/`) prints "All matched files use Prettier code style!" for a file that is not clean; `website/src` example components are not prettier-formatted, so a `--write` rewrites hundreds of their lines. Match their style by hand. To undo a `--write` that reflowed a not-clean file and keep your edits: `git show HEAD:<f> > head`, `prettier --stdin-filepath <f> < head > phead`, `diff -u phead <f> > p`, `patch head < p`, copy `head` back; re-do by hand any hunk that fails.
- **Every Markdown file is prettier-clean and `pnpm lint` checks it** (`"**/*.md"`), and `.github/workflows/markdown.yml` runs the same check on a pull request that changes only docs, which `ci.yml` skips. Run `npx prettier --write <file>.md` on a Markdown file you change. Read what it did to a paragraph in `*…*` that holds a code span with a `*` in it (`native-*`): prettier's markdown parser turns the delimiters into `_`, cuts the span and drops the spaces around the next ones. Write such a paragraph with `_…_` from the start. A `**…**` span that holds a code span with a glob in it (`**/*.opus`) breaks the same way: the glob's asterisks become `_` and the spaces around later code spans are dropped; a glob elsewhere in the paragraph is left alone. Write the glob in words inside the bold, or keep it outside the bold span. Fenced code blocks are formatted too (the project's `singleQuote` and trailing commas).
- **Example HTML pages are outside lint scope** — `pnpm lint` runs prettier on TS/TSX under each package's `src/` and on the Markdown files, and ESLint on `packages/*/src`, `website/src` and `e2e/`; prettier flags every HTML file in `examples/` if run on them directly. Match the existing file style by hand, don't reformat them.

#### Checks before a commit, a push or a PR

- **Every check is its own Bash call: a test run, lint, typecheck, a build.** Read its result, then commit, push or run `gh pr create`. A chain with `;` (`vitest run … ; git add -A && git commit`) commits over a failure, and a PR body written before the run states a result that did not happen. Send a suite's output to a file when a failure would need its name: a `grep` over a test run's output can hide the failing test's name.
- **A commit message that states a number (lines, tests) gets the number checked first:** `git commit --amend` is blocked in auto mode, so a wrong one stays.
- **A backgrounded `cmd > log; echo "exit $?"` always ends with code 0** (the `echo`'s). Read the printed `exit N` line or the log, never the task notification's exit code.
- **Read `git status --short` before committing, unfiltered** (a filter over it can hide an added file, such as a symlink), and check `git branch --show-current`: another session may switch this checkout under me, and uncommitted edits go with it.
- **For a PR's work, use a worktree of its own:** `git worktree add ../waveform-playlist-<topic> <branch>`, then `pnpm install` and `pnpm build` (unit tests resolve sibling packages through `dist`: without the build most engine test files fail with `Failed to resolve entry for package "@waveform-playlist/core"`).
- **Commit messages with backticks:** never inline them in a double-quoted `git commit -m "…"` — the shell command-substitutes them and the word is silently deleted. Use `git commit -F - << 'EOF'` (quoted delimiter).
- **Text with backticks in a shell-fed script:** the same trap applies to `python3 - <<EOF` and `cat <<EOF`: with an unquoted delimiter the shell runs every backticked word as a command and silently deletes it (the only sign is `command not found` lines). Always quote the delimiter (`<<'EOF'`) and pass paths in as arguments (`python3 - "$FILE" <<'EOF'` … `sys.argv[1]`).
- **A command refused by the permission check runs none of its parts.** In auto mode `gh pr merge` ("Merge Without Review") and `gh issue create` ("External System Writes") are refused until the maintainer says in the conversation to merge or to file. Do not work around a refusal: carry on with other work and tell them. A file written by an earlier `cat <<'EOF'` in the same refused command does not exist, so do not report its path.
- **`gh pr merge` cannot merge a PR that changes `.github/workflows/` while the CLI's token lacks the `workflow` scope:** GitHub answers `refusing to allow an OAuth App to create or update workflow … without workflow scope`. This is GitHub's answer to that one call, not the permission check's refusal: the other `gh pr merge` calls of the same loop still run. Tell the maintainer: they merge it in the browser (with the squash message's `Co-authored-by:` lines), or run `! gh auth refresh -s workflow` (interactive, it opens a browser) and I retry the merge.

#### zsh and macOS

- **Quote grep globs.** `grep -rn x packages --include=*.ts` stops with `no matches found: --include=*.ts` when no file in the current directory matches the glob, and in a chained command the output of the other parts still prints, so the search looks complete. Write `--include='*.ts'`, and when any part of a command prints an error, run the search again before using its result.
- **zsh does not split an unquoted variable into words.** `npx eslint $FILES` and `perl -pi … $FILES` hand the whole list over as one argument ("No such file or directory", or an empty result that looks like a pass; in a helper function, `npx vitest run $tests` runs nothing and prints no summary). Pipe the list through `xargs`, or write `${=tests}`.
- **`echo =====X` fails in zsh** (`=name` is expanded as a command path: "====X not found", and the rest of the chain does not run). Quote separators: `echo '-----'`.
- **zsh reads `$var[` as an array subscript:** `grep "id=$id[\" >]"` fails with "bad math expression". Write `${id}` before a `[`.
- **A glob that matches nothing inside `$(…)` leaves the variable empty, and a `grep pattern $F` with an empty `$F` reads stdin until the call times out** (`F=$(ls a/x.js b/*/x.js)` in a loop). Use `find … -name` for a file that may be in one of several folders.
- **NUL-separated file names come from `grep -l --null`, never `-Z`.** In BSD grep (`/usr/bin/grep`, which the shell's `grep` wrapper here runs for any call with `-Z`, `-z` or `--null`) `-Z` means decompress, and in ugrep fuzzy matching: `grep -rlZ … | xargs -0 grep …` then hands `xargs` one joined string ("No such file or directory", exit 1). `--null` works in BSD, GNU and ugrep. Run a Find command written for consumers with `/usr/bin/grep` too.
- **macOS has no `timeout`:** a `timeout N cmd` in a chain fails with "command not found" and leaves an empty log. Use the Bash tool's own timeout, or `run_in_background`.
- **A `cd` in one Bash call stays for the next ones.** After `cd packages/react && npx vitest …` a later `packages/…` path or `git` command resolves from there. Run a package command in a subshell, `(cd packages/react && npx vitest run …)`, or start each call with `cd` to the repo root.
- **A background Bash command is cut off at 10 minutes, but its children keep running.** Wait with `until ! pgrep -f <name> > /dev/null; do sleep 3; done`; `sleep N; cmd` in the foreground is blocked.
- **Scratch files go in the session scratchpad, never `/tmp`** (`cp file /tmp/x` writes into a directory `/tmp/x/` when one exists).

#### Searching

- **An empty result from a search that should have hits means the search is wrong.** A "nothing reads X" claim to the maintainer is searched with `-w` (or XERJ) and with a field the search must find as a control.
- **`git grep -E` here has no `\b`:** a pattern with it matches nothing and prints nothing, which reads as "none found". Use `-w`, or a character class before the word.
- **`-- 'packages/*/src'` matches no file in `git diff` or `git grep`** (the pathspec is not a shell glob). Use `-- packages` and filter with grep.
- **A search piped through `head` hides its tail, and `git grep` prints in path order.** Count first (`| wc -l`), or search each directory on its own.
- **Keep `examples/*.html` and `debug/` out of a repo-wide attribute grep** (hundreds of page-level ids); scan `packages` and `website/src`.
- **Removing a field of a hook's value: search the destructurings, and search `website/src`, `examples/` and `debug/` as well as the packages.** A grep for `\.field` misses `const { field } = useHook()`, and nothing typechecks `website/src`: only an e2e run finds a reader there. Grep the field name next to the hook's name in every directory that imports the package, and ask what each reader used the value FOR before writing "no replacement" in the upgrade guide.
- **After removing an event or method, grep the tests for it.** A test that still dispatches a removed event passes for nothing.
- **After a change of unit, grep the calls that pass a literal number,** in the READMEs, the guides and the examples as well as the tests: `grep -rnE '(moveClip|trimClip|splitClip)\([^)]*[0-9]{3,}'`. A renamed parameter is found by its name; `moveClip(clipId, 48000)` in a quick-start has no name to find.
- **After a rename codemod, sweep every tracked text file, `.json` included, for the old names,** and exclude only history (`TODO.md`, the blog).
- **A codemod over package names also rewrites the names inside runtime messages, in every package** (core's annotation store hint names `@dawcore/react/annotations`). List the changed string literals of non-test source (the removed and added lines of `git diff -U0 <base> -- packages` that hold a quote and are not imports): each is a message change for the changeset of the package that prints it and for the upgrade entry.

#### Scripted edits

- **A codemod over object-literal fields also matches type annotations and view types.** A rule that turns `startSample: 48000` into seconds rewrites `startSample: number` in an interface and the literals of a type that keeps the old name (`ClipPeaks`, `WaveformRecordingState`). Run `tsc` on each file set straight after the codemod and read every error before the next step.
- **A script that edits several files stops at the first failed assertion, and the files after it are not edited:** read which file failed and run the rest again. An anchor written before a prettier run can fail after it (an import list reflowed onto several lines): read the formatted file before scripting the next edit.
- **A script that adds a prop to a JSX tag in Markdown also hits the tag in prose** (`` `<WebAudioProvider arrangement>` `` in a sentence, a code comment): limit it to fenced code blocks, or diff for changed prose lines afterwards. In a tag written over several lines, put the new prop on its own line.
- **Scripted edits assert their match count.** `perl -0pi` or python with the number of replacements checked, and the replaced text printed when the anchor is a guess: a cut that ends at the wrong marker duplicates or removes code.
- **An `import` line can also be text.** Storybook descriptions hold code blocks in template strings (`Waveform.stories.tsx`), and a replace with count 1 can hit that copy and leave the real imports alone. Print the matched line number and check it is code.
- **A script that rewrites an import list drops a comment inside it** (`// PlayButton, PauseButton, StopButton omitted …` becomes three names). After a codemod over imports, diff for removed `//` lines.
- **Stray NUL byte in a source file = silent `Bin` diff** — a 0x00 that sneaks into a `.ts` file (e.g. from a tool edit) makes `git diff --stat` report the file as binary while tsc, prettier, AND vitest all pass silently. Detect with `perl -ne 'print "line $.\n" if /\x00/' <file>` — bash `$'\x00'` CANNOT pass a NUL to grep (it degrades to `grep ""`, matching every line). Fix with `perl -i -pe 's/\x00/ /'`.

#### Dev servers

- **Never run `docusaurus clear` while another docusaurus dev server for the same repo is running** — they share the persistent rspack cache (`node_modules/.cache`/`.docusaurus`), and clearing it out from under a live server corrupts that cache: symptoms include stale DOM state persisting across reloads and rspack panics in the running server's terminal. Stop the running server first, or clear from a checkout that has no server attached.
- **My own `pnpm build` breaks my own dev server too** (a "Can't resolve '@dawcore/components'" overlay): restart the 3077 server after any build, before a probe or an e2e run.
- **`website` aliases `@dawcore/react` (the folder `packages/react/src`, so every entry), `core`, `playout` and `engine` to source** (`website/docusaurus.config.ts`; `worklets`, `webaudio-peaks` and the other `@dawcore/*` packages come from `dist`), so a prototype may edit them with only the dev server running. Bulk file changes under a running Docusaurus dev server can abort it (rspack panic, SIGABRT): check the server's log before trusting a probe after a large patch.
- **Docusaurus dev pages live under the site baseUrl `/waveform-playlist/`** — ad-hoc browser scripts must use `http://localhost:<port>/waveform-playlist/examples/...`; the bare path returns SPA-fallback 200 with no page (the e2e config's BASE_PATH already handles this).
- **Wait for a dev server by polling its URL with a limit, in the foreground** (skill `e2e-playwright`, "Wait for a dev server"), never with a background loop over its log: such a loop has no limit and can wait for ever on a wrong path.
- **Vite falls back to the next free port when its own is taken;** read the server's startup log for the actual URL.
- **`pnpm <script> -- --flag` passes a LITERAL `"--"`** — `pnpm example:dawcore-native -- --port 5199` and `pnpm --filter website start -- --port N` hand vite/docusaurus the strings `"--" "--port" …`, which they ignore (server starts on its default port; docusaurus exits 1). Use `pnpm exec vite --port N` / `cd website && pnpm exec docusaurus start --port N`.
- **`pnpm exec vite` from an `examples/<x>/` dir with no package.json serves the REPO ROOT** — run `pnpm exec vite --config examples/<x>/vite.config.ts --port N --strictPort` from the root (`--strictPort` fails fast instead of silently falling back).
- **Vite dev servers SPA-fallback unknown paths to index.html with HTTP 200** — `fetch(url).ok` is not proof an asset exists; a ~3KB "audio file" that fails `decodeAudioData` is usually the HTML fallback. Verify content-type or byte size when fetching fixtures in browser-driven tests.
- **Hard refresh**: Always use Cmd+Shift+R (Mac) or Ctrl+Shift+R (Windows/Linux) after builds — and after ANY dev-server restart: a tab left open across a restart keeps running the old bundle and reports plausible-looking "engine" bugs (e.g. a trim that plays the untrimmed clip) that no fresh headless repro can reproduce. Before debugging a user-reported regression in a dev-server tab, confirm the tab was hard-refreshed after the last restart.
- **Agent worktrees & dev servers:** Background agents run in `.claude/worktrees/agent-*`. When an agent finishes: its dev server dies (browser tabs still open against it fail dynamic imports with misleading "package not installed" hints — reload against a real server), and stale worktrees linger holding their branch names (`git worktree remove --force .claude/worktrees/agent-* && git worktree prune`). Never trust which checkout `pnpm example:*` serves — the startup log prints the cwd.

#### Claims, numbers and data rules

- **"Behavior unchanged for X" claims in changesets: diff old vs new numerically** — `git show dev:<file> > <scratch>/old.ts`, run both versions over the common inputs with node, and compare; reasoning alone misses cases. Say the tolerance with the result: two formulas for one value computed in a different order agree at 1e-9 and differ, below 1e-12, when compared exactly. `x.toFixed(3)` and `Math.round((x - Math.floor(x)) * 1000)` disagree on some decimal half-thousandths, where the double lies just below the half (1.5565: `.556` against `.557`), so a formatter rewrite keeps its own rounding and adds only the fix.
- **Never read a number from a cut line.** `cut -c1-N` or a truncated tool event can end mid-number (1388 reads as 138). Print the fields being reported (`jq -c '{peak, after}'`, or a python summary of the results file) and quote from that.
- **A count per package is read with its file name.** `grep -h 'Tests ' logs/*.log` prints the totals in glob order with no names, and matching them to packages by memory puts them under the wrong ones. Use `grep -H`, or print each log's name with its line.
- **A fact quoted from an issue is checked against the source before it goes into a changeset, comment or PR text.** An issue filed from a review carries the reviewer's premises, "this part works" included: grep the default it names, then re-run its numbers at it (core's `DEFAULT_SAMPLES_PER_PIXEL`, 1024, is the default zoom everywhere, `WaveformViewInfoContext`'s no-provider fallback included). A browser behaviour an issue supposes is checked by a run before a changeset gives it as a reason. Write what ran as what ran: "WebKit, in our runs (headless, fake devices)", not "Safari".
- **"Measured" in a doc means a test in the repository.** A number from a throwaway test is written as that, and a number "by arithmetic" is run too.
- **"Read, not run" plus the word "now" needs the same run on `dev`:** the behaviour may be on `dev` too. To compare a browser behaviour across branches without a build: the dawcore Vite examples alias engine, core, transport and dawcore to source, so `git checkout dev -- packages/<pkg>/src` under the running example server, for every package that imports a name the branch adds, moves or removes (swapping in only some leaves another importing a name its neighbour no longer has, and the page fails to load), measure, `git restore --source=HEAD --staged --worktree -- packages`. For the Docusaurus site stop the server first.

#### CI

**CI Validation:** `.github/workflows/ci.yml` runs on PRs to `dev` (and to `main`, for a fix to the stable line): build, typecheck (most packages' build and vitest do not check the types of test files), lint (includes prettier check) and the e2e tag check (`pnpm test:areas`, which runs the unit tests of `scripts/e2e` and lists the suite; no Playwright test runs). A PR that changes only Markdown, `docs/`, `plans/`, `website/docs/` or `llms.txt` starts no `ci.yml` run (`paths-ignore`). One with a `.md` file gets only `markdown.yml`'s prettier check; one without (`llms.txt` alone, say) gets no check, and `gh pr checks` then says "no checks reported" and stays that way, which for such a PR is the expected final state and not a queued run (confirm with `gh pr view <n> --json files`). CI does not build the website, so for docs changes `pnpm --filter website build` locally is the check. CI runs only on PRs whose base is `dev` or `main` — stacked child PRs show no checks until retargeted after their parent merges. Fix formatting with `pnpm format` before pushing. `gh pr checks --watch` can exit 0 while checks are still pending/queued — always re-run `gh pr checks` and read the actual states before merging or diagnosing.

#### Reviews and lows

**The independent review covers the FINAL diff.** Any commit added after a review (including changes the maintainer asks for mid-PR) means a new review before merging; a go-ahead on behaviour is not a waiver, and "not reviewed" in the PR text does not close the gap: unreviewed commits are where regressions get merged. The maintainer may waive the review for named small fixes; then the PR text says which commit was not reviewed.

**Lows are fixed, not left (maintainer, 2026-11-27).** Every low a round finds is fixed in the PR when it can be, and the fix gets a delta review from the same reviewer; the loop ends with a round that finds nothing to fix. A low that cannot be fixed in the PR (it needs a behaviour decision, belongs to another open issue, or is a change outside the PR's subject too large for it) goes to the maintainer with the reason and into an issue of its own (the next paragraph), never into the PR text.

**A PR fixes all its lows; one that cannot be fixed there gets a separate issue (maintainer, 2026-12-02).** In the maintainer's words: "most PRs should now fix all lows, if that's not possible file a separate issue for it". The issue is about one subject, says what was run and what was only read, and says so when it needs a decision before a fix; a low on a subject that already has an open issue is added to that issue's body. There is no tracker issue.

**Nothing edits source while an e2e run or a review round is in flight.** The Docusaurus dev server hot-reloads on every source change, so an edit by the author, or a review agent's mutation check, can empty the page under a running test. Run the final e2e after the reviewers have finished, with a clean tree. Hold your own edits until a review round returns: a commit that lands while a reviewer is reading may not be covered. Before merging, check that the review, the e2e run and CI all name the PR's head commit (`gh pr view <n> --json headRefOid`).

**Before the merge is asked for, the session's learnings go where they belong, in the PR that produced them (maintainer, 2026-12-01):** `revise-claude-md` for the CLAUDE.md files, and the project skills (`.claude/skills/<name>/SKILL.md`) and the package notes for the rest; the PR text lists which file took which learning.

#### What goes to the maintainer, and how

**A difference between React and dawcore is not a question under any rule of this file (maintainer, 2026-12-07: "React and daw-core should always match behaviour").** The skill `shared-code`, "The two editors always match", says which behaviour both get; the result is reported. A new shape of a public value that the alignment needs still goes to the maintainer before it is built.

**Before fixing an interaction bug, state the behaviour choice and ask;** do not build the narrow fix first. For UI behaviour the maintainer is trying by hand (keys, focus, playback), open the PR and leave it for them; describe behaviour by stating where focus is and what the native control would do with the key.

**A ruling a consumer can observe goes to the maintainer in the report that follows, as a question, not only into the ledger.** Also when it is written down as "documented" or "minor".

**A bug found on the way goes to the maintainer in the same message, before the fix it was found under is finished.** Say what was run, what was only read and what is unverified, then file it. A comment in a test is not a report.

**A change to the shape of a public value goes to the maintainer before it is built, also when it follows from an approved fix.** The same for an oddity seen in a test. Check the package entry (`src/index.ts`, `export *` files) for every type a fix touches before designing it: an internal-looking folder can hold exported types.

**A question to the maintainer states only checked facts, and asks every choice it announced.** Read the source line behind each premise before asking, the siblings an option names included (what the other provider or the other editor does). A claim about why something is public, or that no consumer uses it, has a source too: the PR body that added it (`git log -S`, `gh pr view`), and a search of the docs (`llm-reference.md`, the upgrade guides) as well as the code.

**What a prop "is documented as" is read from the public prop, not from a comment of mine** on an internal hook.

**A rule is cited as the maintainer's only when its text says so.** Their rules say "maintainer", usually with a date ("(maintainer, 2026-11-13)", "(maintainer's rule, …)", "(maintainer)"), or quote them; for any other, `git log -S "<sentence>"` (over the whole repository: rules are also in the skills, the package notes and `website/CLAUDE.md`) before saying it is theirs.

**When an edge case keeps producing choices, ask whether the state should exist at all.** Before offering a/b/c for an edge, say whether refusing the input is an option, in the first question: refusing it at the door removes the code, the rule and the question. When a fix's state needs a new exception in every review round, offer dropping it.

**A question goes in its own message, in plain words first.** Say what was found, what the two outcomes are, then name the options; a question in the middle of a status update is not seen.

**Label the choices the way they will be answered, and keep what I plan to run out of the list.** Letter the choices (a, b, c), one line each, and put "next I will run…" in a separate paragraph that says it needs no answer.

**Two A/B questions open at once get one "B".** Ask one lettered question at a time, give the options distinct names ("border: orange / amber"), or put them as separate questions of one `AskUserQuestion` call, which returns an answer per question.

#### Issues and PR text

**GitHub closing keywords don't distribute over comma lists** — `fixes #589, #590, #593` in a squash-merge commit closes ONLY #589; each reference needs its own keyword (`fixes #589, fixes #590, fixes #593`). A `closes #N` in the PR body works independently. After merging a multi-issue PR, verify each issue actually closed (`gh issue view N --json state`).

**A closing keyword works inside a negation, and before a colon.** "It does not close #N" closes #N on merge, and "…until the upstream bug is fixed: #N" puts #N in the closing list. For a PR that is one part of an issue write "Part 1 of 3 for #N" and no keyword next to the number. After writing or editing a PR body, read `gh pr view <n> --json closingIssuesReferences` and check it lists only the issues meant; after the merge check `gh issue view <n> --json state`.

**Fetch an issue's body and write it back in separate commands, and check the file before `gh issue edit --body-file`.** A `gh issue view` that fails (run outside the repository, where `gh` finds no repository) leaves an empty file, and a chained edit writes the empty body. A lost body comes back from the issue's `userContentEdits` (GraphQL).

**A body that keeps its old version in `<details>` repeats lines:** split a scripted edit at `<details>` and assert counts on the part before it.

**Sub-issues don't close with their parent epic** — `closes #<epic>` closes only the epic; its sub-issues stay open. Enumerate them via GraphQL (no `gh` subcommand): `gh api graphql -f query='{ repository(owner:"naomiaro", name:"waveform-playlist") { issue(number:N) { subIssues(first:50) { nodes { number title state } } } } }'`, then close each with a comment pointing at the implementing PR. To attach a new issue to an epic: `gh api graphql -f query='mutation($p:ID!,$c:ID!){ addSubIssue(input:{issueId:$p, subIssueId:$c}) { subIssue { number } } }' -f p="$(gh issue view <epic> --json id -q .id)" -f c="$(gh issue view <new> --json id -q .id)"`. An epic with an open sub-issue stays open when the PR that closes the last original one merges.

**When an open issue's facts change, rewrite its description; do not comment (maintainer, 2026-11-24).** An item fixed by a merged PR, code moved to another file, an item moved to or from another issue: edit the body (`gh issue edit <n> --body-file <file>`) so it reads correctly on its own. Say what changed and in which PR, keep the original findings and their run/read status, mark old line numbers "from before the move", and replace a moved item with one line naming the issue that tracks it. A comment is for closing an issue (why, and what was run). Comments of mine that the body now holds are deleted (`gh api -X DELETE repos/naomiaro/waveform-playlist/issues/comments/<id>`); never someone else's.

**When the design we choose differs from a contributor's PR, the work is a PR of ours, and theirs is closed with a note (maintainer, 2026-12-05).** Port their test cases into ours, credit them with a `Co-authored-by:` line in the squash message, and close their PR after ours merges, with a note that names ours, says what of theirs it carries, and has no closing keyword. This holds also when their PR allows maintainer pushes: the two rules below are for a contributor's PR whose design we keep.

**An outside contributor's PR is changed on the contributor's branch** when the PR allows it (`gh pr view <n> --json maintainerCanModify`): a worktree on a local branch of the PR's head, `git merge origin/dev` for a newer `dev` (never a rebase or a force-push), and `git push https://github.com/<owner>/<fork>.git <local>:<head-branch>`.

**The squash of an outside contributor's PR credits us, not them.** GitHub has made the PR's opener, the contributor, the author of every contributor squash so far, so the contributor is credited already; the commits we pushed to their branch need one `Co-authored-by:` line for the maintainer and one for Claude, each copied from those commits (the maintainer's name and email as the commits' author, Claude's line as their trailers write it). GitHub's default squash message lists every other commit author that way: a `--body` passed to `gh pr merge` replaces it, so write those lines into the body. The `Co-authored-by:` line for the contributor is for the other case, a PR of ours that carries their work. A squash commit's trailers cannot be corrected after the merge (that rewrites `dev`).

**What an outside contributor's PR still needs, we add ourselves, and it merges as one PR (maintainer, 2026-12-03).** Report the review's findings to the maintainer; do not post a review that asks the contributor for the changes (a submitted review cannot be deleted: its text can be replaced, and one that approves or requests changes can be dismissed). When the PR does not allow maintainer pushes (`maintainerCanModify` is `false`), do not wait for the contributor: a branch of ours from the PR's head (`git fetch origin pull/<n>/head:pr-<n>`), `git merge origin/dev`, our commits on top, our own PR (its body carries the closing keyword for the issue), a squash whose message has a `Co-authored-by:` line for the contributor, and then their PR closed with a note that names ours and has no closing keyword in it.

**A comment posted on a pull request from the maintainer's account ends with the line `— Naomi's Claude` (maintainer, 2026-12-05):** PR comments, review text and closing notes. Issue comments go out from the same account and are signed the same way; a PR or issue body ends with the Claude Code attribution line instead.

### E2E Testing with Playwright

`pnpm test` runs the whole Playwright suite (Chromium only, `e2e/`, not part of CI) and should be all green: a red run is a signal, not a flake, until failure rates on the branch and on `dev` say otherwise. `E2E_AREA=<area> pnpm test` runs one area (the names are the GitHub area labels: `webcomponents`, `media-element`, `annotations`, …) with only the servers it needs; the skill has the table of paths to areas and says which commits may use a partial run. The last run before a merge is the full suite. Load the project skill `e2e-playwright` before writing, running or debugging a spec, and `browser-probes` before measuring a page from a script or an MCP browser. Three rules apply before either is loaded:

- **Check port 3000 before `pnpm build`, `pnpm test` and `git checkout`,** as a command of its own: `lsof -nP -iTCP:3000 -sTCP:LISTEN`. The maintainer often has a Docusaurus server running in this checkout; a build or a branch switch breaks it, and the Playwright config reuses whatever listens there. If something is there and you did not start it, do not kill it and do not build: `cd website && pnpm exec docusaurus start --port 3077 --no-open`, then `PORT=3077 pnpm test`.
- **With a server of my own running, every Playwright command gets `PORT=3077`.** Without it the config starts a second server on 3000 and crashes the first (shared rspack cache).
- **Nothing edits source while an e2e run is in flight** (the paragraph of that name above).

**Git Safety:** Always make intermediate commits before running `git stash` or switching branches. A failed `git stash pop` + `git checkout -- .` can destroy all uncommitted work permanently.

**Stacked branches:** after rewriting a parent, re-stack each child with `git rebase --onto <new-parent> <old-parent-tip> <child>` (a plain rebase replays stale copies of the parent's commits); `git commit --amend` is blocked in auto mode — use follow-up commits; verify the stack TOP (tests + typecheck + prettier) before any force-push.

**After the parent of a stacked PR is squash-merged:** `gh pr edit <child> --base dev`, then `git merge origin/dev` into the child (no rebase, no force-push). Files the parent ADDED and the child changed conflict as add/add; take the child's side (`git checkout --ours <file>`), then check that `git diff origin/dev --stat` lists only the child's own files. A file the parent changed after the child was cut has changes on both sides, and either side alone drops some: merge it with the parent's tip the child was cut from as the base, `git merge-file <ours> <base> <theirs>`. `gh pr checks <n> --watch` returns at once with "no checks reported" while the run is still queued; look at `gh run list --branch <branch>` before concluding CI did not start.

---

## Architectural Decisions

### Clip Times Are Seconds, Compared on One Grid

**Decision:** A clip holds seconds and no sample rate: `start`, `duration`, `offset`, `sourceDuration`. `startBeat` holds the position in beats beside `start`: quarter notes from 0, in every time signature. The track's `timebase` says which of the two places the clip: in seconds `start` does and `startBeat` is worked out from it, in beats the reverse (skill `tempo-and-clocks`).

**Why:** Seconds mean the same on every machine; a sample count means something only next to the rate it was counted at. A beat is a place in the song that no tempo changes, and it means the same with every audio engine and without one: the song, the engine and the editors have no ppqn (maintainer, 2026-12-28), and an adapter that counts ticks makes its own.

**Types:**

```typescript
interface AudioClip {
  readonly startBeat?: number; // Position on timeline (quarter notes); places the clip on a track in beats
  readonly start: number; // Position on timeline (seconds); places the clip on a track in seconds
  readonly duration: number; // How much of the audio plays (seconds)
  readonly offset: number; // Where in the audio playing starts (seconds)
  readonly sourceDuration: number; // Length of the whole source (seconds)
  // ... other properties, all readonly: an edit makes a new clip
}
```

**Helpers:** `createClipFromSeconds()`, and `createClipFromBeats()` for a clip at a beat of a song; `createMidiClip()` for a MIDI clip. `AudioClip` and `MidiClip` are two types with the same time fields in seconds, `TrackClip` is either (`isMidiClip` narrows): only an audio clip has a gain, fades and a `src`. The grid and the sample derivations are in `packages/core/src/clipTime.ts`.

**A MIDI clip follows the tempo in all its times.** Its notes are in quarter notes from where they begin (`startBeat`, `durationBeats`), its start, length and offset in beats (`startBeat`, `durationBeats`, `offsetBeats`), and the arrangement works the seconds out from them (`packages/engine/CLAUDE.md`, "A MIDI clip follows the tempo in all its times"). An audio clip keeps `duration` and `offset` in seconds, also on a track in beats (maintainer, 2026-12-28).

### Hybrid Canvas + DOM

**Decision:** Canvas for waveform rendering, DOM/React for interactions.

**Why NOT canvas libraries (Konva, Fabric, PixiJS):**

- Bundle size: 200-500KB vs our 13KB @dnd-kit
- Unnecessary for waveform-specific rendering
- Performance overhead for scene graph

**Technology Stack:**

- Rendering: Canvas API (optimized waveform code)
- Interactions: @dnd-kit (13KB) for drag-and-drop
- State: React Context; the `Arrangement` holds the undo history

### UI Library Strategy

**Decision:** Do NOT add a full UI library (Material-UI, Chakra, etc.) as peer dependency.

**Reasoning:** Keep bundle small (~132KB gzipped), maximize user flexibility.

**Approved Approach:**

1. Continue using **styled-components**
2. Use **Radix UI** or **React Aria** selectively for complex components (headless only)
3. Build simple components ourselves
4. Create internal design system with shared theme tokens

### Adapter-Pluggable `<daw-editor>`

**Decision:** `<daw-editor>` requires an externally-provided `PlayoutAdapter` (its `adapter` property). No default adapter or AudioContext is created.

**Why:** Consumers choose their audio backend — `NativePlayoutAdapter` (native Web Audio, multi-tempo) or `TonePlayoutAdapter` (Tone.js, effects/MIDI). AudioContext owned by the adapter, not the editor.

**Interface:** `PlayoutAdapter` has required `readonly audioContext: AudioContext`. `setMusicalTime()` hands it the tempos and time signatures in beats; it has no `ppqn`, and one that counts ticks works them out itself (`ppqn` is an option of both adapters' constructors).

**What the editor does not have:** a `transport` getter, an `audioContext` setter, a `sample-rate` attribute. `@dawcore/transport` is an optional peer dep.

### One React Package with Entries

**Decision (maintainer, 2026-12-30):** everything React is one package, `@dawcore/react` (`packages/react`), with an entry for each thing an app may leave out: `.`, `/web-audio`, `/media-element`, `/tone-adapter`, `/tone`, and the folders `src/ui`, `src/annotations`, `src/recording` and `src/spectrogram` as `/ui`, `/annotations`, `/recording` and `/spectrogram`. It follows semver, where the other `@dawcore/*` packages are zerover.

**Why:** one install, one version and one copy of each context object; an app still loads only the entries it imports.

- **An entry is imported, never installed.** An install line, a `pnpm --filter` and an `installCommand()` name `@dawcore/react`.
- **Which folders an entry may reach is a test,** `packages/react/src/__tests__/entryLayers.test.ts`: `ui` reaches only itself; `recording` reaches `ui` and no provider; `annotations` and `spectrogram` reach `ui` and the provider entries; the provider entries reach `ui` and none of the other three. A bundler follows every import an entry reaches, so one import in the wrong direction puts a folder in every app's bundle.
- **Source files import each other by relative path,** never by the package's name: `@dawcore/react/...` in `packages/react/src` appears only in messages, comments and the code samples of stories.
- **A new entry** is a line in `exports` of `package.json` and in `tsup.config.ts`, a rule in `scripts/build/entry-engines-check.mjs` (an entry with no rule there is not checked: `/tone` and `/recording` import an engine statically), a row in `entryLayers.test.ts` (and, for a folder of its own, in its `FOLDERS` and `MAY_NAME`), an entry list in `productionBundleDropsWarnings.test.ts`, the list of `coreBarrelEngineFree.test.ts` when it uses no engine, `JSDOM_TESTS` in `vitest.config.ts` when its tests need a DOM, and `helpers/publicApi.ts` when it exports provider code. In the docs: a row in the Entries table of `website/docs/llm-reference.md`, of the root README and of `packages/react/README.md`, the entries line of `website/static/llms.txt`, the two entry tables of `packages/react/CLAUDE.md`, and `PROJECT_STRUCTURE.md`. The website and the React examples alias the folder `packages/react/src`, so they need nothing.

### `@dawcore/*` Framework Split (Two Flavors)

When a feature has framework-agnostic logic (parsing, computation) plus a React layer, split into `@dawcore/X` (framework-agnostic core) + an entry of `@dawcore/react` that depends on `@dawcore/X`. Precedent: `@dawcore/spectrogram` and `@dawcore/react/spectrogram`. **A wrapper with no React code left is removed, not kept as a re-export:** there is no `@waveform-playlist/midi` in the workspace; `loadMidiTracks` and the parser are in `@dawcore/midi` (the wrapper's published versions stay on npm, deprecated with a pointer to `@dawcore/midi`). `changeset version` in pre mode still runs with a removed package listed in `pre.json`'s `initialVersions`; pending changesets that name it are edited.

**Two bundling choices on `@dawcore/components`:**

- **Regular dependency** (`@dawcore/spectrogram` pattern) — always loaded; appropriate when most consumers use the feature.
- **Optional peer dep + dynamic import** (`@dawcore/midi` pattern) — opt-in; appropriate when bundle cost matters and most consumers don't use the feature. `loadMidi`, `<daw-midi-file>` and `<daw-midi-clip src>` do `await import('@dawcore/midi')` with an install-hint rethrow on failure.

**Install Hints Name a Range Inside the Peer Range, or a Caret for a Name That Is Not a Peer.** A runtime message that tells the reader to install one of our packages, as a command or in prose, gets the command from `installCommand()` (`packages/react/src/utils/installCommand.ts`, dawcore `src/utils/install-command.ts`), never a literal `npm install <name>`: that installs `latest`, which can fail the peer range of a `next` build (`@dawcore/transport >=0.0.16-next.19` against 0.0.15) and can send a stable user on an older major to the newer one. The ranges are written in at build time by `scripts/build/install-specs.mjs`: a `workspace:` peer as pnpm 8.15 publishes it; on a peer under `packages/`, a hand-written range (dawcore's: sets `>=floor <ceiling-0`, read by `scripts/release/ranges.mjs`) as a caret on the peer's version in the same manifests (maintainer), when the caret lies inside the set that version is in: the caret names the version the package was built against, while the floors stay on stable versions during a prerelease cycle; and the range as written, with a warning in the build log, when the version is outside the range, the caret would pass the set's upper end, or the range has another shape; a peer outside `packages/` (`tone`, `react`) as written, with no warning. They are passed as `define` by the package's `tsup.config.ts` AND `vitest.config.ts`. A name that is not a peer goes in both configs' extra list (dawcore names playout's adapter), and a test in each package checks both configs and that every `installCommand('…')` in its source has a range. Source compiled without the define prints the bare name: `@dawcore/react` on the website and in the React examples, dawcore in its Vite examples (the website uses dawcore's `dist`).

**A Runtime Message Links the Docs of Its Own Channel.** A docs link in a message comes from the package's `docsUrl('react/…')` (`packages/react/src/utils/docsUrl.ts`), never a written-out URL: a `next` build links `/waveform-playlist/next/docs/`, whose API is the one it ships. The site is written in at build time by `scripts/build/docs-base.mjs` from the package's own version (`-next.N` is next, `x.y.z` stable, any other shape fails the build), passed as `__DOCS_BASE__` by the package's `tsup.config.ts` AND `vitest.config.ts`; the website defines it from its `DOCS_CHANNEL`, and the React examples and `debug/standalone-midi` with `docsBaseDefine('react')`, for the source they alias. Source compiled without the define links the stable docs. A package keeps its own `docsUrl.ts`: it must read the define of the package that prints the message, and a copy in core would link core's channel. A package that starts linking the docs gets the define, a `docsUrl.ts` and a `docsUrl.test.ts` like `@dawcore/react`'s (its checks are in `scripts/build/docs-links-check.mjs`), which fails on a written-out URL, a call whose path is not one quoted literal, and a path or `#anchor` with no page or heading under `website/docs`. Vitest also sets a define as a global, so a test that runs source "without the define" has to hide that global too.

### Examples Directory Structure

**Decision:** Standalone Vite examples live in `examples/` at repo root, not inside packages.

**Why:** Decouples examples from package builds. Each example has its own `vite.config.ts` with source aliases. Shares `website/static/` as publicDir for audio assets.

**Structure:**

- `examples/dawcore-native/` — Web components + NativePlayoutAdapter
- `examples/dawcore-tone/` — Web components + TonePlayoutAdapter (Tone.js backend)
- `examples/dawcore-wam/` — WAM 2.0 plugins end-to-end: community-library picker, GUIs, localStorage persistence, WAV export, plus in-browser Faust compilation (textarea → `addFaustEffect`). `@dawcore/wam` and `@dawcore/faust` are source-aliased (pure TS, no Lit decorators), which also resolves dawcore's dynamic imports of both
- `examples/faust-precompiled/` — not a server of its own: the shared sources for the precompiled-Faust demo PAGES (`examples/dawcore-wam/faust-precompiled.html` on the native transport, `examples/dawcore-tone/faust-precompiled.html` on the Tone adapter). `tremolo.dsp`, `compile.mjs` (`pnpm example:faust:compile`; `--fixtures` regenerates `website/static/faust-wams/`), the route-A effect registration, the shared page script, and `vite-plugin.mjs`, which both example configs load to serve the git-ignored `compiled/` folder at `/faust-compiled/` as static files (compiling on first start). Licensing rules for anything Faust-generated: `packages/dawcore-faust/CLAUDE.md`.
- `examples/tone-transport/` — not a server of its own: the shared sources of the demo with an app's own Tone.js parts beside the clips (`examples/dawcore-tone/tone-transport.html` and the website's `/examples/tone-transport`)
- `examples/media-element-player/` — React `MediaElementProvider` starter; depends on only `@dawcore/react` + `@waveform-playlist/media-element-playout` (no `playout`/`tone`). See the React-example note below.
- `examples/react-starter/` — React `WebAudioProvider` starter on the Tone.js engine (`useToneAdapter`), with mixer controls (`pnpm example:react-starter`, port 5177); its Vite config resolves `@waveform-playlist/playout` and `tone`.

**Do NOT exclude `tone` from `optimizeDeps` in examples that import it** (dawcore-tone) — excluding it serves its CJS dep `automation-events` raw and imports fail with "does not provide an export named". dawcore-wam's `exclude: ['tone', ...]` is inert there (native adapter, no tone import). One-time dep-optimization page reloads on first load after a config change are normal.

**Console access to workspace modules in Vite examples:** `await import('/@fs/<abs-repo-path>/packages/<pkg>/src/index.ts')` — Vite transforms TS on the fly, so devtools/evaluate can reach package APIs (e.g. `createWamInstance` for a param-range probe) without any page changes.

**Console access to node_modules deps in Vite examples:** `await import('/@id/tone')` — resolves through Vite's dep optimizer so pre-bundled CJS deps stay intact. **But it is a DIFFERENT module instance from the one the page's workspace source imports** — nodes built from it fail to connect to the app's graph ("A value with the given key could not be found"). To share the page's Tone, import the URL it already loaded: `performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/deps\/tone\.js/.test(n))`. The `/@fs/` trick FAILS for tone (`automation-events` served raw CJS → "does not provide an export named"); use `/@id/<bare-specifier>` for deps, `/@fs/<path>` for workspace TS.

**Adding a React example (not a web-component HTML page):** it must be a pnpm workspace member — add `examples/*` to `pnpm-workspace.yaml` and give the example a `package.json`, or `react`/`react-dom`/`styled-components` won't resolve (the dawcore examples sidestep this by not using React). List a new member in `.changeset/pre.json`'s `initialVersions`, as the last entry, with the `version` of its `package.json`: `changeset version` adds a missing one there, so a hand-run `pnpm release:version` shows an extra line. In `vite.config.ts`: source-alias `@dawcore/react` to the FOLDER `packages/react/src`, never to `src/index.tsx`: Vite matches the alias as a prefix, so with the folder `@dawcore/react/web-audio` is `src/web-audio.ts` and `@dawcore/react/ui` is `src/ui/index.tsx`, with no line per entry, while with the file it becomes `index.tsx/web-audio` and the page fails with "Failed to resolve import". The main entry is engine-free, so the dev server resolves `tone`/`playout` only for an example that imports `/tone-adapter`, `/tone` or `/recording`. Also set `resolve.dedupe: ['react', 'react-dom', 'styled-components']` — without dedupe the aliased packages load a second React copy → "Invalid hook call". `@dnd-kit/*` are _required_ peers of `@dawcore/react` (they tree-shake out of a MediaElement-only bundle but must be installed). examples/ are outside `build`/`lint`/`typecheck` (`build` and `typecheck` are `packages/*`-only; lint covers `packages/*/src`, `website/src` and `e2e/`), so example `.tsx` isn't CI-checked.

**Two example dev servers at once share one dep cache** (`node_modules/.vite/deps` at the repo root): one server is left pointing at an optimized `tone.js?v=…` the other has replaced ("Failed to fetch dynamically imported module" on every load). Run them one at a time, or restart the one you need with `--force`.

**Verify an example actually renders with a headless browser** (Playwright/chrome-devtools MCP), not curl — Vite serving modules `200` proves they _transform_, not that the React app _mounts_ (duplicate-React "Invalid hook call" only appears at render). `curl` is also flaky in the shell tool; prefer the MCP browser or `node`'s http.

### ESLint Baseline

Root flat ESLint config (`eslint.config.mjs`) with TypeScript + React Hooks checks. Run `pnpm lint` before committing — catches missing hook deps, unused variables, hook-rule violations.

**`pnpm typecheck` and vitest do NOT catch `react-hooks/exhaustive-deps`** — a missing hook dependency is an ESLint _error_ that passes both and surfaces only on full `pnpm -w lint`. Because lint output carries about 520 pre-existing _warnings_ (mostly `@typescript-eslint/no-explicit-any`), the real signal is the `✖ N problems (E errors, W warnings)` summary / exit code (require **0 errors**, exit 0) — don't grep the noisy output for "error" or trust scoped per-file typecheck. To see whether a branch added warnings, check whether any file it changed appears among the path lines of the output (`grep '^/' lint.log | grep -F -f changed.txt`), not the total. Take the list from the merge base, `git diff --name-only --diff-filter=AMR $(git merge-base origin/dev HEAD)` (working tree included; untracked files are not): `dev` moves on, and the same list passed to `eslint` stops it with "No files matching" when it holds a deleted file.

**`Set<Function>` triggers `@typescript-eslint/no-unsafe-function-type` (an ESLint _error_)** — same trap class: `pnpm typecheck` and vitest pass it, only full `pnpm -w lint` flags it. Event-emitter listener stores need either an inline `// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type` (as `EditorEngine` does) or a typed-union `Set<Events[keyof Events]>` (with one localized cast at the `_emit`/attach call site).

### Docusaurus Native Examples

Docusaurus-native React components (no Jekyll). See `website/CLAUDE.md` for the `createLazyExample` SSR/SSG pattern, webpack aliases, and theme integration.

---

## Important Patterns (cross-package)

Package-specific patterns live in each package's CLAUDE.md (see "Per-Package Documentation" below). The patterns kept here are cross-cutting — they apply across packages or to build/release infrastructure.

1. **A place on the timeline goes through the view's axis** (core's `TimelineAxis`; React's `useTimelineAxis()`, dawcore's `_axis`), never `seconds * sampleRate / samplesPerPixel`: with even bars a pixel is not as long everywhere (skill `tempo-and-clocks`). **Clip-Time Math** — Clip times are seconds; never compare them as doubles. Compare, add and subtract in grid units (core's `clipTimeUnits`, `clipEndUnits`, `clipDurationUnits`; 282,240,000 units per second) and store `clipTimeSeconds(units)`, the start together with the length (a length in units after a start left between two units can end a unit off): an edit that computes in seconds lets clips that touch drift apart or overlap. Where a sample count is needed, derive it at the rate of the thing being indexed: `clipTimelineSamples(clip, rate)` for a timeline at a view's or an engine's rate, `clipSourceSamples(clip, rate)` for the clip's own buffer or peaks. Both round each end from its own time and subtract, never `Math.round(duration * rate)`: rounded apart, about one boundary in eight between clips that touch in seconds overlaps by a sample. Where time is even, a pointer delta becomes whole samples of the view first, then seconds (React's trim: `Math.floor(px * samplesPerPixel) / sampleRate`; dawcore rounds). A transform a modifier returned is not a pointer delta: `time / secondsPerPixel * samplesPerPixel` is a hair off the sample it meant, and a floor leaves a dropped clip one sample short of its neighbour (React's `moveDeltaSeconds`).
   Time in ms to pixel, where time is even: `Math.floor((ms * sampleRate) / (1000 * samplesPerPixel))`, one division of integers, exact, and the floor `Clip` uses. An accumulated pixel step drifts, and `(ms / 1000) * pixPerSec` rounds twice (off at the default 1024 in `<daw-ruler>`). A loop that stops on `pix >= widthX` never ends on a `NaN` width; write `!(pix < widthX)`.
2. **Adding a New Rendering Mode** — Cross-package change: `RenderMode` type in core → theme colors + `*Channel` component in `packages/react/src/ui` → `SmartChannel` branch → `ChannelWithProgress` background → `ClipPeaks` data fields in `WebAudioProvider.tsx` → `WaveformRoot` auto-detection (`renderModeById`). Follow `Channel.tsx` virtual-scrolling pattern.
3. **Grep Comments When Renaming APIs** — When renaming a prop or option, grep for the old name in comments too. Mechanical find-replace on code misses adjacent comments that describe the old behavior.
   The same applies when logic MOVES out of a file that keeps its name: package notes, JSDoc blocks (copied into `llm-reference.md`) and file lists in tests still point at the old file.
4. **Prefer Props Over Mount/Unmount for Optional Providers** — When a provider controls both data and rendering, add a mode prop instead of conditional mount/unmount. Unmounting tears down the subtree and loses state; a prop switch is cheaper and keeps context consumers stable.
5. **No Manual `external` in tsup Configs** — tsup auto-externalizes `dependencies` and `peerDependencies` (including deep imports like `react/jsx-runtime`). Manual `external` lists drift when deps change, causing duplicate instances at runtime. All packages use tsup with no `external` field.
6. **Opus Always Encodes at 48000 Hz** — Per spec, Opus resamples all input to 48000 Hz. Ideal for pre-computed peaks workflows since most browser AudioContexts run at 48000 Hz. WAV/FLAC at 44100 Hz will mismatch on 48000 Hz hardware.
7. **Pre-Computed Peaks at Another Sample Rate Are Drawn Scaled** — in both editors, with and without audio: they are cut at their own rate, `samplesPerPixel` is scaled by `dataRate / viewRate` (core's `peaksScaleAtZoom`) and the cut is fitted to the part of the clip's box the peaks cover (`fitPeaksToWidth`). `createClipFromSeconds` warns per clip (with the clip name) when the peaks' rate is not the buffer's. Two rules in core decide the rest, at one zoom: `wantsGeneratedPeaks` (is the worker asked) and `peaksToDraw` (given or generated). `regeneratePeaks` (`WebAudioProvider` prop, `<daw-editor regenerate-peaks>`) is off by default, and then a clip with given peaks is drawn only from them: no job, and blank, lanes kept, at a zoom finer than they reach, with one warning. On, generated peaks replace given ones at another rate and serve the zooms the others do not reach. Given peaks never limit or move the zoom (maintainer, 2026-12-24). `configureGlobalContext({ sampleRate })` from playout compares against the actual hardware rate — warns, cannot force (Tone.js limitation).
8. **`sampleRate` Prop for Pre-Computed Peaks Matching** — `WebAudioProvider` accepts a `sampleRate` prop; `<daw-editor>` reads from the adapter's AudioContext. On a mismatch both editors scale the peaks (pattern 7). Audio at another rate than the context (a buffer the app decoded itself) is drawn by both editors at its own rate, with the same scaling.
9. **The Lit `@dawcore/*` packages can't be source-aliased in website webpack** (`@dawcore/react` has no Lit code and is aliased) — they use Lit `@customElement` decorators which the website's babel-loader doesn't parse without `@babel/plugin-proposal-decorators`. Use built `dist/` via node_modules. Add as `workspace:*` dep in `website/package.json`, run `pnpm install` to symlink, no webpack alias needed.
10. **Webpack statically resolves literal dynamic imports** — even runtime-lazy `import('pkg')` chains are followed at build time. A package whose deps reference Node builtins (e.g. `@shren/faust2wam`'s `fs`/`url`) breaks the Docusaurus build; the website aliases `@dawcore/faust` to `false` since it ships no Faust UI. Vite tolerates the same chain.
11. **Structural interfaces against another package: verify method NAMES and EVENT NAMES from the real class** — grep for `methodName(` can match internal call sites in method bodies (e.g. Transport's `timeToTick() { return this._tempoMap.secondsToTicks(...) }`). A wrong name copied into a structural type AND its test mocks passes every unit test and fails only against the real object — pair structural typing with at least one real-integration check (precedent: `dawcore-wam/__tests__/transport-bridge.integration.test.ts`, transport as a devDependency). Same for events: a hand-rolled mock emitter will happily `emit('loop')` for a wrap the real `Transport` never announces — grep the `_emit(` sites before subscribing by name.
12. **Optional Peer at Bundle Time ≠ Tree-Shaking** — To make a peer truly optional in the _bundle_, the core entry must have NO static `import` path to it (dynamic `import()` or a subpath-export split) — `sideEffects: false` is not enough. A single tsup barrel concatenates all modules; esbuild keeps an unused `import * as X from 'peer'` (side-effectful external), though Rollup-with-`sideEffects:false` drops it — so tree-shaking is bundler-dependent. Precedent: the `@dawcore/react/tone` subpath makes the core barrel engine-free under all bundlers. A dynamic `import()` keeps the peer out of what loads (with the peer installed, webpack and split esbuild still emit a lazy chunk for it; single-file esbuild inlines it) but not out of the build: esbuild resolves every literal `import()` in a file it includes, also in code the app never reaches, and stops with `Could not resolve` when the peer is missing, unless the call has a `.catch()` (then it leaves the specifier to fail at run time); webpack warns `Module not found` either way. So a package entry names only the peers its users install: `@dawcore/react` has one entry per provider and `/tone-adapter` (`packages/react/CLAUDE.md`, "Optional Playout Engines"), and every optional-peer `import()` there has a `.catch()`.
13. **"No static import of X" guards must be transitive** — a regex scan over a list of literal files misses transitive edges (e.g. an entry → a hook's file → `playout`). Bundle the entry with esbuild (`build({entryPoints, external:['peer','@scope/*'], treeShaking})`) and grep the output for `from "peer"` — that's the authoritative guard (`coreBarrelEngineFree.test.ts`). It proves no static import only: its `external` list hides the `Could not resolve` of pattern 12. A text check over a built `dist` (`scripts/build/entry-engines-check.mjs`, run by the build of `@dawcore/react`) follows relative `import()` chunks as well as static ones, allows a `/* … */` directive before the specifier (pattern 14), and reads `import("x").Name` type imports in declarations: a check that misses one of these forms passes a `dist` that names an engine.
14. **Variable-URL dynamic imports need BOTH bundler directives** — `import(/* webpackIgnore: true */ /* @vite-ignore */ url)`. webpack/Rspack (the website) statically resolves variable specifiers without `webpackIgnore` and fails at runtime with "Cannot find module <url>"; Vite (the examples) needs `@vite-ignore`. tsup/esbuild preserves both inline comments into dist. Precedent: `packages/dawcore-wam/src/loader.ts`.
15. **New self-initiated state transitions in a lower layer require a consumer-mirror audit** — when the engine (or an adapter) gains a way to change shared state on its own (e.g. bounded playback stopping itself), EVERY consumer that mirrors that state has undocumented assumptions about who initiates transitions (a consumer that assumes it is the "sole stopper" of bounded playback, as the React provider's rAF loop and dawcore's editor each did, breaks, and the two broke differently). Grep for every subscriber/mirror of the affected events and trace each one — package-scoped tests all stay green while the cross-package contract breaks.
    The same holds for a NEW CAUSE of an existing answer (a worker that starts answering `aborted` for a second reason, while its caller treats every abort as "generation changed" and leaves the render pass): grep every `instanceof X` / `case 'x'` handler and the comments that say what X means.
    And for a value a reader never received before (an `offset` above 0 on a MIDI clip, which playout's mid-clip start had never been tested with): when a fix lets a field take values it never had in practice, list every reader of the field and test each with the new value.

---

## Plans & Future Work

**Plans directory:** `plans/` contains future feature specs (waveform service, listening test tool).

**Effects/WAM roadmap:** The architecture/design record of the unified effects chain (#412), WAM 2.0 (`@dawcore/wam`, #413) and Faust (#414) lives in those epic issue bodies (closed), not in docs/specs. The WCLAP spike is #415 (open). TODO.md's WAM section is superseded by these issues.

**Web Components migration:** `docs/specs/web-components-migration.md` is the long-lived spec for the `@dawcore/*` WC surface (exception to the remove-specs-when-done rule). Remaining work is tracked as epics #452 (transport/control elements), #453 (record arming + VU meter), #454 (`<daw-player>`), #456 (accessibility), #458 (JSX types + CEM), plus standalone issues #489–#494.

**Debug tests:** `debug/tonejs/` contains standalone HTML reproductions of upstream Tone.js bugs. Each file loads Tone.js from CDN with a one-click reproduce button — change the `<script src>` version to test new releases. See `debug/tonejs/README.md`.

**Debug apps:** `debug/standalone-midi/` is a standalone Vite+React app using workspace components (not Docusaurus) for isolating rendering bugs. It is a workspace member (`pnpm-workspace.yaml` names the folder, so `pnpm install` gives it its dependencies; its Vite config follows `examples/react-starter`: source aliases and `resolve.dedupe`). Run with `cd debug/standalone-midi && pnpm exec vite` (port 5555).

**Deployment:** a push to `dev` or to `main` builds both versions of the site and deploys them together (`website/CLAUDE.md`, "Versions of the Site").

---

## References

- **Roadmap & Progress:** `TODO.md`
- **Architecture Details:** `PROJECT_STRUCTURE.md`
- **Default branch, base of every PR:** `dev`
- **Stable line (npm `latest`):** `main`
- **Dev server:** `http://localhost:3000/` (Docusaurus)
- **`<daw-editor>` creates no audio backend** — the page gives it an adapter: `NativePlayoutAdapter` from `@dawcore/transport` (an optional peer of dawcore) or `createToneAdapter()` from `@waveform-playlist/playout`. Decoding, playback and recording run on the adapter's `AudioContext`; the editor's `audioContext` property is a getter that returns it and throws when no adapter is set.

---

## Per-Package Documentation

Package-specific conventions, architecture, and patterns live in each package's own CLAUDE.md. For `react` and `dawcore` that file is an index: the notes are in `packages/<pkg>/notes/<topic>.md`, one file per topic, and the index says which file to read before changing which part (it lists every section title, so "see `packages/react/CLAUDE.md`, 'X'" still finds X). Read the topic file, not the whole folder.

- `packages/engine/CLAUDE.md` — EditorEngine, PlayoutAdapter, operations
- `packages/playout/CLAUDE.md` — Tone.js adapter, AudioContext, ToneTrack internals
- `packages/media-element-playout/CLAUDE.md` — HTMLAudioElement single-track engine, player-mode (resume/setSource/events), playbackRate-reset gotcha
- `packages/react/CLAUDE.md` — Hooks architecture, effects, animation, context providers
- `packages/react/notes/ui-entry.md` — Theming, virtual scrolling, ClipViewportOrigin
- `packages/react/notes/recording-entry.md` — AudioWorklets, Firefox compat, VU meter, mic access
- `packages/react/notes/annotations-entry.md` — Integration context, annotation provider pattern
- `packages/worklets/CLAUDE.md` — AudioWorklet processors (metering, recording) and the peaks worker
- `packages/react/notes/spectrogram-entry.md` — Integration context, SpectrogramChannel index
- `packages/dawcore/CLAUDE.md` — Lit Web Components, native AudioContext (no Tone.js), element types, CSS theming
- `packages/transport/CLAUDE.md` — Native Web Audio transport, scheduler, clock, MeterMap, PlayoutAdapter bridge
- `packages/dawcore-wam/CLAUDE.md` — WAM 2.0 plugin hosting, host init, SDK pinning, wam-studio reference
- `packages/dawcore-faust/CLAUDE.md` — In-browser Faust DSP → WAM compilation, faust2wam API facts, lazy compiler loading
- `website/CLAUDE.md` — Docusaurus site, CSS pitfalls, custom pages
