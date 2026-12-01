/**
 * <daw-annotation> children defined after their <daw-annotation-track> has
 * them: an upgrade gives the track's observer no mutation record, so the
 * element tells its track when it connects (#983, spec "Entry").
 *
 * A file of its own: <daw-annotation> must stay undefined until the test
 * defines it, and a definition cannot be undone (skill unit-testing).
 * happy-dom 21 runs no attributeChangedCallback for the attributes of an
 * element parsed before its definition (notes/testing.md), so the test reads
 * the ids and the text only.
 */
import { describe, it, expect, afterEach } from 'vitest';
import '../elements/daw-annotation-track';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('<daw-annotation> defined after its track has it', () => {
  it('enters its track when it is upgraded, with no read or record in between', async () => {
    expect(customElements.get('daw-annotation')).toBeUndefined();
    const track = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    track.innerHTML =
      '<daw-annotation id="a">one</daw-annotation><daw-annotation id="b">two</daw-annotation>';
    document.body.appendChild(track);
    expect(track.annotations).toEqual([]);
    const notified: string[][] = [];
    track.annotationStore.subscribe(() =>
      notified.push(track.annotationStore.getAnnotations().map((x) => x.id))
    );
    await import('../elements/daw-annotation');
    expect(customElements.get('daw-annotation')).toBeDefined();
    await Promise.resolve();
    expect(notified).toEqual([['a', 'b']]);
    expect(track.annotations.map((x) => x.lines)).toEqual([['one'], ['two']]);
  });
});
