// Module of editor-defined-late-fixture.html (an e2e fixture, not a demo; see the page).
const editor = document.getElementById('editor');
const params = new URLSearchParams(location.search);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

window.__clipErrors = [];
editor.addEventListener('daw-clip-error', (e) => window.__clipErrors.push(String(e.detail?.error)));

// The order the elements are defined in, recorded for the spec's premise.
const definedOrder = [];
const define = customElements.define.bind(customElements);
customElements.define = (name, ...rest) => {
  definedOrder.push(name);
  return define(name, ...rest);
};
const definedBefore = (a, b) =>
  definedOrder.includes(a) && definedOrder.indexOf(a) < definedOrder.indexOf(b);

async function setAdapter() {
  const { NativePlayoutAdapter } = await import('@dawcore/transport');
  editor.adapter = new NativePlayoutAdapter(new AudioContext({ sampleRate: 48000 }));
}

// The data elements are imported from the same source files the package
// entry imports, so the entry defines only what is left. Literal specifiers:
// Vite rewrites only those (a computed one resolved outside the example).
if (params.has('together')) {
  // The common load: the package entry from a module script, after parsing.
  // It defines <daw-audio-clip> and <daw-track> before <daw-editor>, in one task,
  // so the editor connects with its tracks upgraded and their deferred
  // connected events still to come.
  window.__late = { editorPlainAfterChildren: false, tracksDefinedFirst: false };
  await import('@dawcore/components');
  window.__late.tracksDefinedFirst =
    definedBefore('daw-audio-clip', 'daw-editor') && definedBefore('daw-track', 'daw-editor');
  await setAdapter();
} else if (params.has('clip-late')) {
  // Everything but <daw-audio-clip>: the track enters with its <daw-audio-clip>
  // children still plain elements; <daw-audio-clip> is defined afterwards.
  await import('../../packages/dawcore/src/elements/daw-track.ts');
  await import('../../packages/dawcore/src/elements/daw-annotation.ts');
  await import('../../packages/dawcore/src/elements/daw-annotation-track.ts');
  await import('../../packages/dawcore/src/elements/daw-editor.ts');
  await setAdapter();
  while (!editor.engine?.getState().tracks.length) await sleep(20);
  window.__late = {
    editorPlainAfterChildren: false,
    trackEnteredBeforeClips:
      customElements.get('daw-audio-clip') === undefined &&
      editor.engine.getState().tracks[0].clips.length === 0,
  };
  await import('@dawcore/components');
} else {
  // The data elements first; their connected events are deferred by a
  // task: let them go out while the editor is still a plain element.
  await import('../../packages/dawcore/src/elements/daw-audio-clip.ts');
  await import('../../packages/dawcore/src/elements/daw-track.ts');
  await import('../../packages/dawcore/src/elements/daw-annotation.ts');
  await import('../../packages/dawcore/src/elements/daw-annotation-track.ts');
  await sleep(50);
  window.__late = {
    editorPlainAfterChildren:
      customElements.get('daw-editor') === undefined &&
      customElements.get('daw-track') !== undefined &&
      typeof editor.play !== 'function',
  };
  await import('@dawcore/components');
  await setAdapter();
}

delete customElements.define;
window.__late.ready = true;
