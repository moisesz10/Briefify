import Stripe from 'stripe';
import { prisma } from '@/lib/prisma';
import { getStripeClient } from '@/lib/stripe';

export interface WebhookProcessResult {
  received: boolean;
  duplicate: boolean;
  stale?: boolean;
  eventType: string;
}

const ACTIVE_STATUSES = new Set<string>(['active', 'trialing']);

export function isStripeStatusActive(status: string): boolean {
  return ACTIVE_STATUSES.has(status);
}

export function extractSubscriptionPeriodEnd(subscription: Stripe.Subscription): Date | null {
  const itemPeriodEnd = subscription.items?.data?.[0]?.current_period_end;
  if (typeof itemPeriodEnd === 'number' && Number.isFinite(itemPeriodEnd)) {
    return new Date(itemPeriodEnd * 1000);
  }

  const legacyPeriodEnd = (subscription as unknown as { current_period_end?: number })
    .current_period_end;
  if (typeof legacyPeriodEnd === 'number' && Number.isFinite(legacyPeriodEnd)) {
    return new Date(legacyPeriodEnd * 1000);
  }

  return null;
}

export function extractInvoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const parentSub = invoice.parent?.subscription_details?.subscription;
  if (typeof parentSub === 'string' && parentSub) {
    return parentSub;
  }
  if (parentSub && typeof parentSub === 'object' && 'id' in parentSub && parentSub.id) {
    return parentSub.id;
  }

  const legacySub = (invoice as unknown as { subscription?: string | { id: string } | null })
    .subscription;
  if (typeof legacySub === 'string' && legacySub) {
    return legacySub;
  }
  if (legacySub && typeof legacySub === 'object' && 'id' in legacySub && legacySub.id) {
    return legacySub.id;
  }

  return null;
}

function getCustomerId(customer: string | Stripe.Customer | Stripe.DeletedCustomer): string {
  return typeof customer === 'string' ? customer : customer.id;
}

export async function processStripeWebhookEvent(
  event: Stripe.Event
): Promise<WebhookProcessResult> {
  const existingEvent = await prisma.stripeWebhookEvent.findUnique({
    where: { stripeEventId: event.id },
  });

  if (existingEvent) {
    return {
      received: true,
      duplicate: true,
      eventType: event.type,
    };
  }

  const stripe = getStripeClient();

  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.mode !== 'subscription' || !session.subscription) {
        await recordProcessedEvent(event);
        return { received: true, duplicate: false, eventType: event.type };
      }

      const subscriptionId =
        typeof session.subscription === 'string'
          ? session.subscription
          : session.subscription.id;
      const subscription = await stripe.subscriptions.retrieve(subscriptionId);
      const userId = session.metadata?.userId || subscription.metadata?.userId;

      if (!userId) {
        throw new Error('Webhook Error: No userId in metadata');
      }

      const stale = await syncSubscriptionForUser({
        userId,
        subscription,
        event,
      });

      return { received: true, duplicate: false, stale, eventType: event.type };
    }

    case 'invoice.payment_succeeded': {
      const invoice = event.data.object as Stripe.Invoice;
      const subscriptionId = extractInvoiceSubscriptionId(invoice);

      if (!subscriptionId) {
        await recordProcessedEvent(event);
        return { received: true, duplicate: false, eventType: event.type };
      }

      const subscription = await stripe.subscriptions.retrieve(subscriptionId);
      const stale = await syncSubscriptionByStripeId({
        subscription,
        event,
      });

      return { received: true, duplicate: false, stale, eventType: event.type };
    }

    case 'invoice.payment_failed': {
      const invoice = event.data.object as Stripe.Invoice;
      const subscriptionId = extractInvoiceSubscriptionId(invoice);

      if (!subscriptionId) {
        await recordProcessedEvent(event);
        return { received: true, duplicate: false, eventType: event.type };
      }

      const stale = await updateSubscriptionStatusByStripeId({
        stripeSubscriptionId: subscriptionId,
        status: 'past_due',
        isActive: false,
        event,
      });

      return { received: true, duplicate: false, stale, eventType: event.type };
    }

    case 'customer.subscription.updated': {
      const subscription = event.data.object as Stripe.Subscription;
      const stale = await syncSubscriptionByStripeId({
        subscription,
        event,
      });

      return { received: true, duplicate: false, stale, eventType: event.type };
    }

    case 'customer.subscription.deleted': {
      const subscription = event.data.object as Stripe.Subscription;
      const stale = await updateSubscriptionStatusByStripeId({
        stripeSubscriptionId: subscription.id,
        status: 'canceled',
        isActive: false,
        cancelAtPeriodEnd: false,
        event,
      });

      return { received: true, duplicate: false, stale, eventType: event.type };
    }

    default: {
      await recordProcessedEvent(event);
      return { received: true, duplicate: false, eventType: event.type };
    }
  }
}

async function recordProcessedEvent(event: Stripe.Event): Promise<void> {
  await prisma.stripeWebhookEvent.create({
    data: {
      stripeEventId: event.id,
      type: event.type,
      eventCreated: event.created,
    },
  });
}

