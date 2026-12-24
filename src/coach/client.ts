import { api } from '../account/api';
import type { Lang } from '../chess/notation';

export interface CoachRequest {
  kind: 'move' | 'game' | 'question';
  lang: Lang;
  rating?: number;
  facts: unknown;
  question?: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
}

/** Como a resposta terminou, pelo último caractere que o servidor manda (END em server/coach.mjs). */
export type AnswerEnd =
  | 'done' // inteira
  | 'once' // inteira, mas não vale guardar
  | 'refused' // o treinador desistiu no meio
  | 'cut'; // a conexão caiu ou o texto passou do tamanho
const ENDS: Record<string, AnswerEnd> = { '\u0004': 'done', '\u0005': 'once', '\u0018': 'refused' };

/** Pede uma explicação e entrega o texto aos pedaços, conforme chega. Devolve o texto completo e se ele chegou inteiro. */
export async function askCoach(request: CoachRequest, onText: (full: string) => void, signal?: AbortSignal): Promise<{ text: string; end: AnswerEnd }> {
  const response = await api('coach', { body: request, signal });
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let full = '';
  let end: AnswerEnd = 'cut';
  for (;;) {
    let chunk;
    try {
      chunk = await reader.read();
    } catch (error) {
      if (signal?.aborted) throw error;
      break; // caiu no meio: fica o que já chegou, marcado como incompleto
    }
    full += decoder.decode(chunk.value, { stream: !chunk.done });
    const mark = ENDS[full.slice(-1)];
    if (mark) {
      end = mark;
      full = full.slice(0, -1);
    }
    if (chunk.done) break;
    onText(full);
  }
  return { text: full.trim(), end };
}
