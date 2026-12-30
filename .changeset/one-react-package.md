---
'@dawcore/react': major
---

The five React packages are one package, `@dawcore/react` (#670). Nothing an app imports changes its name or its behaviour; only the module it is imported from does.

| Before                               | Now                                                                             |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| `@waveform-playlist/browser`         | `@dawcore/react`                                                                |
| `@waveform-playlist/browser/<entry>` | `@dawcore/react/<entry>` (`web-audio`, `media-element`, `tone-adapter`, `tone`) |
| `@waveform-playlist/ui-components`   | `@dawcore/react/ui`                                                             |
| `@waveform-playlist/annotations`     | `@dawcore/react/annotations`                                                    |
| `@waveform-playlist/recording`       | `@dawcore/react/recording`                                                      |
| `@waveform-playlist/spectrogram`     | `@dawcore/react/spectrogram`                                                    |

- **Install one package.** `npm install @dawcore/react` in place of the five; `@waveform-playlist/core`, `engine` and `worklets` and `@dawcore/spectrogram` come with it as dependencies. The five old packages get no further versions.
- **Peers.** `react`, `react-dom`, `styled-components` and `@dnd-kit/abstract`, `@dnd-kit/dom`, `@dnd-kit/react` are required, as they were for `browser`; the two `@dnd-kit` peers of `ui-components` were optional and `recording` had none, so an app that used only those packages now lists the three. `tone`, `@waveform-playlist/playout`, `@waveform-playlist/media-element-playout` and `@dawcore/wam` are optional: an app installs the engine it uses. `@dawcore/react/recording` records on playout's audio context, so an app that records installs `@waveform-playlist/playout` and `tone`: playout was a dependency of the recording package, and `tone` a peer of it.
- **The version starts at 1.0.0** and the package follows semver, unlike the other `@dawcore/*` packages.
- **Built for ES2020**, as `core`, `engine` and the four other React packages already were. `browser` alone was compiled down to ES2015.
- **Messages name the new package.** `useAnnotationIntegration()`, `useSpectrogramIntegration()` and `<AnnotationList>` without their provider used to say which package to install; they now say which entry to import the provider from. The error of a `WebAudioProvider` without `createAdapter` and the development warning of a `createAdapter` that is new on three renders in a row name `@dawcore/react/tone-adapter` where they named `@waveform-playlist/browser/tone-adapter`. The development warning of two views that register a spectrogram canvas under one id says "the components of @dawcore/react/ui" where it said "ui-components", and links the guide section under its new address, `composing-the-view#a-view-built-from-the-ui-entry`.
- **TypeScript** finds the types of an entry with a path (`@dawcore/react/ui`) with `moduleResolution` `bundler`, `node16` or `nodenext`, as for the entries of `browser`; with `node10` it finds only the main entry.
