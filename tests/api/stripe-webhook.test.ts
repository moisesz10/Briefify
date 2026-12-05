import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import Stripe from 'stripe';

const WEBHOOK_SECRET = 'whsec_test_secret_1234567890';

const mocks = vi.hoisted(() => ({
  subscriptionsRetrieve: vi.fn(),
  stripeWebhookEventFindUnique: vi.fn(),
  stripeWebhookEventCreate: vi.fn(),
  subscriptionFindUnique: vi.fn(),
  subscriptionUpsert: vi.fn(),
  subscriptionUpdate: vi.fn(),
}));

vi.mock('@/lib/prisma', () => {
  const tx = {
    subscription: {
      findUnique: mocks.subscriptionFindUnique,
      upsert: mocks.subscriptionUpsert,
      update: mocks.subscriptionUpdate,
    },
    stripeWebhookEvent: {
      create: mocks.stripeWebhookEventCreate,
    },
  };
  return {
    prisma: {
      stripeWebhookEvent: {
        findUnique: mocks.stripeWebhookEventFindUnique,
        create: mocks.stripeWebhookEventCreate,
      },
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    },
  };
});

vi.mock('@/lib/stripe', () => {
  const realStripe = new Stripe('sk_test_mock_key', {
    apiVersion: '2026-08-26.dahlia',
  });
  realStripe.subscriptions.retrieve = mocks.subscriptionsRetrieve;
  return {
    getStripeClient: () => realStripe,
  };
});

import { POST as webhookPost } from '@/app/api/stripe/webhook/route';

const testStripe = new Stripe('sk_test_mock_key', {
  apiVersion: '2026-08-26.dahlia',
});

function buildSignedWebhookRequest(eventPayload: Record<string, unknown>) {
  const payload = JSON.stringify(eventPayload);
  const signature = testStripe.webhooks.generateTestHeaderString({
    payload,
    secret: WEBHOOK_SECRET,
  });

  return new NextRequest('http://localhost:3000/api/stripe/webhook', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'stripe-signature': signature,
    },
    body: payload,
  });
}

