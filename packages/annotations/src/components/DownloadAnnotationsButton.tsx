import React from 'react';
import styled from 'styled-components';
import {
  FOCUS_RING_WIDTH,
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  TOGGLE_FOCUS_RING_OFFSET,
  ignoreHeldEnter,
} from '@waveform-playlist/core';
import { useAnnotations } from '@waveform-playlist/browser';
import { defaultTheme, stopUnavailableClicks } from '@waveform-playlist/ui-components';
import { serializeAeneas } from '../parsers/aeneas';

/**
 * A colour at `share` per cent: how an unavailable button dims its text, fill
 * and border. Not `opacity`, which would fade the focus ring with them: an
 * `aria-disabled` button keeps focus, and its ring stays at full strength.
 */
const DIM_SHARE = 60;
const dimmed = (colour: string, share = DIM_SHARE) =>
  `color-mix(in srgb, ${colour} ${share}%, transparent)`;

const StyledButton = styled.button`
  padding: 0.5rem 1rem;
  background: ${(props) => props.theme?.surfaceColor || defaultTheme.surfaceColor};
  color: ${(props) => props.theme?.textColor || defaultTheme.textColor};
  border: 1px solid ${(props) => props.theme?.borderColor || defaultTheme.borderColor};
  border-radius: ${(props) => props.theme?.borderRadius || defaultTheme.borderRadius};
  cursor: pointer;
  font-family: ${(props) => props.theme?.fontFamily || 'inherit'};
  font-size: ${(props) => props.theme?.fontSize || defaultTheme.fontSize};
  font-weight: 500;
  transition: all 0.15s ease;

  &:hover:not(:disabled):not([aria-disabled='true']) {
    background: ${(props) => props.theme?.inputBackground || defaultTheme.inputBackground};
    border-color: ${(props) => props.theme?.textColorMuted || defaultTheme.textColorMuted};
  }

  &:focus-visible {
    outline: ${FOCUS_RING_WIDTH}px solid
      ${(props) => props.theme?.textColor || defaultTheme.textColor};
    outline-offset: ${TOGGLE_FOCUS_RING_OFFSET}px;
  }

  @media ${FORCED_COLORS_QUERY} {
    &:focus-visible {
      outline-color: ${FORCED_SYSTEM_COLORS.focusRing};
    }
  }

  &:disabled,
  &[aria-disabled='true'] {
    color: ${(props) => dimmed(props.theme?.textColor || defaultTheme.textColor)};
    background: ${(props) => dimmed(props.theme?.surfaceColor || defaultTheme.surfaceColor)};
    border-color: ${(props) => dimmed(props.theme?.borderColor || defaultTheme.borderColor)};
    cursor: not-allowed;
  }

  /* An app's content in an unavailable button (an icon, an image) is dimmed
     at the same share by an opacity of its own, which leaves the ring alone,
     in the full text colour so a child in currentColor is not dimmed twice;
     :where() gives the rule no specificity, so an app's own rule wins. */
  :where(&:disabled, &[aria-disabled='true']) > * {
    color: ${(props) => props.theme?.textColor || defaultTheme.textColor};
    opacity: ${DIM_SHARE / 100};
  }

  /* Forced colours replace the dimmed colours: GrayText, as a disabled
     native control is drawn. !important: an app's own colour would be forced
     to that of an available button. */
  @media ${FORCED_COLORS_QUERY} {
    &:disabled,
    &[aria-disabled='true'] {
      color: GrayText !important;
      border-color: GrayText !important;
    }

    /* GrayText is the dimming here: the children's opacity is lifted. */
    :where(&:disabled, &[aria-disabled='true']) > * {
      color: GrayText;
      opacity: 1;
    }
  }
`;

export interface DownloadAnnotationsButtonProps {
  /** Name of the downloaded file. Default: `annotations.json`. */
  filename?: string;
  /**
   * Makes the button unavailable (`aria-disabled="true"`), as it is when there
   * is nothing to download: it keeps focus, ignores a press, and its click
   * stops at the button (#726).
   */
  disabled?: boolean;
  className?: string;
  /** The label. Default: `Download JSON`. */
  children?: React.ReactNode;
  /**
   * The tooltip. Default: an English sentence, a different one when there is
   * nothing to download. Given, it is used in both cases.
   */
  title?: string;
}

/**
 * Downloads the provider's annotations as an array of Aeneas fragments.
 * Under either playlist provider. A held Enter downloads one file.
 */
export const DownloadAnnotationsButton: React.FC<DownloadAnnotationsButtonProps> = ({
  filename = 'annotations.json',
  disabled = false,
  className,
  children = 'Download JSON',
  title,
}) => {
  const { annotations } = useAnnotations();
  const handleDownload = () => {
    // Serialize annotations to Aeneas JSON format
    const jsonData = annotations.map((annotation) => serializeAeneas(annotation));
    const jsonString = JSON.stringify(jsonData, null, 2);

    // Create a blob and download link
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;

    // Trigger download
    document.body.appendChild(link);
    link.click();

    // Cleanup
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <StyledButton
      ref={stopUnavailableClicks}
      onClick={handleDownload}
      onKeyDown={ignoreHeldEnter}
      aria-disabled={disabled || annotations.length === 0 || undefined}
      className={className}
      title={
        title ??
        (annotations.length === 0
          ? 'No annotations to download'
          : 'Download the annotations as JSON')
      }
    >
      {children}
    </StyledButton>
  );
};
