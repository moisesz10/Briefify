// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { splitTextIntoChunks } from '@/hooks/useSpeech';

describe('splitTextIntoChunks', () => {
  it('returns empty array for blank text', () => {
    expect(splitTextIntoChunks('   \n\t  ')).toEqual([]);
  });

  it('splits long text into chunks under maxLength without losing words', () => {
    const text =
      'Esta é a primeira frase do resumo gerado pela inteligência artificial. ' +
      'Aqui temos uma segunda frase bastante informativa sobre o conteúdo principal do artigo. ' +
      'Por fim, uma terceira frase conclui a explicação de maneira clara e objetiva para o ouvinte.';

    const chunks = splitTextIntoChunks(text, 100);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(100);
    }
    expect(chunks.join(' ')).toBe(text);
  });

  it('splits single oversized sentence by word boundaries', () => {
    const longSentence = Array.from({ length: 40 }, (_, i) => `palavra${i}`).join(' ');
    const chunks = splitTextIntoChunks(longSentence, 60);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(60);
    }
    expect(chunks.join(' ')).toBe(longSentence);
  });
});
