/**
 * A property set on a <daw-editor> before the element is defined (an app or
 * a framework that sets props before the editor's code has loaded) is an own
 * property of the element. Without handling it would shadow the class's
 * accessor for good: reads return the stale copy and the setter never runs.
 * In a file of its own: the editor must not be defined before the set.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { makeFakeAdapter, tick } from './helpers/editor-harness';

afterEach(() => {
  vi.restoreAllMocks();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

describe('<daw-editor> properties set before the element is defined', () => {
  it('selectedTrackId and trackControlStrings set before definition reach the accessors', async () => {
    vi.stubGlobal('devicePixelRatio', 1);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = document.createElement('daw-editor') as Any;
    editor.innerHTML = '<daw-track id="kick" name="Kick" kind="midi"></daw-track>';
    editor.selectedTrackId = 'not-yet-known';
    editor.trackControlStrings = { mute: 'Stumm' };
    const announcementText = { exportFinished: () => 'Fertig' };
    editor.announcementText = announcementText;
    document.body.appendChild(editor);

    await import('../elements/daw-editor');
    await import('../elements/daw-track');
    await import('../elements/daw-audio-clip');
    await import('../elements/daw-midi-clip');
    editor.adapter = makeFakeAdapter().adapter;
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(1));
    await tick(2);

    // No own copy is left over the accessors.
    expect(Object.prototype.hasOwnProperty.call(editor, 'selectedTrackId')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(editor, 'trackControlStrings')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(editor, 'announcementText')).toBe(false);
    expect(editor.announcementText).toBe(announcementText);
    // The early id went through the setter: no track had that id, so it was refused.
    expect(editor.selectedTrackId).toBeNull();
    expect(warn.mock.calls.some((c) => /selectedTrackId.*not-yet-known/.test(String(c[0])))).toBe(
      true
    );
    expect(editor._trackControlStrings().mute).toBe('Stumm');

    // The setter works from then on.
    const seen: string[] = [];
    editor.addEventListener('daw-track-select', (e: CustomEvent) => seen.push(e.detail.trackId));
    const id = editor.tracks[0].trackId;
    editor.selectedTrackId = id;
    expect(editor.selectedTrackId).toBe(id);
    expect(seen).toEqual([id]);
    editor.remove();
    vi.unstubAllGlobals();
  });
});
