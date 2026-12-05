import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { resetRateLimitStore } from '@/lib/rate-limit';

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  getUserSubscription: vi.fn(),
  checkoutSessionsCreate: vi.fn(),
  billingPortalSessionsCreate: vi.fn(),
}));

vi.mock('next-auth', () => ({
  default: vi.fn(),
  getServerSession: mocks.getServerSession,
}));

vi.mock('@/lib/subscription', async () => {
  const actual = await vi.importActual<typeof import('@/lib/subscription')>('@/lib/subscription');
  return {
    ...actual,
    getUserSubscription: mocks.getUserSubscription,
  };
});

vi.mock('@/lib/stripe', () => ({
  getStripeClient: () => ({
    checkout: { sessions: { create: mocks.checkoutSessionsCreate } },
    billingPortal: { sessions: { create: mocks.billingPortalSessionsCreate } },
  }),
}));

import { POST as checkoutPost } from '@/app/api/checkout/route';
import { POST as portalPost } from '@/app/api/stripe/portal/route';

describe('/api/checkout and /api/stripe/portal', () => {
  beforeEach(() => {
    resetRateLimitStore();
    vi.clearAllMocks();
    process.env.STRIPE_PRICE_ID = 'price_test_pro_monthly';
    process.env.NEXTAUTH_URL = 'http://localhost:3000';
  });

  it('rejects unauthenticated checkout requests with 401', async () => {
    mocks.getServerSession.mockResolvedValue(null);
    const req = new NextRequest('http://localhost:3000/api/checkout', { method: 'POST' });
    const res = await checkoutPost(req);
    expect(res.status).toBe(401);
  });

  it('returns 409 when user already has an active subscription', async () => {
    mocks.getServerSession.mockResolvedValue({ user: { id: 'user-pro', email: 'pro@test.com' } });
    mocks.getUserSubscription.mockResolvedValue({
      isActive: true,
      status: 'active',
      stripeCurrentPeriodEnd: new Date('2030-01-01T00:00:00Z'),
    });

    const req = new NextRequest('http://localhost:3000/api/checkout', { method: 'POST' });
    const res = await checkoutPost(req);
    expect(res.status).toBe(409);
  });

  it('creates checkout session reusing existing stripeCustomerId and configured priceId', async () => {
    mocks.getServerSession.mockResolvedValue({ user: { id: 'user-1', email: 'u1@test.com' } });
    mocks.getUserSubscription.mockResolvedValue({
      isActive: false,
      status: 'canceled',
      stripeCustomerId: 'cus_existing_1',
    });
    mocks.checkoutSessionsCreate.mockResolvedValue({
      url: 'https://checkout.stripe.com/c/pay/cs_test_123',
    });

    const req = new NextRequest('http://localhost:3000/api/checkout', {
      method: 'POST',
      headers: { Accept: 'application/json' },
    });
    const res = await checkoutPost(req);

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.url).toBe('https://checkout.stripe.com/c/pay/cs_test_123');
    expect(mocks.checkoutSessionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: 'cus_existing_1',
        line_items: [{ price: 'price_test_pro_monthly', quantity: 1 }],
        metadata: { userId: 'user-1' },
      })
    );
  });

  it('opens Stripe billing portal for existing customer', async () => {
    mocks.getServerSession.mockResolvedValue({ user: { id: 'user-pro' } });
    mocks.getUserSubscription.mockResolvedValue({
      stripeCustomerId: 'cus_pro_1',
    });
    mocks.billingPortalSessionsCreate.mockResolvedValue({
      url: 'https://billing.stripe.com/p/session/bps_test_123',
    });

    const req = new NextRequest('http://localhost:3000/api/stripe/portal', {
      method: 'POST',
      headers: { Accept: 'application/json' },
    });
    const res = await portalPost(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.url).toBe('https://billing.stripe.com/p/session/bps_test_123');
  });
});