async function syncSubscriptionForUser({
  userId,
  subscription,
  event,
}: {
  userId: string;
  subscription: Stripe.Subscription;
  event: Stripe.Event;
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.subscription.findUnique({
      where: { userId },
      select: { lastStripeEventCreated: true },
    });

    const isStale =
      existing?.lastStripeEventCreated != null &&
      event.created < existing.lastStripeEventCreated;

    if (!isStale) {
      const periodEnd = extractSubscriptionPeriodEnd(subscription);
      const priceId = subscription.items?.data?.[0]?.price?.id ?? null;
      const customerId = getCustomerId(subscription.customer);
      const status = subscription.status;

      await tx.subscription.upsert({
        where: { userId },
        create: {
          userId,
          stripeSubscriptionId: subscription.id,
          stripeCustomerId: customerId,
          stripePriceId: priceId,
          stripeCurrentPeriodEnd: periodEnd,
          status,
          cancelAtPeriodEnd: subscription.cancel_at_period_end,
          isActive: isStripeStatusActive(status),
          lastStripeEventCreated: event.created,
        },
        update: {
          stripeSubscriptionId: subscription.id,
          stripeCustomerId: customerId,
          stripePriceId: priceId,
          stripeCurrentPeriodEnd: periodEnd,
          status,
          cancelAtPeriodEnd: subscription.cancel_at_period_end,
          isActive: isStripeStatusActive(status),
          lastStripeEventCreated: event.created,
        },
      });
    }

    await tx.stripeWebhookEvent.create({
      data: {
        stripeEventId: event.id,
        type: event.type,
        eventCreated: event.created,
      },
    });

    return isStale;
  });
}

async function syncSubscriptionByStripeId({
  subscription,
  event,
}: {
  subscription: Stripe.Subscription;
  event: Stripe.Event;
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const existingBySub = await tx.subscription.findUnique({
      where: { stripeSubscriptionId: subscription.id },
      select: { userId: true, lastStripeEventCreated: true },
    });

    const userId = existingBySub?.userId || subscription.metadata?.userId;

    if (!userId) {
      await tx.stripeWebhookEvent.create({
        data: {
          stripeEventId: event.id,
          type: event.type,
          eventCreated: event.created,
        },
      });
      return false;
    }

    const existing =
      existingBySub ??
      (await tx.subscription.findUnique({
        where: { userId },
        select: { userId: true, lastStripeEventCreated: true },
      }));

    const isStale =
      existing?.lastStripeEventCreated != null &&
      event.created < existing.lastStripeEventCreated;

    if (!isStale) {
      const periodEnd = extractSubscriptionPeriodEnd(subscription);
      const priceId = subscription.items?.data?.[0]?.price?.id ?? null;
      const customerId = getCustomerId(subscription.customer);
      const status = subscription.status;

      await tx.subscription.upsert({
        where: { userId },
        create: {
          userId,
          stripeSubscriptionId: subscription.id,
          stripeCustomerId: customerId,
          stripePriceId: priceId,
          stripeCurrentPeriodEnd: periodEnd,
          status,
          cancelAtPeriodEnd: subscription.cancel_at_period_end,
          isActive: isStripeStatusActive(status),
          lastStripeEventCreated: event.created,
        },
        update: {
          stripeSubscriptionId: subscription.id,
          stripeCustomerId: customerId,
          stripePriceId: priceId,
          stripeCurrentPeriodEnd: periodEnd,
          status,
          cancelAtPeriodEnd: subscription.cancel_at_period_end,
          isActive: isStripeStatusActive(status),
          lastStripeEventCreated: event.created,
        },
      });
    }

    await tx.stripeWebhookEvent.create({
      data: {
        stripeEventId: event.id,
        type: event.type,
        eventCreated: event.created,
      },
    });

    return isStale;
  });
}

async function updateSubscriptionStatusByStripeId({
  stripeSubscriptionId,
  status,
  isActive,
  cancelAtPeriodEnd,
  event,
}: {
  stripeSubscriptionId: string;
  status: string;
  isActive: boolean;
  cancelAtPeriodEnd?: boolean;
  event: Stripe.Event;
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.subscription.findUnique({
      where: { stripeSubscriptionId },
      select: { id: true, lastStripeEventCreated: true },
    });

    const isStale =
      existing?.lastStripeEventCreated != null &&
      event.created < existing.lastStripeEventCreated;

    if (existing && !isStale) {
      await tx.subscription.update({
        where: { stripeSubscriptionId },
        data: {
          status,
          isActive,
          ...(cancelAtPeriodEnd !== undefined ? { cancelAtPeriodEnd } : {}),
          lastStripeEventCreated: event.created,
        },
      });
    }

    await tx.stripeWebhookEvent.create({
      data: {
        stripeEventId: event.id,
        type: event.type,
        eventCreated: event.created,
      },
    });

    return isStale;
  });
}
