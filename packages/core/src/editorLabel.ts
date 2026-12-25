/**
 * The spoken name of a multitrack editor as a whole when the app gives none,
 * the same in both editors (`<WaveformRoot aria-label>`, `<daw-editor
 * aria-label>`): it names a `role="group"` around the track controls and the
 * timeline (#481). A group and not a `region`: the timeline in it is a landmark
 * already, and a second one around it would list every editor twice among a
 * page's landmarks.
 */
export const DEFAULT_EDITOR_LABEL = 'Audio editor';
