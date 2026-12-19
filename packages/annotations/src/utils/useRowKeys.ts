import { useCallback, useRef } from 'react';

export interface RowKeys {
  /** The React key of the row that draws the annotation `id`. */
  keyOf: (id: string) => number;
  /** The annotation `from` has the id `to` now: its row keeps its key. */
  renameKey: (from: string, to: string) => void;
}

/**
 * React keys for the list's rows that outlast an id edit. With the id as the
 * key, an edit of the id replaces the row and the focus in it is lost. The
 * keys are numbers given out in order, so an annotation that later takes the
 * old id gets a key of its own.
 */
export function useRowKeys(): RowKeys {
  const keysRef = useRef<ReadonlyMap<string, number>>(new Map());
  const nextKeyRef = useRef(0);

  // Called while rendering: the same id gets the same key in every render,
  // one that React throws away included.
  const keyOf = useCallback((id: string) => {
    const known = keysRef.current.get(id);
    if (known !== undefined) return known;
    const key = nextKeyRef.current++;
    keysRef.current = new Map(keysRef.current).set(id, key);
    return key;
  }, []);

  const renameKey = useCallback((from: string, to: string) => {
    const key = keysRef.current.get(from);
    if (key === undefined) return;
    const others = Array.from(keysRef.current).filter(([id]) => id !== from && id !== to);
    keysRef.current = new Map([...others, [to, key]]);
  }, []);

  return { keyOf, renameKey };
}
