declare const __BROWSER_DOCS_BASE__: string | undefined;

const docsBase =
  typeof __BROWSER_DOCS_BASE__ === 'undefined'
    ? 'https://naomiaro.github.io/waveform-playlist/docs/react'
    : __BROWSER_DOCS_BASE__;

export function browserDocsUrl(path: string): string {
  return `${docsBase}/${path}`;
}
