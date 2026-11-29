import { describe, expect, it } from 'vitest';
import { cleanSetting } from '../src/cloud/supabase';

describe('cleanSetting', () => {
  it('drops invisible characters picked up when pasting a key', () => {
    expect(cleanSetting('﻿eyJhbG​ci.OiJ-I_UzI1  \r\n')).toBe('eyJhbGci.OiJ-I_UzI1');
    expect(cleanSetting('“https://abc.supabase.co”')).toBe('https://abc.supabase.co');
  });
  it('treats a blank setting as missing', () => {
    expect(cleanSetting(' ​ ')).toBeUndefined();
    expect(cleanSetting(undefined)).toBeUndefined();
  });
});
