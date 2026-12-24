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

/** Pede uma explicação e entrega o texto aos pedaços, conforme chega. Devolve o texto completo. */
export async function askCoach(request: CoachRequest, onText: (full: string) => void, signal?: AbortSignal): Promise<string> {
  const response = await api('coach', { body: request, signal });
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let full = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    full += decoder.decode(value, { stream: true });
    onText(full);
  }
  full += decoder.decode();
  return full.trim();
}
