/**
 * `import '@dawcore/components/beats-axis'` lets every `<daw-editor>` of the page draw
 * bars evenly (`timeline-axis="beats"`), before or after the package's main entry.
 */
import { beatsAxis } from '@waveform-playlist/core';
import { registerBeatsAxis } from './utils/beats-axis-registry';

registerBeatsAxis(beatsAxis);
