import 'styled-components';
import { WaveformTheme } from './ui/index';

declare module 'styled-components' {
  export interface DefaultTheme extends WaveformTheme {}
}
