// A page whose panel is defined before its editor.
import { describe, expect, it, vi } from 'vitest';
import { clipControlsText } from '@waveform-playlist/core';
import '../elements/daw-clip-controls';

describe('<daw-clip-controls> before <daw-editor> is defined', () => {
  it('waits for it, without a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const panel = document.createElement('daw-clip-controls');
    panel.for = 'editor';
    const editor = document.createElement('daw-editor');
    editor.id = 'editor';
    document.body.append(editor, panel);
    await panel.updateComplete;
    const name = () => panel.shadowRoot?.getElementById('name')?.textContent;
    expect(name()).toBe('No clip selected');

    class LateEditor extends HTMLElement {
      _selectedClip = () => ({
        trackId: 't1',
        clipId: 'kick',
        name: 'Kick',
        start: 0,
        duration: 1,
        editable: true,
      });
      _clipControlsText = () => clipControlsText();
      _subscribeClipControls = () => () => {};
    }
    customElements.define('daw-editor', LateEditor);
    await vi.waitFor(() => expect(name()).toBe('Kick'));
    expect(warn).not.toHaveBeenCalled();
  });
});
