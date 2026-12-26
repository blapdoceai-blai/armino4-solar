import { describe, expect, it } from 'vitest';
import { SUPPORT_PHONE, telLink } from '../src/support';

describe('support phone', () => {
  it('is an 11-digit PH mobile number and dials in +63 form', () => {
    expect(SUPPORT_PHONE.replace(/\D/g, '')).toBe('09923031369');
    expect(telLink(SUPPORT_PHONE)).toBe('tel:+639923031369');
  });
});
