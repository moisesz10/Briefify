import { prisma } from '@/lib/prisma';

export interface SubscriptionLike {
  isActive: boolean;
  status?: string | null;
  stripeCurrentPeriodEnd?: Date | null;
}

const BLOCKED_STATUSES = new Set(['canceled', 'unpaid', 'past_due', 'incomplete_expired']);

export function isSubscriptionActive(
  subscription: SubscriptionLike | null | undefined,
  now: Date = new Date()
): boolean {
  if (!subscription || !subscription.isActive) {
    return false;
  }

  if (subscription.status && BLOCKED_STATUSES.has(subscription.status)) {
    return false;
  }

  if (
    subscription.stripeCurrentPeriodEnd &&
    subscription.stripeCurrentPeriodEnd.getTime() <= now.getTime()
  ) {
    return false;
  }

  return true;
}

export async function getUserSubscription(userId: string) {
  return prisma.subscription.findUnique({
    where: { userId },
  });
}
