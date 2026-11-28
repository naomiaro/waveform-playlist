import 'styled-components';
import { WaveformTheme } from '@waveform-playlist/ui-components';

declare module 'styled-components' {
  export interface DefaultTheme extends WaveformTheme {}
}
