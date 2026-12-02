// Module of editor-defined-late-fixture.html (an e2e fixture, not a demo; see the page).
const editor = document.getElementById('editor');

if (new URLSearchParams(location.search).has('together')) {
  // The common load: the package entry from a module script, after parsing.
  // It defines <daw-clip> and <daw-track> before <daw-editor>, in one task,
  // so the editor connects with its tracks upgraded and their deferred
  // connected events still to come.
  window.__late = { editorPlainAfterChildren: false, tracksDefinedFirst: false };
  const before = customElements.get('daw-editor');
  await import('@dawcore/components');
  window.__late.tracksDefinedFirst = before === undefined;
} else {
  // The data elements first, from the same source files the package entry
  // imports, so the entry below defines only what is left.
  await import('../../packages/dawcore/src/elements/daw-clip.ts');
  await import('../../packages/dawcore/src/elements/daw-track.ts');
  await import('../../packages/dawcore/src/elements/daw-annotation.ts');
  await import('../../packages/dawcore/src/elements/daw-annotation-track.ts');
  // The children's connected events are deferred by a task: let them go out
  // while the editor is still a plain element.
  await new Promise((resolve) => setTimeout(resolve, 50));
  window.__late = {
    editorPlainAfterChildren:
      customElements.get('daw-editor') === undefined &&
      customElements.get('daw-track') !== undefined &&
      typeof editor.play !== 'function',
  };
  await import('@dawcore/components');
}

const { NativePlayoutAdapter } = await import('@dawcore/transport');
editor.adapter = new NativePlayoutAdapter(new AudioContext({ sampleRate: 48000 }));
window.__late.ready = true;
