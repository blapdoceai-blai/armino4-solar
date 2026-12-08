// Light / Dark / Auto colour mode, remembered on this device (localStorage).
// Auto follows the phone or computer setting. Printouts and PDFs are always white (styles.css @media print).

export type ThemeChoice = 'auto' | 'light' | 'dark';

export const THEME_KEY = 'armino4-theme';
export const THEME_CHOICES: ThemeChoice[] = ['light', 'auto', 'dark'];

export function parseTheme(raw: string | null | undefined): ThemeChoice {
  return raw === 'light' || raw === 'dark' ? raw : 'auto';
}

/** The mode actually shown: Auto resolves to the device setting. */
export function resolveTheme(choice: ThemeChoice, deviceDark: boolean): 'light' | 'dark' {
  return choice === 'auto' ? (deviceDark ? 'dark' : 'light') : choice;
}

export function readTheme(): ThemeChoice {
  try {
    return parseTheme(localStorage.getItem(THEME_KEY));
  } catch {
    return 'auto';
  }
}

/** Sets data-theme on <html> ('auto' removes it so the CSS follows the device). */
export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === 'auto') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', choice);
}

export function saveTheme(choice: ThemeChoice): void {
  try {
    if (choice === 'auto') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {
    // Private mode or blocked storage: the choice still applies until the page is closed.
  }
  applyTheme(choice);
}

// Text size (8 Dec 2026, Billy: larger, clearer text for older eyes), remembered on this device.
export type TextSize = 'normal' | 'large' | 'xlarge';
export const TEXT_KEY = 'armino4-text';
export const TEXT_SIZES: TextSize[] = ['normal', 'large', 'xlarge'];

export function parseTextSize(raw: string | null | undefined): TextSize {
  return raw === 'normal' || raw === 'xlarge' ? raw : 'large';
}

export function readTextSize(): TextSize {
  try {
    return parseTextSize(localStorage.getItem(TEXT_KEY));
  } catch {
    return 'large';
  }
}

/** Sets data-text on <html>; styles.css scales the page for 'large' and 'xlarge'. */
export function saveTextSize(size: TextSize): void {
  try {
    localStorage.setItem(TEXT_KEY, size);
  } catch {
    // Blocked storage: applies until the page is closed.
  }
  document.documentElement.setAttribute('data-text', size);
}
