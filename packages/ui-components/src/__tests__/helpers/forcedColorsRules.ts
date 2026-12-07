/**
 * The declarations styled-components wrote for `el`'s classes inside
 * `@media (forced-colors: active)`, one string per rule, each declaration
 * written `property: value;` and joined by spaces. jsdom evaluates no media
 * query, so a test reads the rule the browser would apply in forced colours
 * from the injected style text.
 */
export function forcedColorsRules(el: Element): string[] {
  const css = [...document.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
  const rules: string[] = [];
  const media = /@media \(forced-colors: active\)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g;
  for (const [, body] of css.matchAll(media)) {
    for (const [, selector, declarations] of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const classes = [...selector.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
      if (classes.length > 0 && classes.every((c) => el.classList.contains(c))) {
        rules.push(normalize(declarations));
      }
    }
  }
  return rules;
}

/** `a:b;c: d` as `a: b; c: d;`. */
function normalize(declarations: string): string {
  return declarations
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => {
      const colon = d.indexOf(':');
      return `${d.slice(0, colon).trim()}: ${d.slice(colon + 1).trim()};`;
    })
    .join(' ');
}
