/**
 * A link into the documentation for a runtime message (#894). A `next` build
 * links the next docs, whose API can differ from what the stable page
 * describes; a release links the stable docs.
 *
 * The site is written in at build time (`__DOCS_BASE__`, from
 * `scripts/build/docs-base.mjs` through `tsup.config.ts`; the website defines
 * its own channel's). Code compiled from source without that define (the React
 * examples alias this source) links the stable docs.
 *
 * Each package keeps its own copy of this reader on purpose: it must read the
 * define of the package that prints the message, and packages are versioned
 * apart (a copy in core would link the channel of core's version). The rule
 * itself is one, in `scripts/build/docs-base.mjs`.
 */
declare const __DOCS_BASE__: string | undefined;

const DOCS_BASE: string =
  typeof __DOCS_BASE__ === 'undefined'
    ? 'https://naomiaro.github.io/waveform-playlist'
    : __DOCS_BASE__;

/** `<site>/docs/<path>`, with `path` such as `react/upgrading`. */
export function docsUrl(path: string): string {
  return `${DOCS_BASE}/docs/${path}`;
}
