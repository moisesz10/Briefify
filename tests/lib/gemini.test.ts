import { describe, expect, it, vi } from 'vitest';
import type { GoogleGenAI } from '@google/genai';
import {
  AIServiceError,
  MAX_INPUT_CHARS,
  MIN_INPUT_CHARS,
  SYSTEM_PROMPT,
  generateAudioSummary,
  summarizeInputSchema,
} from '@/lib/gemini';

describe('summarizeInputSchema', () => {
  it('rejects text shorter than MIN_INPUT_CHARS', () => {
    const res = summarizeInputSchema.safeParse({ text: 'Muito curto.' });
    expect(res.success).toBe(false);
  });

  it('rejects text longer than MAX_INPUT_CHARS', () => {
    const res = summarizeInputSchema.safeParse({ text: 'a'.repeat(MAX_INPUT_CHARS + 1) });
    expect(res.success).toBe(false);
  });

  it('accepts valid trimmed text', () => {
    const valid = 'a'.repeat(MIN_INPUT_CHARS);
    const res = summarizeInputSchema.safeParse({ text: `  ${valid}  ` });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.text).toBe(valid);
    }
  });
});

describe('generateAudioSummary', () => {
  it('passes systemInstruction separately and returns trimmed summary', async () => {
    const generateContent = vi.fn().mockResolvedValue({
      text: '  Resumo claro em áudio.  ',
    });
    const fakeClient = { models: { generateContent } } as unknown as GoogleGenAI;

    const result = await generateAudioSummary('Texto longo para resumir...', {
      client: fakeClient,
    });

    expect(result.summary).toBe('Resumo claro em áudio.');
    expect(generateContent).toHaveBeenCalledWith(
      expect.objectContaining({
        contents: 'Texto longo para resumir...',
        config: expect.objectContaining({
          systemInstruction: SYSTEM_PROMPT,
        }),
      })
    );
  });

  it('retries on transient 503 error and succeeds', async () => {
    const transientError = Object.assign(new Error('Service Unavailable'), { status: 503 });
    const generateContent = vi
      .fn()
      .mockRejectedValueOnce(transientError)
      .mockResolvedValueOnce({ text: 'Resumo recuperado após retry.' });
    const fakeClient = { models: { generateContent } } as unknown as GoogleGenAI;

    const result = await generateAudioSummary('Texto de teste', {
      client: fakeClient,
      maxRetries: 2,
      retryDelayMs: 1,
    });

    expect(result.summary).toBe('Resumo recuperado após retry.');
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  it('does not retry on 400 client errors', async () => {
    const badRequest = Object.assign(new Error('Invalid argument'), { status: 400 });
    const generateContent = vi.fn().mockRejectedValue(badRequest);
    const fakeClient = { models: { generateContent } } as unknown as GoogleGenAI;

    await expect(
      generateAudioSummary('Texto de teste', {
        client: fakeClient,
        maxRetries: 2,
        retryDelayMs: 1,
      })
    ).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
      statusCode: 502,
    });
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it('throws INVALID_RESPONSE when model returns empty text', async () => {
    const generateContent = vi.fn().mockResolvedValue({ text: '   ' });
    const fakeClient = { models: { generateContent } } as unknown as GoogleGenAI;

    await expect(
      generateAudioSummary('Texto de teste', { client: fakeClient })
    ).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      statusCode: 502,
    });
  });

  it('throws TIMEOUT when request exceeds timeoutMs', async () => {
    const generateContent = vi.fn().mockImplementation(
      ({ config }: { config: { abortSignal: AbortSignal } }) =>
        new Promise((_resolve, reject) => {
          config.abortSignal.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        })
    );
    const fakeClient = { models: { generateContent } } as unknown as GoogleGenAI;

    await expect(
      generateAudioSummary('Texto de teste', {
        client: fakeClient,
        timeoutMs: 10,
      })
    ).rejects.toMatchObject({
      code: 'TIMEOUT',
      statusCode: 504,
    });
  });

  it('throws CONFIGURATION_ERROR without leaking key when GEMINI_API_KEY is missing', async () => {
    const prev = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;

    try {
      await expect(generateAudioSummary('Texto de teste')).rejects.toBeInstanceOf(AIServiceError);
      await expect(generateAudioSummary('Texto de teste')).rejects.toMatchObject({
        code: 'CONFIGURATION_ERROR',
        statusCode: 503,
      });
    } finally {
      if (prev !== undefined) process.env.GEMINI_API_KEY = prev;
    }
  });
});