describe('/api/stripe/webhook security, idempotency, and lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    mocks.stripeWebhookEventFindUnique.mockResolvedValue(null);
  });

  it('rejects requests without stripe-signature header with 400', async () => {
    const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
      method: 'POST',
      body: '{}',
    });
    const res = await webhookPost(req);
    expect(res.status).toBe(400);
  });

  it('rejects requests with invalid cryptographic signature with 400', async () => {
    const req = new NextRequest('http://localhost:3000/api/stripe/webhook', {
      method: 'POST',
      headers: { 'stripe-signature': 't=123,v1=invalid_signature' },
      body: '{"id":"evt_invalid"}',
    });
    const res = await webhookPost(req);
    expect(res.status).toBe(400);
  });

  it('handles checkout.session.completed and extracts item current_period_end', async () => {
    const periodEndUnix = 1_900_000_000;
    mocks.subscriptionFindUnique.mockResolvedValue(null);
    mocks.subscriptionsRetrieve.mockResolvedValue({
      id: 'sub_123',
      customer: 'cus_123',
      status: 'active',
      cancel_at_period_end: false,
      metadata: { userId: 'user-1' },
      items: {
        data: [{ price: { id: 'price_pro' }, current_period_end: periodEndUnix }],
      },
    });

    const req = buildSignedWebhookRequest({
      id: 'evt_checkout_1',
      type: 'checkout.session.completed',
      created: 1_800_000_000,
      data: {
        object: {
          mode: 'subscription',
          subscription: 'sub_123',
          metadata: { userId: 'user-1' },
        },
      },
    });

    const res = await webhookPost(req);
    expect(res.status).toBe(200);
    expect(mocks.subscriptionUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1' },
        create: expect.objectContaining({
          stripeSubscriptionId: 'sub_123',
          stripeCustomerId: 'cus_123',
          stripePriceId: 'price_pro',
          stripeCurrentPeriodEnd: new Date(periodEndUnix * 1000),
          status: 'active',
          isActive: true,
        }),
      })
    );
    expect(mocks.stripeWebhookEventCreate).toHaveBeenCalledWith({
      data: {
        stripeEventId: 'evt_checkout_1',
        type: 'checkout.session.completed',
        eventCreated: 1_800_000_000,
      },
    });
  });

  it('skips duplicate events idempotently', async () => {
    mocks.stripeWebhookEventFindUnique.mockResolvedValue({
      id: 'row-1',
      stripeEventId: 'evt_dup_1',
    });

    const req = buildSignedWebhookRequest({
      id: 'evt_dup_1',
      type: 'checkout.session.completed',
      created: 1_800_000_000,
      data: { object: {} },
    });

    const res = await webhookPost(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.duplicate).toBe(true);
    expect(mocks.subscriptionUpsert).not.toHaveBeenCalled();
  });

  it('ignores out-of-order older events without overwriting newer state', async () => {
    mocks.subscriptionFindUnique.mockResolvedValue({
      userId: 'user-1',
      lastStripeEventCreated: 1_800_000_500,
    });
    mocks.subscriptionsRetrieve.mockResolvedValue({
      id: 'sub_123',
      customer: 'cus_123',
      status: 'active',
      cancel_at_period_end: false,
      metadata: { userId: 'user-1' },
      items: {
        data: [{ price: { id: 'price_pro' }, current_period_end: 1_900_000_000 }],
      },
    });

    const req = buildSignedWebhookRequest({
      id: 'evt_stale_1',
      type: 'customer.subscription.updated',
      created: 1_800_000_100, // older than 1_800_000_500
      data: {
        object: {
          id: 'sub_123',
          customer: 'cus_123',
          status: 'past_due',
          cancel_at_period_end: false,
          metadata: { userId: 'user-1' },
          items: { data: [{ price: { id: 'price_pro' }, current_period_end: 1_900_000_000 }] },
        },
      },
    });

    const res = await webhookPost(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.stale).toBe(true);
    expect(mocks.subscriptionUpsert).not.toHaveBeenCalled();
    expect(mocks.stripeWebhookEventCreate).toHaveBeenCalled();
  });

  it('handles invoice.payment_succeeded using parent.subscription_details.subscription', async () => {
    mocks.subscriptionFindUnique.mockResolvedValue({
      userId: 'user-1',
      lastStripeEventCreated: 1_800_000_000,
    });
    mocks.subscriptionsRetrieve.mockResolvedValue({
      id: 'sub_123',
      customer: 'cus_123',
      status: 'active',
      cancel_at_period_end: false,
      metadata: { userId: 'user-1' },
      items: {
        data: [{ price: { id: 'price_pro_v2' }, current_period_end: 1_950_000_000 }],
      },
    });

    const req = buildSignedWebhookRequest({
      id: 'evt_inv_ok_1',
      type: 'invoice.payment_succeeded',
      created: 1_800_000_200,
      data: {
        object: {
          id: 'in_123',
          parent: {
            type: 'subscription_details',
            subscription_details: {
              subscription: 'sub_123',
            },
          },
        },
      },
    });

    const res = await webhookPost(req);
    expect(res.status).toBe(200);
    expect(mocks.subscriptionUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          stripePriceId: 'price_pro_v2',
          isActive: true,
        }),
      })
    );
  });

  it('deactivates subscription on invoice.payment_failed and customer.subscription.deleted', async () => {
    mocks.subscriptionFindUnique.mockResolvedValue({
      id: 'sub_row_1',
      lastStripeEventCreated: 1_800_000_000,
    });

    const failReq = buildSignedWebhookRequest({
      id: 'evt_inv_fail_1',
      type: 'invoice.payment_failed',
      created: 1_800_000_300,
      data: {
        object: {
          id: 'in_fail',
          parent: {
            subscription_details: { subscription: 'sub_123' },
          },
        },
      },
    });
    const failRes = await webhookPost(failReq);
    expect(failRes.status).toBe(200);
    expect(mocks.subscriptionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { stripeSubscriptionId: 'sub_123' },
        data: expect.objectContaining({ status: 'past_due', isActive: false }),
      })
    );

    const deleteReq = buildSignedWebhookRequest({
      id: 'evt_sub_del_1',
      type: 'customer.subscription.deleted',
      created: 1_800_000_400,
      data: {
        object: { id: 'sub_123' },
      },
    });
    const deleteRes = await webhookPost(deleteReq);
    expect(deleteRes.status).toBe(200);
    expect(mocks.subscriptionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { stripeSubscriptionId: 'sub_123' },
        data: expect.objectContaining({ status: 'canceled', isActive: false }),
      })
    );
  });
});
