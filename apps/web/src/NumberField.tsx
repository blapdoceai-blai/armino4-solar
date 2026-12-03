import { useEffect, useState, type InputHTMLAttributes } from 'react';
import { formatDraft, parseDraft, shouldResync, type DraftRules } from './number-draft';

type Props = DraftRules &
  Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max'> & {
    value: number;
    onChange: (v: number) => void;
  };

/**
 * A number box people can clear and retype, on a phone too. It keeps its own text while focused and
 * passes on only allowed numbers; leaving the box with an empty or invalid entry puts the saved value back.
 */
export function NumberField({ value, onChange, min, max, integer, onBlur, onFocus, ...rest }: Props) {
  const rules: DraftRules = { min, max, integer };
  const [text, setText] = useState(() => formatDraft(value));

  useEffect(() => {
    // A value changed elsewhere (Reload, site survey, reset) replaces the text; one typed here does not.
    if (shouldResync(text, value, rules)) setText(formatDraft(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <input
      type="text"
      inputMode={integer ? 'numeric' : 'decimal'}
      {...rest}
      value={text}
      onFocus={onFocus}
      onChange={(e) => {
        setText(e.target.value);
        const v = parseDraft(e.target.value, rules);
        if (v !== null && v !== value) onChange(v);
      }}
      onBlur={(e) => {
        setText(formatDraft(value));
        onBlur?.(e);
      }}
    />
  );
}
