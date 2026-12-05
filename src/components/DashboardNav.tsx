'use client';

import { signOut } from 'next-auth/react';

interface DashboardNavProps {
  userName?: string | null;
  isPro: boolean;
  hasStripeCustomer: boolean;
}

export function DashboardNav({ userName, isPro, hasStripeCustomer }: DashboardNavProps) {
  return (
    <nav
      style={{
        display: 'flex',
        gap: '0.75rem',
        alignItems: 'center',
        flexWrap: 'wrap',
        justifyContent: 'flex-end',
      }}
    >
      {userName && (
        <span style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>{userName}</span>
      )}

      {!isPro && (
        <form action="/api/checkout" method="POST">
          <button
            type="submit"
            className="btn-primary"
            style={{ padding: '0.5rem 1rem', fontSize: '0.875rem' }}
          >
            Fazer Upgrade PRO
          </button>
        </form>
      )}

      {isPro && (
        <span
          style={{
            color: 'var(--accent-primary)',
            fontWeight: 'bold',
            fontSize: '0.875rem',
            padding: '0.25rem 0.65rem',
            borderRadius: 'var(--radius-full)',
            border: '1px solid var(--accent-primary)',
          }}
        >
          PRO
        </span>
      )}

      {isPro && hasStripeCustomer && (
        <form action="/api/stripe/portal" method="POST">
          <button
            type="submit"
            className="btn-secondary"
            style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }}
          >
            Gerenciar Assinatura
          </button>
        </form>
      )}

      <button
        type="button"
        className="btn-secondary"
        onClick={() => signOut({ callbackUrl: '/' })}
        style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }}
      >
        Sair
      </button>
    </nav>
  );
}
