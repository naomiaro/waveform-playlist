/**
 * The test for the id a `<daw-annotation>` with no `id` attribute generates
 * (core's `createAnnotationId`): `box-label="id"` shows a position instead.
 * Internal: not exported from the package.
 */

/**
 * `annotation_` and a UUID, or `annotation-` and one: the form generated
 * until v18, which a page may have saved.
 */
const GENERATED_ID = /^annotation[-_][0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** True when `id` has a generated form (also when a page wrote it as its id). */
export function isGeneratedAnnotationId(id: string): boolean {
  return GENERATED_ID.test(id);
}
