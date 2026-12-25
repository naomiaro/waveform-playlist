import React, { useId, useState } from 'react';
import { isComposingKey, readableText } from '@waveform-playlist/core';
import styled from 'styled-components';
import { formatTime, parseTime, type TimeFormat } from '../utils/timeFormat';
import { BaseInput, ScreenReaderOnly } from '../styled/index';

export interface TimeInputProps {
  id: string;
  label: string;
  value: number; // Time in seconds
  format: TimeFormat;
  className?: string;
  /** Called with the seconds typed, on Enter and when the focus leaves the field. */
  onChange?: (value: number) => void;
  readOnly?: boolean;
  /**
   * Shown and spoken while the text is not a time. Default:
   * `Not a time. Write it like 00:01:23.500`, with the example in `format`.
   */
  notATime?: string;
}

/** The time of the example in the default message. */
const EXAMPLE_SECONDS = 83.5;

/** The message goes under the input: beside it, it would move what follows. */
const Field = styled.span`
  position: relative;
  display: inline-flex;
  flex-direction: column;
`;

/**
 * The space of the message, always as high as its text needs, so that nothing
 * moves when it appears: the focus leaves the field when a button is pressed,
 * and a button that moved away then would miss its click. Generated content,
 * not a hidden copy, which a search for the text would find. As wide as the
 * input, however long the text is.
 */
const MessageSpace = styled.span`
  display: grid;
  width: 0;
  min-width: 100%;
  font-family: ${(props) => props.theme.fontFamily};
  font-size: ${(props) => props.theme.fontSizeSmall};
  color: ${(props) => props.theme.textColor};
  overflow-wrap: anywhere;
  white-space: normal;

  &::before {
    content: attr(data-message);
    visibility: hidden;
  }

  &::before,
  & > * {
    grid-area: 1 / 1;
  }
`;

/** An edit in progress. */
interface Draft {
  readonly text: string;
  /** What it was typed in: `hh:mm:ss` text must not be read as seconds. */
  readonly format: TimeFormat;
  /** The value of the field when the text was refused as no time; `null` while it is typed. */
  readonly refusedAt: number | null;
}

/**
 * TimeInput - A styled input for time values with format support
 *
 * Uses BaseInput for consistent theming and shows `value` in `format`. Enter
 * and leaving the field hand over a typed time through `onChange`, and Escape
 * puts `value` back. `onChange` is not called while the text is the one shown,
 * so moving focus through the input never rounds the value; a time typed in
 * another form is set (`1.0` over a `1` that stands for 1.4). Text that
 * is not a time (`parseTime`) stays, marked invalid and with `notATime` under
 * the field, until it is changed or `value` is another one. In the clock
 * formats `1.5` and `1:30` are read as well as `00:01:30`.
 */
export const TimeInput: React.FC<TimeInputProps> = ({
  id,
  label,
  value,
  format,
  className,
  onChange,
  readOnly = false,
  notATime,
}) => {
  const messageId = useId();
  // Only an in-progress edit is state; otherwise the display is derived from the props.
  const [draft, setDraft] = useState<Draft | null>(null);
  // Text being typed outlasts a change of the value, as it is about to replace
  // it. Refused text was meant for the value it was typed over.
  const isOver =
    draft !== null &&
    (readOnly ||
      draft.format !== format ||
      (draft.refusedAt !== null && !Object.is(draft.refusedAt, value)));
  // Dropped, not only hidden: the old format or value can come back. React
  // starts this render again at once.
  if (isOver) setDraft(null);
  const shown = formatTime(value, format);
  const isRefused = draft !== null && draft.refusedAt !== null;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const text = e.target.value;
    setDraft(text === shown ? null : { text, format, refusedAt: null });
  };

  const handOver = () => {
    if (draft === null) return;
    const seconds = parseTime(draft.text, format);
    if (seconds === null) {
      setDraft({ ...draft, refusedAt: value });
      return;
    }
    // The display returns to the prop; the parent decides whether the time
    // becomes the new one.
    setDraft(null);
    if (seconds !== value) onChange?.(seconds);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // The Enter that confirms an input method's text is not the end of the edit (#1292).
    if (isComposingKey(e.nativeEvent)) return;
    if (e.key === 'Enter') {
      // The focus stays, and a form around the field is not submitted, also
      // when the field is read-only (there is no draft then).
      e.preventDefault();
      handOver();
    } else if (e.key === 'Escape' && draft !== null) {
      // The edit goes first; the next Escape is the page's (a dialog, Stop).
      e.preventDefault();
      setDraft(null);
    }
  };

  const message =
    readableText(notATime) ?? 'Not a time. Write it like ' + formatTime(EXAMPLE_SECONDS, format);

  return (
    <Field>
      <ScreenReaderOnly as="label" htmlFor={id}>
        {label}
      </ScreenReaderOnly>
      <BaseInput
        type="text"
        autoComplete="off"
        spellCheck={false}
        className={className}
        id={id}
        value={draft?.text ?? shown}
        onChange={handleChange}
        onBlur={handOver}
        onKeyDown={handleKeyDown}
        readOnly={readOnly}
        aria-invalid={isRefused || undefined}
        aria-describedby={isRefused ? messageId : undefined}
      />
      {/* A new alert each time: in Chrome, VoiceOver does not say a text its region
          had before, and its cursor stops at an empty one. */}
      <MessageSpace data-message={message}>
        {isRefused && (
          <span id={messageId} role="alert">
            {message}
          </span>
        )}
      </MessageSpace>
    </Field>
  );
};
