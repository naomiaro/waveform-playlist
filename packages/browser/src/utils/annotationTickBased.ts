/**
 * An edit of a tick-based annotation (an edge drag, a boundary key) needs a
 * tempo to say how many ticks a time is. There is none before the first engine,
 * between two engines and under `MediaElementProvider`: the edit is refused,
 * with this warning, so ticks and seconds never disagree (#1099).
 */
export function warnNoTempo(id: string): void {
  console.warn(
    '[waveform-playlist] annotation "' +
      id +
      '" is tick-based, and there is no tempo to move its ticks by: that needs a ' +
      'WebAudioProvider whose engine is ready. The change is refused.'
  );
}
