import { z } from 'zod';

const urlSchema = z.string().url();

export function getOptionalEnv(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

export function getRequiredEnv(name: string): string {
  const value = getOptionalEnv(name);
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function getAppUrl(): string {
  const raw = getOptionalEnv('NEXTAUTH_URL');
  if (!raw) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Missing required environment variable: NEXTAUTH_URL');
    }
    return 'http://localhost:3000';
  }
  const parsed = urlSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error('Invalid NEXTAUTH_URL environment variable');
  }
  return parsed.data.replace(/\/+$/, '');
}

export function getGeminiModel(): string {
  return getOptionalEnv('GEMINI_MODEL') ?? 'gemini-3.6-flash';
}

export function getStripePriceId(): string {
  return getRequiredEnv('STRIPE_PRICE_ID');
}

export function getStripeWebhookSecret(): string {
  return getRequiredEnv('STRIPE_WEBHOOK_SECRET');
}
