import 'styled-components';
import { WaveformTheme } from './wfpl-theme';

declare module 'styled-components' {
  export interface DefaultTheme extends WaveformTheme {}
}
