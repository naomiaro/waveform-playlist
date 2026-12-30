import { useLayoutEffect, useMemo } from 'react';
import {
  changedDerivedSeconds,
  createAnnotationSecondsSweep,
  type AnnotationData,
  type AnnotationStore,
  type SongTempo,
} from '@waveform-playlist/core';

export interface UseAnnotationSecondsOptions {
  annotationStore: AnnotationStore | undefined;
  /** The tempos there are now; `null` for none, and then the seconds are left as they are. */
  tempo: (() => SongTempo) | null;
  /** Says when what `tempo` gives has changed, where one function lasts for a mount. */
  onTempoChange?: (listener: () => void) => () => void;
}

/**
 * One function per store that reads it, for every provider the app gives the
 * store: core's sweeps know by it that they follow one list.
 */
const readers = new WeakMap<AnnotationStore, () => readonly AnnotationData[]>();
function readerOf(store: AnnotationStore): () => readonly AnnotationData[] {
  const held = readers.get(store);
  if (held) return held;
  const read = () => store.getAnnotations();
  readers.set(store, read);
  return read;
}

/** The annotation of `list` with an id, as a list of one, or an empty one. */
function byId(list: readonly AnnotationData[]): (id: string) => readonly AnnotationData[] {
  const rows = new Map(list.map((a) => [a.id, [a]]));
  return (id) => rows.get(id) ?? [];
}

/**
 * Follows `store` with `sweep`, and warns when the sweep puts back seconds
 * the app wrote without their beats: once for each annotation, as `<daw-editor>`.
 */
function followStore(store: AnnotationStore, sweep: () => void): () => void {
  let last = store.getAnnotations();
  let warned: ReadonlySet<string> = new Set();
  return store.subscribe(() => {
    const before = last;
    const written = store.getAnnotations();
    last = written;
    sweep();
    // A sweep's own write lands here too, and is left as it is: nothing is put back.
    const [was, is] = [byId(before), byId(store.getAnnotations())];
    const alone = written.filter(
      (a) =>
        !warned.has(a.id) &&
        changedDerivedSeconds(was(a.id), [a]) !== null &&
        changedDerivedSeconds([a], is(a.id)) !== null
    );
    warned = new Set([...warned, ...alone.map((a) => a.id)]);
    for (const { id } of alone) {
      console.warn(
        '[waveform-playlist] annotation "' +
          id +
          '": start/end of a beat-based annotation follow its beats at the tempos of the song. ' +
          'The seconds were put back; set startBeat/endBeat.'
      );
    }
  });
}

/**
 * The seconds of the beat-based annotations in the app's store follow the tempos
 * of the song (#1099), engine or not, by core's rule, which `<daw-editor>`
 * has too. Derived after every change of the store and when the tempo changes. The
 * store stays the one owner: nothing is kept here.
 */
export function useAnnotationSeconds({
  annotationStore,
  tempo,
  onTempoChange,
}: UseAnnotationSecondsOptions): void {
  const sweep = useMemo(() => {
    if (!annotationStore || !tempo) return null;
    const derive = createAnnotationSecondsSweep({
      annotations: readerOf(annotationStore),
      update: (fn) => annotationStore.update(fn),
      tempo: () => tempo().beatToSeconds,
      warn: (message) => console.warn('[waveform-playlist] ' + message),
    });
    return () => {
      // A rule of the app that throws must not stop a tempo change.
      try {
        derive();
      } catch (error) {
        console.warn(
          '[waveform-playlist] The seconds of the beat-based annotations did not follow the tempo:',
          error
        );
      }
    };
  }, [annotationStore, tempo]);

  // Before any passive effect of the tree, so that a change a child makes in one is heard.
  useLayoutEffect(() => {
    if (!annotationStore || !sweep) return;
    sweep();
    return followStore(annotationStore, sweep);
  }, [annotationStore, sweep]);
  useLayoutEffect(() => (sweep ? onTempoChange?.(sweep) : undefined), [onTempoChange, sweep]);
}
