import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useTick } from './useActiveTimer';

// FloatingTimer and ActiveTimerWidget compute the elapsed time as
// `useTick() - startedAt`, so the hook must return a wall-clock timestamp,
// not a tick counter (a counter would pin every running clock at 0:00:00).
describe('useTick', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-01T10:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns the current time and advances with each tick', () => {
    const { result } = renderHook(() => useTick());
    expect(result.current).toBe(Date.parse('2027-01-01T10:00:00Z'));

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(result.current).toBe(Date.parse('2027-01-01T10:00:03Z'));
  });
});
