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
- **Peers.** `react`, `react-dom`, `styled-components` and `@dnd-kit/abstract`, `@dnd-kit/dom`, `@dnd-kit/react` are required, as they were for `browser`. `tone`, `@waveform-playlist/playout`, `@waveform-playlist/media-element-playout` and `@dawcore/wam` are optional: an app installs the engine it uses. `@dawcore/react/recording` records on playout's audio context, so an app that records installs `@waveform-playlist/playout` and `tone`, which the recording package used to bring itself.
- **The version starts at 20.0.0** and the package follows semver, unlike the other `@dawcore/*` packages.
- **Built for ES2020**, as `core` and `engine` already were. `browser` alone was compiled down to ES2015.
- **Three messages changed.** `useAnnotationIntegration()`, `useSpectrogramIntegration()` and `<AnnotationList>` without their provider used to say which package to install; they now say which entry to import the provider from.
