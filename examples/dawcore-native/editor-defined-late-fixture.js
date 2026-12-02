// Module of editor-defined-late-fixture.html (an e2e fixture, not a demo; see the page).
const editor = document.getElementById('editor');

// The order the elements are defined in, recorded for the spec's premise.
const definedOrder = [];
const define = customElements.define.bind(customElements);
customElements.define = (name, ...rest) => {
  definedOrder.push(name);
  return define(name, ...rest);
};
const definedBefore = (a, b) =>
  definedOrder.includes(a) && definedOrder.indexOf(a) < definedOrder.indexOf(b);

if (new URLSearchParams(location.search).has('together')) {
  // The common load: the package entry from a module script, after parsing.
  // It defines <daw-clip> and <daw-track> before <daw-editor>, in one task,
  // so the editor connects with its tracks upgraded and their deferred
  // connected events still to come.
  window.__late = { editorPlainAfterChildren: false, tracksDefinedFirst: false };
  await import('@dawcore/components');
  window.__late.tracksDefinedFirst =
    definedBefore('daw-clip', 'daw-editor') && definedBefore('daw-track', 'daw-editor');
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

customElements.define = define;
const { NativePlayoutAdapter } = await import('@dawcore/transport');
editor.adapter = new NativePlayoutAdapter(new AudioContext({ sampleRate: 48000 }));
window.__late.ready = true;
