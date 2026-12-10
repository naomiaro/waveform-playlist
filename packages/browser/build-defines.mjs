import { readFileSync } from 'node:fs';
import { installSpecsDefine } from '../../scripts/build/install-specs.mjs';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const nextDocs = /-next\.\d+(?:\+[^ ]+)?$/.test(version) ? '/next' : '';

export const browserDefines = {
  ...installSpecsDefine('browser', ['@waveform-playlist/spectrogram']),
  __BROWSER_DOCS_BASE__: JSON.stringify(
    `https://naomiaro.github.io/waveform-playlist${nextDocs}/docs/react`
  ),
};
