/** How many frames the worker computes before it looks whether to stop. */
export const FRAMES_PER_YIELD = 2000;

/** How many FFTs the worker keeps; a new one takes the place of the oldest. */
export const MAX_CACHED_FFTS = 16;
