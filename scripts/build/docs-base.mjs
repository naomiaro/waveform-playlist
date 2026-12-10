// Where a package's runtime messages link the documentation (#894). The site
// has two builds: stable at /waveform-playlist/ (what npm `latest` ships) and
// next at /waveform-playlist/next/ (what npm `next` ships). A `next` package
// links the next docs, since its API can differ from what the stable page
// describes.
//
// The base is read at build time from the package's own version and handed to
// the bundler as a define (`__DOCS_BASE__`), like the install hints
// (install-specs.mjs): the publish workflow and the release by hand both build
// after the version step, so a `-next.N` tarball links the next docs. Node's
// own modules only, like scripts/release/.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const packagesDir = join(resolve(dirname(fileURLToPath(import.meta.url)), '../..'), 'packages');

/** The stable site; code compiled without the define links here. */
export const STABLE_DOCS_BASE = 'https://naomiaro.github.io/waveform-playlist';

/** The site of one channel of the docs: `stable` or `next`. */
export function docsBaseForChannel(channel) {
  if (channel === 'stable') return STABLE_DOCS_BASE;
  if (channel === 'next') return `${STABLE_DOCS_BASE}/next`;
  throw new Error(`docs-base: the channel must be stable or next (got "${channel}")`);
}

/**
 * The site a package of `version` links: next for a `-next.N` prerelease (what
 * changesets' pre mode writes on `dev`), stable for a release. Any other shape
 * fails the build, so a new kind of version is decided, not guessed.
 */
export function docsBaseFor(version) {
  if (/^\d+\.\d+\.\d+$/.test(version)) return docsBaseForChannel('stable');
  if (/^\d+\.\d+\.\d+-next\.\d+$/.test(version)) return docsBaseForChannel('next');
  throw new Error(
    `docs-base: "${version}" is neither a release (1.2.3) nor a next prerelease (1.2.3-next.4)`
  );
}

/** The bundler define for tsup and vitest of `packages/<dir>`: `{ __DOCS_BASE__: '"<url>"' }`. */
export function docsBaseDefine(dir) {
  const { version } = JSON.parse(readFileSync(join(packagesDir, dir, 'package.json'), 'utf8'));
  return { __DOCS_BASE__: JSON.stringify(docsBaseFor(version)) };
}
