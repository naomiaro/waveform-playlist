/**
 * A <daw-annotation-track> inside a <daw-editor> that is not defined yet (a
 * page that registers the annotation elements first). The track asks its
 * editor to redraw after a drawn property changes (#975); a plain element has
 * no requestUpdate, and calling it threw inside Lit's update (an unhandled
 * rejection, caught by CI on #977).
 *
 * A file of its own: <daw-editor> must stay undefined, and a definition
 * cannot be undone (skill unit-testing).
 */
import { describe, it, expect, afterEach } from 'vitest';
import '../elements/daw-annotation';
import '../elements/daw-annotation-track';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('<daw-annotation-track> in a <daw-editor> that is not defined yet', () => {
  it('a drawn property change completes its update without asking the plain element', async () => {
    expect(customElements.get('daw-editor')).toBeUndefined();
    const editor = document.createElement('daw-editor');
    const track = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    editor.appendChild(track);
    document.body.appendChild(editor);
    await expect(track.updateComplete).resolves.toBe(true);

    track.height = 48;
    track.setAttribute('name', 'Sections');
    await expect(track.updateComplete).resolves.toBe(true);
    expect(track.height).toBe(48);
  });
});
