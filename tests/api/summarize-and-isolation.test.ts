import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { resetRateLimitStore } from '@/lib/rate-limit';

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  subscriptionFindUnique: vi.fn(),
  summaryCount: vi.fn(),
  summaryCreate: vi.fn(),
  summaryFindMany: vi.fn(),
  summaryDeleteMany: vi.fn(),
  generateAudioSummary: vi.fn(),
}));

vi.mock('next-auth', () => ({
  default: vi.fn(),
  getServerSession: mocks.getServerSession,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    subscription: {
      findUnique: mocks.subscriptionFindUnique,
    },
    summary: {
      count: mocks.summaryCount,
      create: mocks.summaryCreate,
      findMany: mocks.summaryFindMany,
      deleteMany: mocks.summaryDeleteMany,
    },
  },
}));

vi.mock('@/lib/gemini', async () => {
  const actual = await vi.importActual<typeof import('@/lib/gemini')>('@/lib/gemini');
  return {
    ...actual,
    generateAudioSummary: mocks.generateAudioSummary,
  };
});

import { POST as summarizePost } from '@/app/api/summarize/route';
import { GET as summariesGet } from '@/app/api/summaries/route';
import { DELETE as summaryDelete } from '@/app/api/summaries/[id]/route';

function makeSummarizeReq(body: unknown) {
  return new NextRequest('http://localhost:3000/api/summarize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('/api/summarize auth, quota, and validation', () => {
  beforeEach(() => {
    resetRateLimitStore();
    vi.clearAllMocks();
  });

  it('returns 401 when unauthenticated', async () => {
    mocks.getServerSession.mockResolvedValue(null);
    const res = await summarizePost(makeSummarizeReq({ text: 'a'.repeat(100) }));
    expect(res.status).toBe(401);
  });

  it('returns 403 when user has no active PRO subscription', async () => {
    mocks.getServerSession.mockResolvedValue({ user: { id: 'user-free' } });
    mocks.subscriptionFindUnique.mockResolvedValue(null);

    const res = await summarizePost(makeSummarizeReq({ text: 'a'.repeat(100) }));
    expect(res.status).toBe(403);
  });

  it('returns 403 when subscription is expired', async () => {
    mocks.getServerSession.mockResolvedValue({ user: { id: 'user-expired' } });
    mocks.subscriptionFindUnique.mockResolvedValue({
      isActive: true,
      status: 'active',
      stripeCurrentPeriodEnd: new Date('2020-01-01T00:00:00Z'),
    });

    const res = await summarizePost(makeSummarizeReq({ text: 'a'.repeat(100) }));
    expect(res.status).toBe(403);
  });

  it('returns 400 for malformed JSON or too-short text', async () => {
    mocks.getServerSession.mockResolvedValue({ user: { id: 'user-pro' } });
    mocks.subscriptionFindUnique.mockResolvedValue({
      isActive: true,
      status: 'active',
      stripeCurrentPeriodEnd: new Date('2030-01-01T00:00:00Z'),
    });

    const badJsonRes = await summarizePost(makeSummarizeReq('{invalid-json'));
    expect(badJsonRes.status).toBe(400);

    const shortRes = await summarizePost(makeSummarizeReq({ text: 'short' }));
    expect(shortRes.status).toBe(400);
  });

  it('returns 429 when daily quota is reached', async () => {
    mocks.getServerSession.mockResolvedValue({ user: { id: 'user-quota' } });
    mocks.subscriptionFindUnique.mockResolvedValue({
      isActive: true,
      status: 'active',
      stripeCurrentPeriodEnd: new Date('2030-01-01T00:00:00Z'),
    });
    mocks.summaryCount.mockResolvedValue(50);

    const res = await summarizePost(makeSummarizeReq({ text: 'a'.repeat(100) }));
    expect(res.status).toBe(429);
  });

  it('creates summary scoped to authenticated user on success', async () => {
    mocks.getServerSession.mockResolvedValue({ user: { id: 'user-pro' } });
    mocks.subscriptionFindUnique.mockResolvedValue({
      isActive: true,
      status: 'active',
      stripeCurrentPeriodEnd: new Date('2030-01-01T00:00:00Z'),
    });
    mocks.summaryCount.mockResolvedValue(0);
    mocks.generateAudioSummary.mockResolvedValue({
      summary: 'Resumo gerado com sucesso.',
      model: 'gemini-3.6-flash',
    });
    mocks.summaryCreate.mockResolvedValue({
      id: 'sum-1',
      summaryText: 'Resumo gerado com sucesso.',
      charCount: 100,
      createdAt: new Date('2026-12-05T12:00:00Z'),
    });

    const res = await summarizePost(makeSummarizeReq({ text: 'a'.repeat(100) }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.summary).toBe('Resumo gerado com sucesso.');
    expect(mocks.summaryCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-pro',
        }),
      })
    );
  });
});

describe('/api/summaries user data isolation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('GET /api/summaries rejects unauthenticated requests', async () => {
    mocks.getServerSession.mockResolvedValue(null);
    const res = await summariesGet();
    expect(res.status).toBe(401);
  });

  it('GET /api/summaries filters strictly by session.user.id', async () => {
    mocks.getServerSession.mockResolvedValue({ user: { id: 'user-a' } });
    mocks.summaryFindMany.mockResolvedValue([]);

    const res = await summariesGet();
    expect(res.status).toBe(200);
    expect(mocks.summaryFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-a' },
      })
    );
  });

  it('DELETE /api/summaries/[id] prevents cross-user deletion (returns 404)', async () => {
    mocks.getServerSession.mockResolvedValue({ user: { id: 'user-b' } });
    mocks.summaryDeleteMany.mockResolvedValue({ count: 0 });

    const req = new NextRequest('http://localhost:3000/api/summaries/sum-owned-by-user-a', {
      method: 'DELETE',
    });
    const res = await summaryDelete(req, {
      params: Promise.resolve({ id: 'sum-owned-by-user-a' }),
    });

    expect(res.status).toBe(404);
    expect(mocks.summaryDeleteMany).toHaveBeenCalledWith({
      where: {
        id: 'sum-owned-by-user-a',
        userId: 'user-b',
      },
    });
  });
});
