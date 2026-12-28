import { useLayoutEffect, useMemo } from 'react';
import {
  changedDerivedSeconds,
  createAnnotationSecondsSweep,
  type AnnotationData,
  type AnnotationStore,
} from '@waveform-playlist/core';
import { songTempoOf, type Arrangement } from '@waveform-playlist/engine';

export interface UseAnnotationSecondsOptions {
  annotationStore: AnnotationStore | undefined;
  /** Has the tempo, and says when it has changed. */
  arrangement: Arrangement;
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
          '": start/end of a beat-based annotation follow its beats under WebAudioProvider. ' +
          'The seconds were put back; set startBeat/endBeat.'
      );
    }
  });
}

/**
 * The seconds of the beat-based annotations in the app's store follow the tempos
 * of the arrangement (#1099), engine or not, by core's rule, which `<daw-editor>`
 * has too. Derived after every change of the store and when the tempo changes. The
 * store stays the one owner: nothing is kept here.
 */
export function useAnnotationSeconds({
  annotationStore,
  arrangement,
}: UseAnnotationSecondsOptions): void {
  const sweep = useMemo(() => {
    if (!annotationStore) return () => {};
    const derive = createAnnotationSecondsSweep({
      annotations: readerOf(annotationStore),
      update: (fn) => annotationStore.update(fn),
      tempo: () => songTempoOf(arrangement).beatToSeconds,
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
  }, [annotationStore, arrangement]);

  // Before any passive effect of the tree, so that a change a child makes in one is heard.
  useLayoutEffect(() => {
    sweep();
    return annotationStore && followStore(annotationStore, sweep);
  }, [annotationStore, sweep]);
  useLayoutEffect(
    () =>
      arrangement.subscribe((change) => {
        if (change?.type === 'recompute') sweep();
      }),
    [arrangement, sweep]
  );
}
