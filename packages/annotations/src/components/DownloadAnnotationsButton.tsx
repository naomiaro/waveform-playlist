import React from 'react';
import styled from 'styled-components';
import { useAnnotations } from '@waveform-playlist/browser';
import { defaultTheme, stopUnavailableClicks } from '@waveform-playlist/ui-components';
import { serializeAeneas } from '../parsers/aeneas';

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

  &:disabled,
  &[aria-disabled='true'] {
    opacity: 0.6;
    cursor: not-allowed;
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
 * Under either playlist provider.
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
