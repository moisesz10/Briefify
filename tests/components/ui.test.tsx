// @vitest-environment jsdom
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

const navMocks = vi.hoisted(() => ({
  signIn: vi.fn(),
  signOut: vi.fn(),
  searchParams: new URLSearchParams(),
}));

vi.mock('next-auth/react', () => ({
  signIn: navMocks.signIn,
  signOut: navMocks.signOut,
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => navMocks.searchParams,
}));

import LoginPage from '@/app/login/page';
import { DashboardNav } from '@/components/DashboardNav';

describe('LoginPage UI', () => {
  beforeEach(() => {
    cleanup();
    navMocks.searchParams = new URLSearchParams();
  });

  it('renders Google and GitHub login buttons', () => {
    render(React.createElement(LoginPage));
    expect(screen.getByRole('button', { name: /Entrar com Google/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Entrar com GitHub/i })).toBeInTheDocument();
  });

  it('displays friendly alert when NextAuth returns OAuthAccountNotLinked error', () => {
    navMocks.searchParams = new URLSearchParams('error=OAuthAccountNotLinked');
    render(React.createElement(LoginPage));
    expect(screen.getByRole('alert')).toHaveTextContent(/já está vinculado/i);
  });
});

describe('DashboardNav UI', () => {
  beforeEach(() => {
    cleanup();
  });

  it('shows Upgrade PRO button for free users and Sign Out button', () => {
    render(
      React.createElement(DashboardNav, {
        userName: 'Moises',
        isPro: false,
        hasStripeCustomer: false,
      })
    );
    expect(screen.getByText('Moises')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Fazer Upgrade PRO/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sair/i })).toBeInTheDocument();
  });

  it('shows PRO badge and Manage Subscription for active PRO users', () => {
    render(
      React.createElement(DashboardNav, {
        userName: 'Moises',
        isPro: true,
        hasStripeCustomer: true,
      })
    );
    expect(screen.getByText('PRO')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Gerenciar Assinatura/i })).toBeInTheDocument();
  });
});
