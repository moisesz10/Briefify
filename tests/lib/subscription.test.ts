import { describe, expect, it } from 'vitest';
import { isSubscriptionActive } from '@/lib/subscription';

describe('isSubscriptionActive', () => {
  const now = new Date('2026-12-05T12:00:00Z');

  it('returns false for null or undefined subscription', () => {
    expect(isSubscriptionActive(null, now)).toBe(false);
    expect(isSubscriptionActive(undefined, now)).toBe(false);
  });

  it('returns false when isActive is false', () => {
    expect(
      isSubscriptionActive(
        {
          isActive: false,
          status: 'active',
          stripeCurrentPeriodEnd: new Date('2027-01-01T00:00:00Z'),
        },
        now
      )
    ).toBe(false);
  });

  it('returns false when status is canceled, past_due, or unpaid', () => {
    for (const status of ['canceled', 'past_due', 'unpaid', 'incomplete_expired']) {
      expect(
        isSubscriptionActive(
          {
            isActive: true,
            status,
            stripeCurrentPeriodEnd: new Date('2027-01-01T00:00:00Z'),
          },
          now
        )
      ).toBe(false);
    }
  });

  it('returns false when stripeCurrentPeriodEnd is in the past', () => {
    expect(
      isSubscriptionActive(
        {
          isActive: true,
          status: 'active',
          stripeCurrentPeriodEnd: new Date('2026-12-05T11:59:59Z'),
        },
        now
      )
    ).toBe(false);
  });

  it('returns true when active and period end is in the future', () => {
    expect(
      isSubscriptionActive(
        {
          isActive: true,
          status: 'active',
          stripeCurrentPeriodEnd: new Date('2026-12-10T00:00:00Z'),
        },
        now
      )
    ).toBe(true);
  });

  it('returns true for trialing status with future period end', () => {
    expect(
      isSubscriptionActive(
        {
          isActive: true,
          status: 'trialing',
          stripeCurrentPeriodEnd: new Date('2026-12-10T00:00:00Z'),
        },
        now
      )
    ).toBe(true);
  });
});
