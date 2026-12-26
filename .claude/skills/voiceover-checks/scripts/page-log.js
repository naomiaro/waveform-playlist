// Runs in the page, before its own scripts. Reports what is written to a live region or an alert,
// through shadow roots, as window.voWrote(text). As ARIA has it, an atomic region (a status, an
// alert) is reported whole at each change, another one by what was added. Not seen: text in a shadow
// root inside a live region. Reported twice: an alert that arrives inside another added element.
(() => {
  const LIVE =
    '[aria-live="polite"], [aria-live="assertive"], [role="status"], [role="alert"], [role="log"], output';
  const seen = new WeakSet();
  const textOf = (node) =>
    node.nodeType === Node.COMMENT_NODE ? '' : (node.textContent ?? '').trim();
  const isAtomic = (region) =>
    region.hasAttribute('aria-atomic')
      ? region.getAttribute('aria-atomic') === 'true'
      : region.matches('[role="status"], [role="alert"], output');
  const report = (texts) => texts.filter(Boolean).forEach((text) => window.voWrote(text));
  const regionOf = (node) => (node instanceof Element ? node : node.parentElement)?.closest(LIVE);
  const watchRegion = (region, isNew) => {
    if (seen.has(region)) return;
    seen.add(region);
    if (isNew) report([textOf(region)]);
    new MutationObserver((records) => {
      const added = records
        .filter((record) => regionOf(record.target) === region)
        .flatMap((record) =>
          record.type === 'characterData' ? [record.target] : [...record.addedNodes]
        )
        .filter((node) => node.isConnected && textOf(node));
      if (!added.length) return;
      const isInside = (node) => added.some((other) => other !== node && other.contains(node));
      const isRegion = (node) => node instanceof Element && node.matches(LIVE);
      const pieces = [...new Set(added)].filter((node) => !isInside(node) && !isRegion(node));
      report(isAtomic(region) ? [textOf(region)] : pieces.map(textOf));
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
