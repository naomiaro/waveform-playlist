# One React package: `@dawcore/react`

Design for #670. A working document: `git rm` it before the PR merges.

## Decided (maintainer, 2026-12-30)

1. The five React packages (`@waveform-playlist/browser`, `ui-components`, `annotations`, `recording`, `spectrogram`) merge into one package with entries, `@dawcore/react`.
2. The five old names are deprecated on npm with a pointer. No package is published under an old name.
3. React only: `core`, `engine`, `playout`, `media-element-playout`, `worklets` and `webaudio-peaks` keep their names.
4. The move is merged before any row of #1417 starts and is a stable release of its own, with no change of behaviour.
5. `@dawcore/react` starts at 20.0.0 and follows semver; the other `@dawcore/*` packages stay 0.0.x with patches only.
6. The components of ui-components are an entry of their own, `@dawcore/react/ui`, under today's names.

## What a consumer changes

No exported name changes. Only the specifier of an import and the app's `package.json` do.

| Today                                      | After                          |
| ------------------------------------------ | ------------------------------ |
| `@waveform-playlist/browser`               | `@dawcore/react`               |
| `@waveform-playlist/browser/web-audio`     | `@dawcore/react/web-audio`     |
| `@waveform-playlist/browser/media-element` | `@dawcore/react/media-element` |
| `@waveform-playlist/browser/tone-adapter`  | `@dawcore/react/tone-adapter`  |
| `@waveform-playlist/browser/tone`          | `@dawcore/react/tone`          |
| `@waveform-playlist/ui-components`         | `@dawcore/react/ui`            |
| `@waveform-playlist/annotations`           | `@dawcore/react/annotations`   |
| `@waveform-playlist/recording`             | `@dawcore/react/recording`     |
| `@waveform-playlist/spectrogram`           | `@dawcore/react/spectrogram`   |

The names of the last three entries are proposed, not decided (question a).

Five names stay exported twice, by `/ui` (the controlled component) and by the entry of the control bound to a provider: `AutomaticScrollCheckbox`, `SelectionTimeInputs`, `TimeFormatSelect` (main entry), `MasterVolumeControl` (`/web-audio`), `PlaybackRateSelect` (`/media-element`).

## The manifest

Read from the five `package.json` files on `dev` at 4b493d051.

| Kind           | Packages                                                                                                          | Changes for a consumer                                                                                                                                                                                  |
| -------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dependencies   | `@waveform-playlist/core`, `engine`, `worklets`; `@dawcore/spectrogram`; `waveform-data`; `@phosphor-icons/react` | `@dawcore/spectrogram` is installed with every React app. It is in a bundle only when `/spectrogram` is imported.                                                                                       |
| Peers          | `react`, `react-dom`, `styled-components`; `@dnd-kit/abstract`, `@dnd-kit/dom`, `@dnd-kit/react`                  | `@dnd-kit/dom` and `@dnd-kit/react` are optional peers of ui-components and spectrogram today, and required by browser and annotations. A package has one peer list, so they are required (question c). |
| Optional peers | `tone`, `@waveform-playlist/playout`, `@waveform-playlist/media-element-playout`, `@dawcore/wam`                  | Today `recording` depends on `playout` and peers on `tone`: an app that installs it gets `playout` by itself. As an entry, `/recording` needs the app to install `playout` and `tone` (question b).     |

`browser`'s optional peers on `annotations` and `recording` go: they are entries.

## Layout

`packages/react/`, made with `git mv` so that the history of each file follows it.

| From                            | To                                                             |
| ------------------------------- | -------------------------------------------------------------- |
| `packages/browser/src/**`       | `packages/react/src/**` (the five entry files stay at the top) |
| `packages/ui-components/src/**` | `packages/react/src/ui/**`                                     |
| `packages/annotations/src/**`   | `packages/react/src/annotations/**`                            |
| `packages/recording/src/**`     | `packages/react/src/recording/**`                              |
| `packages/spectrogram/src/**`   | `packages/react/src/spectrogram/**`                            |

- Imports between the five become relative imports. `annotations` and `spectrogram` import `browser`, `browser/web-audio` and `browser/media-element` today (17 import statements), and `browser` imports ui-components in 28 files.
- The notes: `packages/browser/CLAUDE.md` and its `notes/` become the new package's; the other four packages' `CLAUDE.md` become topic files under `notes/`, listed in the index.
- Storybook (`packages/ui-components/.storybook`, the stories) moves with the `/ui` sources.

## What must stay true, and the test of each

