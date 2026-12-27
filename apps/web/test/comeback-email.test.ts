import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emailHtml, emailText, resendRequest } from '../../../supabase/functions/comeback-email/logic';
import { isUnsubscribePage, unsubscribeToken } from '../src/legal/unsubscribe';

const id = '0f0e0d0c-1111-4222-8333-444455556666';

describe('come-back email', () => {
  it('its unsubscribe link opens the unsubscribe page with a token the page accepts', () => {
    for (const body of [emailHtml(id), emailText(id)]) {
      const url = new URL(/https:\/\/armino4solar\.com\/unsubscribe[^"\s]*/.exec(body)![0]);
      expect(isUnsubscribePage(url.pathname)).toBe(true);
      expect(unsubscribeToken(url.search)).toBe(id);
    }
    expect(readFileSync(new URL('../public/_redirects', import.meta.url), 'utf8')).toMatch(/^\/unsubscribe\s+\/index\.html\s+200$/m);
  });
  it('a cut-off link is refused', () => {
    expect(unsubscribeToken('')).toBeNull();
    expect(unsubscribeToken('?t=0f0e0d0c-1111')).toBeNull();
  });
  it('goes to one person, with one-tap unsubscribe', () => {
    const b = JSON.parse(resendRequest('k', 'A <a@b.ph>', 'x@y.ph', id, `https://f.ph/?u=${id}`).body as string);
    expect(b.to).toEqual(['x@y.ph']);
    expect(b.headers['List-Unsubscribe']).toBe(`<https://f.ph/?u=${id}>`);
  });
});
