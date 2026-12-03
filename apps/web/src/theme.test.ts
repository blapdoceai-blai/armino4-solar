import { describe, expect, it } from 'vitest';
import { parseTheme, resolveTheme } from './theme';

describe('colour mode', () => {
  it('defaults to auto for missing or unknown values', () => {
    expect(parseTheme(null)).toBe('auto');
    expect(parseTheme('')).toBe('auto');
    expect(parseTheme('purple')).toBe('auto');
    expect(parseTheme('light')).toBe('light');
    expect(parseTheme('dark')).toBe('dark');
  });
  it('auto follows the device, light and dark ignore it', () => {
    expect(resolveTheme('auto', true)).toBe('dark');
    expect(resolveTheme('auto', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
});
