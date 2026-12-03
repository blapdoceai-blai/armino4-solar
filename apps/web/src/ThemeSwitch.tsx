import { useState } from 'react';
import { readTheme, saveTheme, THEME_CHOICES, type ThemeChoice } from './theme';

const LABEL: Record<ThemeChoice, string> = { light: '☀ Light', auto: 'Auto', dark: '☾ Dark' };
const TITLE: Record<ThemeChoice, string> = {
  light: 'Always light',
  auto: 'Follow this phone or computer setting',
  dark: 'Always dark',
};

/** Light / Auto / Dark switch. The choice is remembered on this device only. */
export function ThemeSwitch({ className = '' }: { className?: string }) {
  const [choice, setChoice] = useState<ThemeChoice>(readTheme);
  return (
    <div className={`seg theme-switch no-print ${className}`} role="group" aria-label="Colour mode">
      {THEME_CHOICES.map((c) => (
        <button
          key={c}
          type="button"
          aria-pressed={choice === c}
          title={TITLE[c]}
          onClick={() => {
            saveTheme(c);
            setChoice(c);
          }}
        >
          {LABEL[c]}
        </button>
      ))}
    </div>
  );
}