| Claim                                                                                               | Test                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Every entry exports the names its old package entry exported, no more and no fewer                  | A script compares the name set of each built `dist/<entry>.d.ts` with the old package's at v19.0.0 (`git show v19.0.0:…` built once); kept in the PR text, not in the repository                                                           |
| An app that does not import `/annotations`, `/recording` or `/spectrogram` ships none of their code | Bundle each other entry with esbuild and search the output, as `coreBarrelEngineFree.test.ts` does for the engines. Today `browser` reaches the three only through the integration contexts and install hints (searched: no static import) |
| No entry but `/tone`, `/tone-adapter` and `/recording` names an engine                              | `scripts/build/entry-engines-check.mjs`, with `/recording` added to the entries that may name `playout`                                                                                                                                    |
| A context object exists once, whichever entry a component comes from                                | tsup `splitting: true` for the whole package, as browser has today; the four other packages build without splitting today, so their contexts are covered by a test that imports the same context through two entries of the built `dist`   |
| The five doubled names are the only ones                                                            | `oneOwnerPerExport.test.ts`: `REACT_PACKAGES` becomes the one package, the allowed pairs name the new entries                                                                                                                              |
| Development warnings are dropped from a production bundle                                           | `productionBundleDropsWarnings.test.ts` reads the new entries                                                                                                                                                                              |
| Behaviour is unchanged                                                                              | The unit suites and the full e2e pass with only specifiers changed in the tests                                                                                                                                                            |

## Messages that name a package

- The install hints for a missing integration (`installCommand('@waveform-playlist/annotations')` in `AnnotationIntegrationContext.tsx` and `AnnotationList.tsx`, `installCommand('@waveform-playlist/spectrogram')` in `SpectrogramIntegrationContext.tsx`) no longer name something to install: the text says which entry to import the provider from.
- The install hints for `playout`, `media-element-playout`, `@dawcore/wam` and `tone` stay. The build reads the ranges from the new manifest (`scripts/build/install-specs.mjs`).
- `docsUrl()` exists in browser and in spectrogram, each reading its own package's define. One package has one, with one define.

## Versions and the release

- `packages/react/package.json` has `"name": "@dawcore/react"` and takes over `browser`'s version; a `major` changeset makes it `20.0.0-next.N` on `@next` and 20.0.0 at the release. To be checked by a run of `changeset version` in the worktree before the PR: what pre mode does with a package that is new to `pre.json`.
- The five old packages leave the workspace. `pre.json` keeps their `initialVersions` entries (a removed package listed there does not stop `changeset version`; the case of `@waveform-playlist/midi`).
- The changeset rule "patch for `@dawcore/*`" gets its exception in root `CLAUDE.md`: `@dawcore/react` follows semver.
- The first publish of a new scoped name needs `--access public`; the skill `release` gets the step.
- After the stable release, the maintainer deprecates the five old names: `npm deprecate @waveform-playlist/browser "Moved to @dawcore/react. See https://naomiaro.github.io/waveform-playlist/docs/react/upgrading"`, and the same for the other four with their entry named.
- The release number is v20.0.0, set by hand in the release commit.

## Everything else the PR touches

Counted on `dev` at 4b493d051: files that name one of the five packages.

| Where                                                                            | Files  |
| -------------------------------------------------------------------------------- | ------ |
| `website/docs`                                                                   | 28     |
| `website/src`                                                                    | 38     |
| `examples`                                                                       | 11     |
| `debug`                                                                          | 5      |
| `website/static` (`llms.txt`), `e2e`, `scripts`, `.github`, `.changeset`, `docs` | 1 each |

- The website's source aliases (`website/docusaurus.config.ts`) and each React example's Vite aliases: every subpath aliased before the bare name.
- `website/docs/react/upgrading.md`: a part "From v19 to v20" with one entry, "Rename first": the table above, a Find (`grep -rnE "@waveform-playlist/(browser|ui-components|annotations|recording|spectrogram)"`), and the `package.json` change (five names out, one in; `playout` and `tone` for an app that records).
- `llms.txt`, `llm-reference.md`, the package README (one, from the five), the root README, `PROJECT_STRUCTURE.md`, the root and package `CLAUDE.md` files, the skills that name a package path.
- `website/docs` of the stable line is replaced at the release, so no page keeps the old names.

## One PR

The move is not a finished state in parts: one PR, in commits of this order, each building.

1. `git mv` of the five source trees and their tests; the new manifest, `tsup.config.ts`, `vitest.config.ts`; relative imports. Build, typecheck and unit tests pass.
2. The tests that read package names, and the new bundle tests.
3. The website, the examples, `debug/`, `e2e/`, the scripts and the workflows.
4. The docs, the upgrade guide, the READMEs, the notes and skills, the changeset.

## Questions for the maintainer

- a. The names of the entries `/annotations`, `/recording` and `/spectrogram`.
- b. `/recording` and the engine: `playout` and `tone` as optional peers that an app that records installs itself, or `playout` as a dependency of every React install.
- c. `@dnd-kit/dom` and `@dnd-kit/react` required for every install, also for an app that uses only `/ui` parts that do not drag.
