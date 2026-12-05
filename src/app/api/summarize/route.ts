import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { getUserSubscription, isSubscriptionActive } from '@/lib/subscription';
import { checkRateLimitAsync } from '@/lib/rate-limit';
import {
  AIServiceError,
  DAILY_SUMMARY_QUOTA,
  generateAudioSummary,
  summarizeInputSchema,
} from '@/lib/gemini';

function getStartOfUtcDay(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
  }

  const userId = session.user.id;

  const rateLimit = await checkRateLimitAsync(`summarize:${userId}`, {
    limit: 10,
    windowMs: 60_000,
  });
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: 'Limite de requisições excedido. Aguarde alguns segundos.' },
      { status: 429, headers: { 'Retry-After': String(rateLimit.retryAfterSeconds) } }
    );
  }

  const subscription = await getUserSubscription(userId);
  if (!isSubscriptionActive(subscription)) {
    return NextResponse.json(
      { error: 'Assinatura PRO ativa necessária para usar a IA' },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Corpo da requisição JSON inválido.' }, { status: 400 });
  }

  const parsed = summarizeInputSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? 'Texto inválido.';
    return NextResponse.json({ error: firstIssue }, { status: 400 });
  }

  const todayUsage = await prisma.summary.count({
    where: {
      userId,
      createdAt: { gte: getStartOfUtcDay() },
    },
  });

  if (todayUsage >= DAILY_SUMMARY_QUOTA) {
    return NextResponse.json(
      { error: `Limite diário de ${DAILY_SUMMARY_QUOTA} resumos atingido. Tente novamente amanhã.` },
      { status: 429 }
    );
  }

  try {
    const { summary, model } = await generateAudioSummary(parsed.data.text);

    const saved = await prisma.summary.create({
      data: {
        userId,
        sourceText: parsed.data.text,
        summaryText: summary,
        charCount: parsed.data.text.length,
        model,
      },
      select: {
        id: true,
        summaryText: true,
        charCount: true,
        createdAt: true,
      },
    });

    return NextResponse.json(
      {
        id: saved.id,
        summary: saved.summaryText,
        charCount: saved.charCount,
        createdAt: saved.createdAt,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    if (error instanceof AIServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    console.error('Unexpected summarize error:', error);
    return NextResponse.json(
      { error: 'Erro interno ao gerar resumo.' },
      { status: 500 }
    );
  }
}
