// Treinador: transforma os fatos calculados pelo motor (no aparelho do jogador) em uma explicação curta.
// A chave da API fica só aqui no servidor; o navegador nunca a vê.
import Anthropic from '@anthropic-ai/sdk';

export const MODEL = 'claude-opus-5-6';
/** preço por milhão de tokens (US$), para a conta do teto mensal */
const PRICE = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 };

const SYSTEM = `You are the chess coach inside a training app used by a small group of friends, from complete beginners to club players. Each request gives you facts computed by a chess engine (Stockfish) about one position or one game, plus the player's approximate rating. Your job is to turn those facts into a short, concrete explanation that a player of that rating understands and can use in the next game.

Ground truth
- The engine facts are correct. Never contradict the evaluations, and never invent moves or variations that are not in the facts. You may name the idea behind a given line (a fork, a pin, a piece left undefended, a weak back rank, an exposed king, lost time in development, a pawn weakness) when the position and the line show it. When you cannot tell why the engine prefers a move, say what the given line achieves instead of guessing.
- The position comes as a FEN and as a list of pieces by square. Use the piece list to say which piece stands where.
- Evaluations are from White's point of view in pawns ("+1.3" means White is better by about a pawn and a third; "M3" means mate in three). "winBefore" and "winAfter" are the mover's winning chances in percent.

Writing
- Write every chess move in standard algebraic notation with English piece letters and inside square brackets, like [Nf3], [exd5], [O-O], [Qxf7#]. The app converts the notation to the player's language. Name squares plainly: e4, the pawn on f7.
- Answer in the language named in the request: "pt" is Brazilian Portuguese, "en" is English.
- Match the level. Below 800: everyday words, explain any chess term in a few words, and stay on one idea, usually what was left unprotected or what was threatened. From 800 to 1400: name the tactical pattern and the simple plan. Above 1400: piece activity, structure and plans are welcome.
- Length. For a "move" request: two to four sentences saying what went wrong (or right) and what the better move does. For a "game" request: at most three key moments, one or two sentences each, then one last sentence with the single most useful thing to practice. For a "question" request: answer the question directly in at most five sentences.
- Plain text only: no headings, lists, bold or emoji. No greetings and no praise formulas. Speak to the player directly.
- If a question is not about chess or about this position, say in one sentence that you can only help with chess here.`;

function userMessage(body) {
  const lines = [`kind: ${body.kind}`, `language: ${body.lang}`, `player rating (blitz, approximate): ${body.rating ?? 'unknown'}`];
  lines.push('facts:', JSON.stringify(body.facts, null, 1));
  if (body.kind === 'question') lines.push(`question: ${body.question}`);
  return lines.join('\n');
}

/** Confere e apara o pedido; devolve null se estiver malformado. */
export function cleanRequest(body) {
  if (!body || typeof body !== 'object') return null;
  const kind = body.kind;
  if (kind !== 'move' && kind !== 'game' && kind !== 'question') return null;
  const lang = body.lang === 'en' ? 'en' : 'pt';
  if (!body.facts || typeof body.facts !== 'object') return null;
  if (JSON.stringify(body.facts).length > 16000) return null;
  const rating = Number.isFinite(body.rating) ? Math.round(body.rating) : undefined;
  const question = typeof body.question === 'string' ? body.question.trim().slice(0, 500) : '';
  if (kind === 'question' && !question) return null;
  const history = Array.isArray(body.history)
    ? body.history
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
        .slice(-6)
        .map((m) => ({ role: m.role, text: m.text.slice(0, 2000) }))
    : [];
  return { kind, lang, facts: body.facts, rating, question, history };
}

export function costOf(usage) {
  return (
    ((usage.input_tokens ?? 0) * PRICE.input +
      (usage.output_tokens ?? 0) * PRICE.output +
      (usage.cache_read_input_tokens ?? 0) * PRICE.cacheRead +
      (usage.cache_creation_input_tokens ?? 0) * PRICE.cacheWrite) /
    1e6
  );
}

let client;
/** Sem `apiKey` (servidor em Node) o SDK acha a credencial da máquina; na Cloudflare ela vem do segredo do Worker. */
const getClient = (apiKey) => (client ??= new Anthropic(apiKey ? { apiKey } : {}));

const REFUSED = {
  pt: 'Não consegui comentar esta posição. Tente outro lance ou reformule a pergunta.',
  en: 'I could not comment on this position. Try another move or rephrase the question.',
};

/**
 * Pede a explicação e repassa o texto conforme chega.
 * Devolve o uso (tokens) para a contabilidade do limite.
 */
export async function explain(request, onText, signal, apiKey) {
  const messages = [];
  // Conversa anterior sobre a mesma posição (só nas perguntas): o histórico vai como veio, os fatos vão na última mensagem.
  for (const turn of request.history) messages.push({ role: turn.role, content: turn.text });
  if (messages.length > 0 && messages[0].role !== 'user') messages.shift();
  messages.push({ role: 'user', content: userMessage(request) });

  const stream = getClient(apiKey).beta.messages.stream(
    {
      model: MODEL,
      max_tokens: 8000,
      // O texto fixo de instruções é igual em todos os pedidos: marcado para cache.
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium' },
      // Se o modelo recusar por política, a API refaz o pedido no modelo substituto padrão, na mesma chamada.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages,
    },
    { signal },
  );

  let wrote = false;
  stream.on('text', (delta) => {
    wrote = true;
    onText(delta);
  });
  const final = await stream.finalMessage();
  if (!wrote || final.stop_reason === 'refusal') {
    if (!wrote) onText(REFUSED[request.lang]);
  }
  return final.usage;
}

/** Resposta de mentira, para testar a tela sem gastar créditos (COACH_MOCK=1). */
export async function explainMock(request, onText) {
  const f = request.facts;
  const text =
    request.kind === 'move'
      ? request.lang === 'pt'
        ? `Resposta de teste. Você jogou [${f.played}], e o motor preferia [${f.best ?? f.played}]. Sem a chave da API este texto é fixo.`
        : `Test answer. You played [${f.played}], and the engine preferred [${f.best ?? f.played}]. Without the API key this text is fixed.`
      : request.lang === 'pt'
        ? 'Resposta de teste do treinador. Sem a chave da API este texto é fixo.'
        : 'Test answer from the coach. Without the API key this text is fixed.';
  for (const word of text.split(' ')) {
    onText(`${word} `);
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  return { input_tokens: 0, output_tokens: 0 };
}

export const isAuthError = (error) => error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError;
export const isApiError = (error) => error instanceof Anthropic.APIError;
