import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { getGeminiModel, getRequiredEnv } from '@/lib/env';

export const MIN_INPUT_CHARS = 50;
export const MAX_INPUT_CHARS = 50_000;
export const DAILY_SUMMARY_QUOTA = 50;
export const GEMINI_TIMEOUT_MS = 25_000;
export const GEMINI_MAX_RETRIES = 2;

export const SYSTEM_PROMPT =
  'Você é um assistente especialista em resumir textos. Resuma o texto fornecido pelo usuário de forma clara, concisa e direta ao ponto, ideal para ser lido em voz alta (em áudio). Evite listas complexas, use um tom conversacional em português.';

export const summarizeInputSchema = z.object({
  text: z
    .string({ message: 'Texto inválido.' })
    .trim()
    .min(
      MIN_INPUT_CHARS,
      `O texto deve ter pelo menos ${MIN_INPUT_CHARS} caracteres para gerar um resumo útil.`
    )
    .max(
      MAX_INPUT_CHARS,
      `O texto excede o limite máximo de ${MAX_INPUT_CHARS.toLocaleString('pt-BR')} caracteres.`
    ),
});

export type AIErrorCode =
  | 'CONFIGURATION_ERROR'
  | 'TIMEOUT'
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'INVALID_RESPONSE';

export class AIServiceError extends Error {
  readonly code: AIErrorCode;
  readonly statusCode: number;

  constructor(message: string, code: AIErrorCode, statusCode: number) {
    super(message);
    this.name = 'AIServiceError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface GenerateSummaryOptions {
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  client?: GoogleGenAI;
}

function getErrorStatus(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null) {
    const maybeStatus = (error as { status?: unknown; statusCode?: unknown }).status ??
      (error as { statusCode?: unknown }).statusCode;
    if (typeof maybeStatus === 'number') return maybeStatus;
  }
  return undefined;
}

export function isRetryableAIError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return false;
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return false;
  }
  const status = getErrorStatus(error);
  if (status !== undefined) {
    return status === 429 || status >= 500;
  }
  // Network/transient errors without HTTP status
  return true;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function generateAudioSummary(
  text: string,
  options: GenerateSummaryOptions = {}
): Promise<{ summary: string; model: string }> {
  const timeoutMs = options.timeoutMs ?? GEMINI_TIMEOUT_MS;
  const maxRetries = options.maxRetries ?? GEMINI_MAX_RETRIES;
  const baseDelayMs = options.retryDelayMs ?? 500;
  const model = getGeminiModel();

  let client: GoogleGenAI;
  try {
    client = options.client ?? new GoogleGenAI({ apiKey: getRequiredEnv('GEMINI_API_KEY') });
  } catch {
    throw new AIServiceError(
      'Serviço de IA temporariamente indisponível.',
      'CONFIGURATION_ERROR',
      503
    );
  }

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await client.models.generateContent({
        model,
        contents: text,
        config: {
          systemInstruction: SYSTEM_PROMPT,
          temperature: 0.4,
          abortSignal: controller.signal,
        },
      });

      const summary = response.text?.trim();
      if (!summary) {
        throw new AIServiceError(
          'A IA não conseguiu gerar um resumo válido para este texto.',
          'INVALID_RESPONSE',
          502
        );
      }

      return { summary, model };
    } catch (error: unknown) {
      lastError = error;

      if (error instanceof AIServiceError) {
        throw error;
      }

      const isAborted =
        controller.signal.aborted ||
        (error instanceof Error && error.name === 'AbortError');
      if (isAborted) {
        throw new AIServiceError(
          'A requisição para a IA expirou. Tente novamente com um texto menor.',
          'TIMEOUT',
          504
        );
      }

      const status = getErrorStatus(error);
      if (attempt < maxRetries && isRetryableAIError(error)) {
        const delay = baseDelayMs * Math.pow(2, attempt);
        await sleep(delay);
        continue;
      }

      if (status === 429) {
        throw new AIServiceError(
          'Serviço de IA sobrecarregado. Tente novamente em instantes.',
          'RATE_LIMITED',
          429
        );
      }

      throw new AIServiceError(
        'Não foi possível processar o resumo no momento. Tente novamente.',
        'UPSTREAM_ERROR',
        502
      );
    } finally {
      clearTimeout(timer);
    }
  }

  console.error('Gemini unexpected retry exhaustion:', lastError);
  throw new AIServiceError(
    'Não foi possível processar o resumo no momento.',
    'UPSTREAM_ERROR',
    502
  );
}
