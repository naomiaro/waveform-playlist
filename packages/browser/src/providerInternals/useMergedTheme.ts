import { useMemo } from 'react';
import { defaultTheme, type WaveformTheme } from '@waveform-playlist/ui-components';
import { useShallowStable } from '../hooks/useShallowStable';

/**
 * The theme both providers hand to styled-components: the `theme` prop merged
 * over `defaultTheme`. An inline object prop (`theme={{ … }}`) gets a new
 * identity on every render of the parent; it keeps the previous one here
 * while its contents are unchanged, so nothing styled is re-rendered.
 *
 * A key given as `undefined` or `null` is not given: it keeps the default
 * theme's value (#818), as an optional field does everywhere else.
 *
 * The theme stays on the provider (#689): it is not an option of one view.
 * The transport controls, the checkboxes and the annotation list are drawn
 * outside a root and read it too.
 */
export function useMergedTheme(themeProp: Partial<WaveformTheme> | undefined): WaveformTheme {
  const userTheme = useShallowStable(themeProp);
  return useMemo(() => mergeTheme(userTheme), [userTheme]);
}

/** `defaultTheme` with each key of `userTheme` that is not `undefined` or `null` over it. */
function mergeTheme(userTheme: Partial<WaveformTheme> | undefined): WaveformTheme {
  const given = Object.fromEntries(
    Object.entries(userTheme ?? {}).filter(([, value]) => value != null)
  ) as Partial<WaveformTheme>;
  return { ...defaultTheme, ...given };
}
