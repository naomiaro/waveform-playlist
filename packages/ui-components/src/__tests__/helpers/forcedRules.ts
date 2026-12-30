/** The selectors and declarations of the forced-colours rules for `el`'s classes. */
export function forcedRules(el: Element): { selector: string; declarations: string }[] {
  const css = [...document.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
  const out: { selector: string; declarations: string }[] = [];
  const media = /@media \(forced-colors: active\)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g;
  for (const [, body] of css.matchAll(media)) {
    for (const [, selector, declarations] of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const classes = [...selector.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
      if (classes.length > 0 && classes.every((c) => el.classList.contains(c))) {
        out.push({
          selector: selector.trim(),
          declarations: declarations
            .split(';')
            .map((d) => d.trim().replace(/\s*:\s*/, ': '))
            .filter(Boolean)
            .join('; '),
        });
      }
    }
  }
  return out;
}
