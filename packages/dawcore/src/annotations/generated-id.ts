/**
 * The id a `<daw-annotation>` with no `id` attribute generates, and the test for
 * that form (`box-label="id"` shows a position instead, spec "Reading"). Internal:
 * not exported from the package.
 */

const PREFIX = 'annotation-';

/** `annotation-` followed by a UUID (`crypto.randomUUID()`: lowercase hex). */
const GENERATED_ID = /^annotation-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A new generated id. */
export function generateAnnotationId(): string {
  return PREFIX + crypto.randomUUID();
}

/** True when `id` has the generated form (also when a page wrote it as its id). */
export function isGeneratedAnnotationId(id: string): boolean {
  return GENERATED_ID.test(id);
}
