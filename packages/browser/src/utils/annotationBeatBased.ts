/**
 * An edit of a beat-based annotation (an edge drag, a boundary key) needs a
 * tempo to say how many beats a time is. `MediaElementProvider` has none: the
 * edit is refused, with this warning, so beats and seconds never disagree (#1099).
 */
export function warnNoTempo(id: string): void {
  console.warn(
    '[waveform-playlist] annotation "' +
      id +
      '" is beat-based, and there is no tempo to move its beats by: that needs a ' +
      'WebAudioProvider. The change is refused.'
  );
}
