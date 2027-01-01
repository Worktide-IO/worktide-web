import { describe, expect, it } from 'vitest';

import { capabilityFor, formatQuantity, parseQuantity } from './stock';

describe('parseQuantity', () => {
  it('accepts German and English decimals up to four places', () => {
    expect(parseQuantity('12,5')).toBe('12.5');
    expect(parseQuantity(' 3.2500 ')).toBe('3.2500');
    expect(parseQuantity('-0,5')).toBe('-0.5');
    expect(parseQuantity('1 000')).toBe('1000');
  });
  it('refuses what the journal cannot keep', () => {
    expect(parseQuantity('')).toBeNull();
    expect(parseQuantity('1,00001')).toBeNull();
    expect(parseQuantity('abc')).toBeNull();
    expect(parseQuantity('1,5,5')).toBeNull();
  });
});

describe('formatQuantity', () => {
  it('drops trailing zeros', () => {
    expect(formatQuantity('12.5000')).toBe('12,5');
    expect(formatQuantity('1000.0000')).toBe('1.000');
    expect(formatQuantity(null)).toBe('0');
  });
});

describe('capabilityFor', () => {
  it('keeps corrections for inventory.adjust', () => {
    expect(capabilityFor('adjustment')).toBe('inventory.adjust');
    expect(capabilityFor('receipt')).toBe('inventory.book');
    expect(capabilityFor('transfer')).toBe('inventory.book');
  });
});
