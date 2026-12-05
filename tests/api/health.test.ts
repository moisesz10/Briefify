import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    $queryRaw: mocks.queryRaw,
  },
}));

import { GET as healthGet } from '@/app/api/health/route';

describe('/api/health', () => {
  it('returns 200 when database responds', async () => {
    mocks.queryRaw.mockResolvedValue([{ 1: 1 }]);
    const res = await healthGet();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe('ok');
    expect(data.database).toBe('connected');
  });

  it('returns 503 when database is unreachable', async () => {
    mocks.queryRaw.mockRejectedValue(new Error('DB down'));
    const res = await healthGet();
    expect(res.status).toBe(503);
    const data = await res.json();
    expect(data.status).toBe('error');
  });
});
