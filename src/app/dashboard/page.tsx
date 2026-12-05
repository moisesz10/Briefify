'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import styles from './page.module.css';
import { useSummarize } from '@/hooks/useSummarize';
import { useSpeech } from '@/hooks/useSpeech';
import { MAX_INPUT_CHARS, MIN_INPUT_CHARS } from '@/lib/gemini';

interface HistoryItem {
  id: string;
  summaryText: string;
  charCount: number;
  createdAt: string;
}

function DashboardContent() {
  const searchParams = useSearchParams();
  const [text, setText] = useState('');
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const { summary, setSummary, isLoading, error, summarize } = useSummarize();
  const { playAudio, stopAudio, isPlaying, isSupported, speechError } = useSpeech();

  const checkoutSuccess = searchParams.get('success') === 'true';
  const checkoutCanceled = searchParams.get('canceled') === 'true';

  useEffect(() => {
    let active = true;
    fetch('/api/summaries')
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { summaries?: HistoryItem[] };
        if (active && Array.isArray(data.summaries)) {
          setHistory(data.summaries);
        }
      })
      .catch(() => {
        // Non-blocking history load
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const trimmedLength = text.trim().length;
  const isInputTooShort = trimmedLength > 0 && trimmedLength < MIN_INPUT_CHARS;
  const isInputTooLong = trimmedLength > MAX_INPUT_CHARS;
  const canSubmit = !isLoading && trimmedLength >= MIN_INPUT_CHARS && !isInputTooLong;

  const handleSummarize = async () => {
    stopAudio();
    const created = await summarize(text);
    if (created?.id) {
      setHistory((prev) => [
        {
          id: created.id,
          summaryText: created.summary,
          charCount: created.charCount,
          createdAt: created.createdAt,
        },
        ...prev,
      ]);
    }
  };

  const handleDeleteSummary = async (id: string) => {
    try {
      const res = await fetch(`/api/summaries/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setHistory((prev) => prev.filter((item) => item.id !== id));
      }
    } catch {
      // Ignore transient delete errors
    }
  };

  return (
    <div className={`container animate-fade-in ${styles.wrapper}`}>
      {checkoutSuccess && (
        <div role="status" className={styles.successBox}>
          Pagamento confirmado! Sua assinatura PRO será ativada em instantes.
        </div>
      )}

      {checkoutCanceled && (
        <div role="status" className={styles.infoBox}>
          Checkout cancelado. Você pode fazer o upgrade para o plano PRO quando quiser.
        </div>
      )}

      <div className="glass-panel" style={{ padding: 'var(--spacing-lg)' }}>
        <label htmlFor="source-text-input" className={styles.title} style={{ display: 'block' }}>
          Cole seu texto aqui
        </label>

        {error && (
          <div role="alert" className={styles.errorBox}>
            {error}
          </div>
        )}

        <textarea
          id="source-text-input"
          aria-label="Texto para resumir"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Cole aquele artigo enorme que você não tem tempo de ler..."
          className={styles.textarea}
          maxLength={MAX_INPUT_CHARS + 500}
        />

        <div className={styles.metaRow}>
          <span className={isInputTooLong ? styles.metaError : styles.metaHint}>
            {trimmedLength.toLocaleString('pt-BR')} / {MAX_INPUT_CHARS.toLocaleString('pt-BR')}{' '}
            caracteres
          </span>
          {isInputTooShort && (
            <span className={styles.metaHint}>Mínimo de {MIN_INPUT_CHARS} caracteres</span>
          )}
        </div>

        <button
          type="button"
          className={`btn-primary ${styles.btnFull}`}
          onClick={handleSummarize}
          disabled={!canSubmit}
        >
          {isLoading ? 'Resumindo com IA...' : 'Resumir Texto'}
        </button>
      </div>

      {summary && (
        <div className={`glass-panel animate-fade-in ${styles.summaryPanel}`} aria-live="polite">
          <div className={styles.summaryHeader}>
            <h2 className={styles.summaryTitle}>Resumo</h2>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => playAudio(summary)}
              disabled={!isSupported}
            >
              {isPlaying ? '⏹ Parar Áudio' : '▶️ Ouvir Resumo'}
            </button>
          </div>
          {speechError && (
            <div role="alert" className={styles.errorBox}>
              {speechError}
            </div>
          )}
          <p className={styles.summaryText}>{summary}</p>
        </div>
      )}

      <section className="glass-panel" style={{ padding: 'var(--spacing-lg)' }}>
        <h2 className={styles.historyTitle}>Histórico de Resumos</h2>
        {historyLoading ? (
          <p className={styles.metaHint}>Carregando histórico...</p>
        ) : history.length === 0 ? (
          <p className={styles.metaHint}>Seus resumos gerados aparecerão aqui.</p>
        ) : (
          <ul className={styles.historyList}>
            {history.map((item) => (
              <li key={item.id} className={styles.historyItem}>
                <p className={styles.historyPreview}>{item.summaryText}</p>
                <div className={styles.historyActions}>
                  <span className={styles.metaHint}>
                    {new Date(item.createdAt).toLocaleDateString('pt-BR')} •{' '}
                    {item.charCount.toLocaleString('pt-BR')} chars
                  </span>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '0.35rem 0.75rem', fontSize: '0.8rem' }}
                      onClick={() => {
                        setSummary(item.summaryText);
                        playAudio(item.summaryText);
                      }}
                    >
                      Ouvir
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '0.35rem 0.75rem', fontSize: '0.8rem' }}
                      onClick={() => handleDeleteSummary(item.id)}
                      aria-label="Excluir resumo"
                    >
                      Excluir
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<div className="container">Carregando...</div>}>
      <DashboardContent />
    </Suspense>
  );
}
