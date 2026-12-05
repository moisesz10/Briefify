import { useCallback, useEffect, useRef, useState } from 'react';

const MAX_CHUNK_LENGTH = 180;

export function splitTextIntoChunks(text: string, maxLength = MAX_CHUNK_LENGTH): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];

  const sentences = normalized.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    if (sentence.length > maxLength) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      const words = sentence.split(' ');
      for (const word of words) {
        if ((current + ' ' + word).trim().length > maxLength) {
          if (current) chunks.push(current);
          current = word;
        } else {
          current = current ? `${current} ${word}` : word;
        }
      }
      continue;
    }

    if ((current + ' ' + sentence).trim().length > maxLength) {
      if (current) chunks.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}

function selectPortugueseVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  const ptVoices = voices.filter(
    (v) => v.lang.toLowerCase().startsWith('pt-br') || v.lang.toLowerCase().startsWith('pt_br')
  );
  const fallbackPt = ptVoices.length > 0 ? ptVoices : voices.filter((v) => v.lang.toLowerCase().startsWith('pt'));

  return (
    fallbackPt.find(
      (v) =>
        v.name.includes('Google') ||
        v.name.includes('Premium') ||
        v.name.includes('Natural') ||
        v.name.includes('Microsoft Francisca') ||
        v.name.includes('Microsoft Antonio')
    ) || fallbackPt[0]
  );
}

export function useSpeech() {
  const [isPlaying, setIsPlaying] = useState(false);
  const [speechError, setSpeechError] = useState('');
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const cancelledRef = useRef(false);

  const isSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined';

  useEffect(() => {
    if (!isSupported) return;

    const loadVoices = () => {
      const available = window.speechSynthesis.getVoices();
      if (available.length > 0) {
        setVoices(available);
      }
    };

    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);

    return () => {
      cancelledRef.current = true;
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
      window.speechSynthesis.cancel();
    };
  }, [isSupported]);

  const stopAudio = useCallback(() => {
    cancelledRef.current = true;
    if (isSupported) {
      window.speechSynthesis.cancel();
    }
    setIsPlaying(false);
  }, [isSupported]);

  const playAudio = useCallback(
    (text: string) => {
      setSpeechError('');

      if (!text.trim()) return;

      if (!isSupported) {
        setSpeechError('Seu navegador não suporta síntese de voz (Web Speech API).');
        return;
      }

      if (isPlaying) {
        stopAudio();
        return;
      }

      const chunks = splitTextIntoChunks(text);
      if (chunks.length === 0) return;

      window.speechSynthesis.cancel();
      cancelledRef.current = false;
      setIsPlaying(true);

      const availableVoices = voices.length > 0 ? voices : window.speechSynthesis.getVoices();
      const bestVoice = selectPortugueseVoice(availableVoices);

      let index = 0;

      const speakNext = () => {
        if (cancelledRef.current || index >= chunks.length) {
          setIsPlaying(false);
          return;
        }

        const utterance = new SpeechSynthesisUtterance(chunks[index]);
        utterance.lang = 'pt-BR';
        if (bestVoice) {
          utterance.voice = bestVoice;
        }

        utterance.onend = () => {
          index += 1;
          speakNext();
        };

        utterance.onerror = (event) => {
          if (event.error !== 'interrupted' && event.error !== 'canceled') {
            setSpeechError('Erro ao reproduzir áudio neste navegador.');
          }
          setIsPlaying(false);
        };

        window.speechSynthesis.speak(utterance);
      };

      speakNext();
    },
    [isPlaying, isSupported, stopAudio, voices]
  );

  return { playAudio, stopAudio, isPlaying, isSupported, speechError };
}
