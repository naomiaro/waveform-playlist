import React from 'react';
import { BaseControlButton, stopUnavailableClicks } from '@waveform-playlist/ui-components';
import { useEditorControls, useZoom } from '../contexts/providerContexts';

/**
 * Unavailable (`aria-disabled="true"`) at the finest zoom or while `disabled`
 * is set: it keeps focus, ignores a press, and its click stops at the button
 * (#726).
 */
export const ZoomInButton: React.FC<{ className?: string; disabled?: boolean }> = ({
  className,
  disabled,
}) => {
  const { zoomIn } = useEditorControls();
  const { canZoomIn } = useZoom();

  return (
    <BaseControlButton
      ref={stopUnavailableClicks}
      onClick={zoomIn}
      aria-disabled={disabled || !canZoomIn || undefined}
      className={className}
    >
      Zoom In
    </BaseControlButton>
  );
};

/** Unavailable at the coarsest zoom or while `disabled` is set, as `ZoomInButton`. */
export const ZoomOutButton: React.FC<{ className?: string; disabled?: boolean }> = ({
  className,
  disabled,
}) => {
  const { zoomOut } = useEditorControls();
  const { canZoomOut } = useZoom();

  return (
    <BaseControlButton
      ref={stopUnavailableClicks}
      onClick={zoomOut}
      aria-disabled={disabled || !canZoomOut || undefined}
      className={className}
    >
      Zoom Out
    </BaseControlButton>
  );
};
