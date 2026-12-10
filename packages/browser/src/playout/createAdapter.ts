import type { PlayoutAdapter } from '@waveform-playlist/engine';

/**
 * Makes the adapter of one engine. `WebAudioProvider` calls it each time it
 * builds an engine and owns and disposes what it returns. A new function
 * identity builds a new engine: keep it stable (`useCallback`, or
 * `useToneAdapter` from `@waveform-playlist/browser/tone-adapter`).
 */
export type CreateAdapter = () => PlayoutAdapter | Promise<PlayoutAdapter>;
