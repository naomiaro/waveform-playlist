/**
 * How far past the end of its source a clip's end in the source
 * (`offset + duration`) may run, in clip-time units: one sample at 44100 Hz
 * (282,240,000 / 44,100). Rounding stays inside it: a duration computed in
 * seconds as the source's length less the offset, or a start between two
 * units. Not exported from the package: `audioTrack` and `clipRunsPastSource`
 * share it.
 */
export const SOURCE_END_TOLERANCE_UNITS = 6400;
