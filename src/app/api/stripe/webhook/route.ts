import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { getStripeClient } from '@/lib/stripe';
import { getStripeWebhookSecret } from '@/lib/env';
import { processStripeWebhookEvent } from '@/lib/stripe-webhook';

export async function POST(req: NextRequest) {
  const signature = req.headers.get('stripe-signature');
  if (!signature) {
    return NextResponse.json({ error: 'Missing stripe-signature header' }, { status: 400 });
  }

  let webhookSecret: string;
  try {
    webhookSecret = getStripeWebhookSecret();
  } catch (error) {
    console.error('Stripe webhook configuration error:', error);
    return NextResponse.json({ error: 'Webhook configuration error' }, { status: 500 });
  }

  const body = await req.text();
  let event: Stripe.Event;

  try {
    const stripe = getStripeClient();
    event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Invalid signature';
    return NextResponse.json({ error: `Webhook Error: ${msg}` }, { status: 400 });
  }

  try {
    const result = await processStripeWebhookEvent(event);
    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    console.error('Stripe webhook processing failed:', error);
    const msg = error instanceof Error ? error.message : 'Webhook processing failed';
    if (msg.includes('No userId in metadata')) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    return NextResponse.json({ error: 'Internal webhook processing error' }, { status: 500 });
  }
}
