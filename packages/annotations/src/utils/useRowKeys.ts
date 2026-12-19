import { useCallback, useRef } from 'react';
import type { AnnotationData } from '@waveform-playlist/core';

export interface RowKeys {
  /** The React key of each annotation's row, in the order of the list. */
  rowKeys: readonly number[];
  /** The annotation `from` has the id `to` now: its row keeps its key. */
  renameKey: (from: string, to: string) => void;
}

/**
 * React keys for the list's rows that outlast an id edit. With the id as the
 * key, an edit of the id replaces the row and the focus in it is lost. The
 * keys are numbers given out in order, so an annotation that later takes the
 * old id gets a key of its own.
 */
export function useRowKeys(annotations: readonly AnnotationData[]): RowKeys {
  const keysRef = useRef<ReadonlyMap<string, number>>(new Map());
  const nextKeyRef = useRef(0);

  // Ids are only added while rendering, never dropped: React can throw this
  // render away, and the rows on the page must keep their keys then.
  const added = annotations.filter(({ id }) => !keysRef.current.has(id));
  if (added.length > 0) {
    const first = nextKeyRef.current;
    nextKeyRef.current = first + added.length;
    keysRef.current = new Map([
      ...Array.from(keysRef.current),
      ...added.map(({ id }, i): [string, number] => [id, first + i]),
    ]);
  }
  const keys = keysRef.current;
  const rowKeys = annotations.map(({ id }) => keys.get(id) as number);

  const renameKey = useCallback((from: string, to: string) => {
    const key = keysRef.current.get(from);
    if (key === undefined) return;
    const others = Array.from(keysRef.current).filter(([id]) => id !== from);
    keysRef.current = new Map([...others, [to, key]]);
  }, []);

  return { rowKeys, renameKey };
}
