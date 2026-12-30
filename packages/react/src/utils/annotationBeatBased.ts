/**
 * An edit of a beat-based annotation (an edge drag, a boundary key) needs a
 * tempo to say how many beats a time is. Without one (`MediaElementProvider`
 * with no `musicalTime`) the edit is refused, with this warning, so beats and
 * seconds never disagree (#1099).
 */
export function warnNoTempo(id: string): void {
  console.warn(
    '[waveform-playlist] annotation "' +
      id +
      '" is beat-based, and there is no tempo to move its beats by: that needs a ' +
      'WebAudioProvider, or a MediaElementProvider with a musicalTime. The change is refused.'
  );
}
