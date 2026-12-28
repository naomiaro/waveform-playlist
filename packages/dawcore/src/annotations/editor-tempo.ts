import type { SongTempo } from '@waveform-playlist/core';

/** What an editor gives for tempo conversion: nothing while it is not defined yet. */
interface TempoSource {
  _songTempo?: unknown;
}

/** The tempo of the host editor's annotations; null for an editor not defined yet. */
export function editorTempo(editor: TempoSource | null): SongTempo | null {
  return typeof editor?._songTempo === 'function' ? (editor._songTempo() as SongTempo) : null;
}
