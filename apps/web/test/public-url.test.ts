import { describe, expect, it } from 'vitest';
import { publicOrigin } from '../src/cloud/public-url';

describe('publicOrigin', () => {
  it('uses the brand address on every live host', () => {
    expect(publicOrigin('https://armino4-solar.pages.dev')).toBe('https://armino4solar.com');
    expect(publicOrigin('https://www.armino4solar.com')).toBe('https://armino4solar.com');
    expect(publicOrigin('https://armino4solar.com')).toBe('https://armino4solar.com');
  });
  it('keeps previews and localhost on their own address', () => {
    expect(publicOrigin('https://fix-x.armino4-solar.pages.dev')).toBe('https://fix-x.armino4-solar.pages.dev');
    expect(publicOrigin('http://localhost:5173/')).toBe('http://localhost:5173');
  });
});
