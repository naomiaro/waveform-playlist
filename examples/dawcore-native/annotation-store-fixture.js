// Module of annotation-store-fixture.html (an e2e fixture, not a demo; see the page).
import '@dawcore/components';

window.__parse = {
  definedWhileLoading: document.readyState === 'loading',
  markupAtDefine: document.getElementById('parsed') !== null,
  updates: [],
};
document.addEventListener(
  'daw-annotation-update',
  (e) => window.__parse.updates.push(e.detail.annotationId),
  true
);
window.__annotationStoreDefined?.();
