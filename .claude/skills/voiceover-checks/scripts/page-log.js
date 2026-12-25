// Runs in the page, before its own scripts. Reports each text that is written to a live region or
// an alert, through shadow roots, as window.voWrote(text).
(() => {
  const LIVE =
    '[aria-live="polite"], [aria-live="assertive"], [role="status"], [role="alert"], [role="log"]';
  const seen = new WeakSet();
  const textOf = (node) => (node.textContent ?? '').trim();
  const watchRegion = (region, isNew) => {
    if (seen.has(region)) return;
    seen.add(region);
    if (isNew && textOf(region)) window.voWrote(textOf(region));
    new MutationObserver((records) => {
      const added = records.flatMap((record) =>
        record.type === 'characterData' ? [record.target] : [...record.addedNodes]
      );
      added
        .map(textOf)
        .filter(Boolean)
        .forEach((text) => window.voWrote(text));
    }).observe(region, { childList: true, characterData: true, subtree: true });
  };
  const watchRoot = (root, isNew) => {
    root.querySelectorAll(LIVE).forEach((region) => watchRegion(region, isNew));
    root.querySelectorAll('*').forEach((element) => {
      if (element.shadowRoot && !seen.has(element.shadowRoot)) {
        seen.add(element.shadowRoot);
        watchRoot(element.shadowRoot, isNew);
        observe(element.shadowRoot);
      }
    });
  };
  const observe = (root) =>
    new MutationObserver(() => watchRoot(root, true)).observe(root, {
      childList: true,
      subtree: true,
    });
  /** Shadow roots attached to an element that is in the page already make no mutation: look again. */
  const LOOK_EVERY = 200;
  addEventListener('DOMContentLoaded', () => {
    watchRoot(document, false);
    observe(document);
    setInterval(() => watchRoot(document, true), LOOK_EVERY);
  });
  window.voFocus = () => {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    const name = active?.getAttribute('aria-label') || textOf(active ?? {}).slice(0, 40);
    return (document.hasFocus() ? '' : '(PAGE NOT FOCUSED) ') + active?.localName + ' ' + name;
  };
})();
