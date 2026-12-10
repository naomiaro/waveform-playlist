// @waveform-playlist/browser/tone-adapter: the Tone.js engine of
// `WebAudioProvider`. Nothing of `tone` or `@waveform-playlist/playout` is
// imported here: `useToneAdapter`'s function imports the engine when the
// provider builds one, so a page loads Tone.js only when it plays with it.

export { useToneAdapter } from './playout/useToneAdapter';
export type { UseToneAdapterOptions } from './playout/useToneAdapter';
