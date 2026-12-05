import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getStripeClient } from '@/lib/stripe';
import { getAppUrl, getStripePriceId } from '@/lib/env';
import { getUserSubscription, isSubscriptionActive } from '@/lib/subscription';
import { checkRateLimitAsync } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
  }

  const rateLimit = await checkRateLimitAsync(`checkout:${session.user.id}`, {
    limit: 5,
    windowMs: 60_000,
  });
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: 'Muitas tentativas. Aguarde um momento.' },
      { status: 429, headers: { 'Retry-After': String(rateLimit.retryAfterSeconds) } }
    );
  }

  try {
    const existingSubscription = await getUserSubscription(session.user.id);
    if (isSubscriptionActive(existingSubscription)) {
      return NextResponse.json(
        { error: 'Você já possui uma assinatura PRO ativa.' },
        { status: 409 }
      );
    }

    const appUrl = getAppUrl();
    const priceId = getStripePriceId();
    const stripe = getStripeClient();

    const stripeSession = await stripe.checkout.sessions.create({
      success_url: `${appUrl}/dashboard?success=true`,
      cancel_url: `${appUrl}/dashboard?canceled=true`,
      payment_method_types: ['card'],
      mode: 'subscription',
      billing_address_collection: 'auto',
      ...(existingSubscription?.stripeCustomerId
        ? { customer: existingSubscription.stripeCustomerId }
        : { customer_email: session.user.email ?? undefined }),
      line_items: [
        {
          price: priceId,
          quantity: 1,
        },
      ],
      metadata: {
        userId: session.user.id,
      },
      subscription_data: {
        metadata: {
          userId: session.user.id,
        },
      },
    });

    if (!stripeSession.url) {
      return NextResponse.json({ error: 'Falha ao criar sessão de checkout' }, { status: 500 });
    }

    const acceptsJson = req.headers.get('accept')?.includes('application/json');
    if (acceptsJson) {
      return NextResponse.json({ url: stripeSession.url }, { status: 200 });
    }

    return NextResponse.redirect(stripeSession.url, 303);
  } catch (err: unknown) {
    console.error('Checkout error:', err);
    return NextResponse.json(
      { error: 'Não foi possível iniciar o checkout no momento.' },
      { status: 500 }
    );
  }
}
