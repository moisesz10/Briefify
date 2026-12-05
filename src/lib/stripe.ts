import Stripe from 'stripe';
import { getRequiredEnv } from '@/lib/env';

let stripeInstance: Stripe | null = null;

export const STRIPE_API_VERSION = '2026-08-26.dahlia' as const;

export function getStripeClient(): Stripe {
  if (!stripeInstance) {
    stripeInstance = new Stripe(getRequiredEnv('STRIPE_SECRET_KEY'), {
      apiVersion: STRIPE_API_VERSION,
      typescript: true,
    });
  }
  return stripeInstance;
}

export function resetStripeClientForTesting(): void {
  stripeInstance = null;
}
