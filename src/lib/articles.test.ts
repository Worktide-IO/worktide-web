import { describe, expect, it } from 'vitest';

import { isValidGtin, parseMoney } from './articles';

describe('isValidGtin', () => {
  it('checks the GS1 check digit', () => {
    expect(isValidGtin('4006381333931')).toBe(true);
    expect(isValidGtin('4006381 333931')).toBe(true);
    expect(isValidGtin('4006381333932')).toBe(false);
    expect(isValidGtin('96385074')).toBe(true);
    expect(isValidGtin('036000291452')).toBe(true);
    expect(isValidGtin('12345')).toBe(false);
  });
});

describe('parseMoney', () => {
  it('reads German and dotted amounts', () => {
    expect(parseMoney('12,50')).toBe(1250);
    expect(parseMoney('1.234,5')).toBe(123450);
    expect(parseMoney('19.9')).toBe(1990);
    expect(parseMoney('')).toBeNull();
    expect(parseMoney('abc')).toBeNaN();
  });
});
