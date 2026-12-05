import { useEffect, useRef, useState } from 'react';

export interface SummarizeResult {
  id: string;
  summary: string;
  charCount: number;
  createdAt: string;
}

export function useSummarize() {
  const [summary, setSummary] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const summarize = async (text: string): Promise<SummarizeResult | null> => {
    if (!text.trim()) return null;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoading(true);
    setError('');

    try {
      const res = await fetch('/api/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
        signal: controller.signal,
      });

      let data: { error?: string; summary?: string; id?: string; charCount?: number; createdAt?: string } = {};
      try {
        data = await res.json();
      } catch {
        // Non-JSON response (e.g. proxy/gateway error)
      }

      if (!res.ok || data.error) {
        setError(data.error ?? `Erro ao gerar resumo (HTTP ${res.status}).`);
        return null;
      }

      if (!data.summary) {
        setError('Resposta inválida do servidor.');
        return null;
      }

      setSummary(data.summary);
      return {
        id: data.id ?? '',
        summary: data.summary,
        charCount: data.charCount ?? text.trim().length,
        createdAt: data.createdAt ?? new Date().toISOString(),
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return null;
      }
      setError('Erro ao se conectar com a API de IA.');
      return null;
    } finally {
      setIsLoading(false);
    }
  };

  return { summary, setSummary, isLoading, error, summarize, setError };
}
