'use client';

import { signIn } from 'next-auth/react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  OAuthAccountNotLinked:
    'Este e-mail já está vinculado a outro provedor de login. Use o provedor original.',
  AccessDenied: 'Acesso negado durante a autenticação.',
  Configuration: 'Configuração de autenticação incompleta no servidor.',
  Default: 'Não foi possível concluir o login. Tente novamente.',
};

function LoginContent() {
  const searchParams = useSearchParams();
  const [loadingProvider, setLoadingProvider] = useState<'google' | 'github' | null>(null);

  const errorCode = searchParams.get('error');
  const errorMessage = errorCode
    ? AUTH_ERROR_MESSAGES[errorCode] ?? AUTH_ERROR_MESSAGES.Default
    : null;

  const handleSignIn = async (provider: 'google' | 'github') => {
    setLoadingProvider(provider);
    await signIn(provider, { callbackUrl: '/dashboard' });
  };

  const isBusy = loadingProvider !== null;

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
      }}
    >
      {/* Aesthetic Blobs */}
      <div
        style={{
          position: 'absolute',
          top: '20%',
          left: '30%',
          width: '300px',
          height: '300px',
          background: '#6366f1',
          filter: 'blur(120px)',
          opacity: 0.2,
          borderRadius: '50%',
          zIndex: -1,
        }}
      />

      <div
        className="glass-panel animate-fade-in"
        style={{ padding: 'var(--spacing-xl)', maxWidth: '400px', width: '90%', textAlign: 'center' }}
      >
        <h2 style={{ fontSize: '2rem', marginBottom: 'var(--spacing-sm)' }}>
          Bem-vindo ao <span className="gradient-text">Briefify</span>
        </h2>
        <p style={{ color: 'var(--text-secondary)', marginBottom: 'var(--spacing-xl)' }}>
          Faça login para continuar.
        </p>

        {errorMessage && (
          <div
            role="alert"
            style={{
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.5)',
              color: '#fca5a5',
              padding: '0.75rem 1rem',
              borderRadius: 'var(--radius-sm)',
              marginBottom: 'var(--spacing-md)',
              fontSize: '0.9rem',
            }}
          >
            {errorMessage}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-md)' }}>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => handleSignIn('google')}
            disabled={isBusy}
            style={{ width: '100%', justifyContent: 'center', padding: '1rem' }}
          >
            {loadingProvider === 'google' ? 'Carregando...' : 'Entrar com Google'}
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => handleSignIn('github')}
            disabled={isBusy}
            style={{ width: '100%', justifyContent: 'center', padding: '1rem' }}
          >
            {loadingProvider === 'github' ? 'Carregando...' : 'Entrar com GitHub'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: '100vh' }} />}>
      <LoginContent />
    </Suspense>
  );
}
