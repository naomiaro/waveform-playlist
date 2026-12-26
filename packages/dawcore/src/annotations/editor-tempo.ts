import type { AnnotationTempo } from '@waveform-playlist/core';

/** What an editor gives for tempo conversion; any of it may be missing. */
interface TempoSource {
  readonly ppqn?: number;
  _annotationSecondsToTicks?: unknown;
  _annotationTicksToSeconds?: unknown;
  _hasAnnotationTempo?: unknown;
}

/** The tempo of the host editor's annotations; null for an editor not defined yet, or without a tempo. */
export function editorTempo(editor: TempoSource | null): AnnotationTempo | null {
  if (editor?._hasAnnotationTempo === false) return null;
  const toTicks = editor?._annotationSecondsToTicks;
  const toSeconds = editor?._annotationTicksToSeconds;
  if (typeof toTicks !== 'function' || typeof toSeconds !== 'function') return null;
  return {
    ppqn: editor?.ppqn ?? 0,
    ticksToSeconds: (ticks) => toSeconds.call(editor, ticks) as number,
    secondsToTicks: (seconds) => toTicks.call(editor, seconds) as number,
  };
}
