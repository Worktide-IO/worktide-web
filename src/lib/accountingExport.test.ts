import { describe, expect, it } from 'vitest';

import { lastMonth } from './accountingExport';

describe('lastMonth', () => {
  it('is the previous calendar month', () => {
    expect(lastMonth(new Date(2027, 0, 1))).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(lastMonth(new Date(2027, 2, 31))).toEqual({ from: '2027-02-01', to: '2027-02-28' });
  });
});
