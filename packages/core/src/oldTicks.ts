/** The fields that placed clips and annotations in ticks, which nothing reads any more. */

/** Each field, and what takes its place. */
const OLD_FIELDS = {
  startTick: 'startBeat',
  endTick: 'endBeat',
  durationTicks: 'durationBeats',
  offsetTicks: 'offsetBeats',
} as const;

type Item = 'clip' | 'annotation';

/** What has been warned of on this page. */
const warned = new Set<Item>();

/**
 * Warns once for each kind of item when `item` still has a time in ticks (saved
 * data, plain JavaScript): it is placed by its seconds.
 */
export function warnOfOldTicks(item: object, kind: Item): void {
  if (warned.has(kind)) return;
  const given = item as Readonly<Record<string, unknown>>;
  const field = (Object.keys(OLD_FIELDS) as (keyof typeof OLD_FIELDS)[]).find(
    (name) => given[name] != null
  );
  if (field === undefined) return;
  warned.add(kind);
  console.warn(
    `[waveform-playlist] ${field} of ${kind === 'clip' ? 'a clip' : 'an annotation'} is not read: ` +
      `it is placed by its seconds. Give ${OLD_FIELDS[field]}, in quarter notes ` +
      '(ticks divided by the ppqn they were counted in)' +
      (kind === 'clip' ? '; a clip that is still loading has its start in seconds alone. ' : '. ') +
      'See "The song is counted in beats" in the upgrade guide.'
  );
}

/** Warn again: for tests. */
export function resetOldTicksWarnings(): void {
  warned.clear();
}
