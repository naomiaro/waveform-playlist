import { useCallback, useEffect, useRef } from 'react';

export interface AnimationFrameLoopControls {
  /**
   * The frame that is requested, or that runs now; null while the loop is
   * stopped. A loop that runs an app's code in its frame (`runFrameCallbacks`)
   * reads it before and after: another value means that the code stopped the
   * loop (a pause, a stop) or started it again (a play, a seek, a selection), and the frame
   * ends there, without a request for the next one.
   */
  animationFrameRef: React.MutableRefObject<number | null>;
  startAnimationFrameLoop: (callback: () => void) => void;
  stopAnimationFrameLoop: () => void;
}

/**
 * Shared RAF loop controller used by playlist providers.
 * Always guarantees a single in-flight animation frame.
 */
export const useAnimationFrameLoop = (): AnimationFrameLoopControls => {
  const animationFrameRef = useRef<number | null>(null);

  const stopAnimationFrameLoop = useCallback(() => {
    if (animationFrameRef.current !== null) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
  }, []);

  const startAnimationFrameLoop = useCallback(
    (callback: () => void) => {
      stopAnimationFrameLoop();
      animationFrameRef.current = requestAnimationFrame(callback);
    },
    [stopAnimationFrameLoop]
  );

  useEffect(() => {
    return () => {
      stopAnimationFrameLoop();
    };
  }, [stopAnimationFrameLoop]);

  return {
    animationFrameRef,
    startAnimationFrameLoop,
    stopAnimationFrameLoop,
  };
};
