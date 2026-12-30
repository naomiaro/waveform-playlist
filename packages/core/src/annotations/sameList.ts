/**
 * Whether two lists of annotations hold the same content (maintainer,
 * 2026-12-25): what a store asks when its rule adjusted a change. In doubt they
 * differ, since a change that is taken for none is lost: an object or an array
 * in a field of the app's own is the same only when it is the same object, and
 * so is an annotation that is not a plain object. What is not seen is a change
 * made inside such an object: both lists hold it.
 *
 * Not exported from the package.
 */
import type { AnnotationData } from '../types';

const isPlain = (value: object) => Object.getPrototypeOf(value) === Object.prototype;

/** The text lines, line by line: arrays without gaps and with nothing else on them. */
function isSameLines(a: unknown, b: unknown): boolean {
  return (
    Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    Reflect.ownKeys(a).length === a.length + 1 &&
    Reflect.ownKeys(b).length === b.length + 1 &&
    a.every((line, i) => line === b[i])
  );
}

function isSameAnnotation(a: AnnotationData, b: AnnotationData): boolean {
  if (a === b) return true;
  if (!isPlain(a) || !isPlain(b)) return false;
  const keys = Reflect.ownKeys(a);
  return (
    keys.length === Reflect.ownKeys(b).length &&
    keys.every((key) => {
      if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
      const [one, other] = [Reflect.get(a, key), Reflect.get(b, key)];
      return Object.is(one, other) || (key === 'lines' && isSameLines(one, other));
    })
  );
}

/** The same annotations in the same order. */
export function isSameAnnotationList(
  a: readonly AnnotationData[],
  b: readonly AnnotationData[]
): boolean {
  return a.length === b.length && a.every((annotation, i) => isSameAnnotation(annotation, b[i]));
}
