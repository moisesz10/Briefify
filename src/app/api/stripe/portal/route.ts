import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getStripeClient } from '@/lib/stripe';
import { getAppUrl } from '@/lib/env';
import { getUserSubscription } from '@/lib/subscription';
import { checkRateLimitAsync } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
  }

  const rateLimit = await checkRateLimitAsync(`portal:${session.user.id}`, {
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
    const subscription = await getUserSubscription(session.user.id);
    if (!subscription?.stripeCustomerId) {
      return NextResponse.json(
        { error: 'Nenhuma assinatura encontrada para gerenciar.' },
        { status: 404 }
      );
    }

    const stripe = getStripeClient();
    const portalSession = await stripe.billingPortal.sessions.create({
      customer: subscription.stripeCustomerId,
      return_url: `${getAppUrl()}/dashboard`,
    });

    const acceptsJson = req.headers.get('accept')?.includes('application/json');
    if (acceptsJson) {
      return NextResponse.json({ url: portalSession.url }, { status: 200 });
    }

    return NextResponse.redirect(portalSession.url, 303);
  } catch (err: unknown) {
    console.error('Billing portal error:', err);
    return NextResponse.json(
      { error: 'Não foi possível abrir o portal de assinatura.' },
      { status: 500 }
    );
  }
}
