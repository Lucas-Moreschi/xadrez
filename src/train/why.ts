import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { explainMove, explainText, type Explanation } from '../analysis/explain';
import { lineToEval, MATE_CP, winFor, type PositionEval } from '../analysis/score';
import type { Side } from '../chess/clock';
import type { MoveVerdict } from '../components/Board';
import { uciToMove } from '../chess/game';
import { getEngine } from '../engine/uci';
import type { I18n } from '../i18n';
import { playMove } from '../sound';
import { useSettings } from '../storage/settings';

// Por que o lance não deu certo: a frase vem de analysis/explain.ts, e o tabuleiro toca a resposta que castiga.

const DEPTH = 13;
const STEP = 800;

async function evaluate(fen: string, signal?: AbortSignal): Promise<PositionEval | null> {
  const chess = new Chess(fen);
  const turn = chess.turn() as Side;
  if (chess.isCheckmate()) return { cp: turn === 'w' ? -MATE_CP : MATE_CP, mate: 0 };
  if (chess.isStalemate() || chess.isInsufficientMaterial()) return { cp: 0 };
  const result = await getEngine('play').search(fen, { depth: DEPTH, multipv: 1 }, signal);
  const line = result?.lines[0];
  return line ? { ...lineToEval(line, turn), best: line.move, pv: line.pv.slice(0, 8) } : null;
}

export interface Why {
  explanation: Explanation | null;
  /** quanto o lance custou, em pontos de chance de vitória */
  loss: number;
  /** a resposta que castiga, em UCI, já no tamanho que vale mostrar; vazia se o lance não entrega nada */
  punish: string[];
}

/** Frases que entregam o lance certo: só aparecem depois que o exercício acabou. */
export const spoils = (kind: string): boolean => kind.startsWith('missed') || kind === 'wrongPromotion';

/** Quantos lances do castigo mostrar: a captura já diz tudo; um ataque duplo precisa de mais dois lances para aparecer. */
export function punishment(fenAfter: string, explanation: Explanation | null, loss: number): string[] {
  if (!explanation || spoils(explanation.kind) || loss < 5) return [];
  const [reply] = explanation.punish;
  if (!reply) return [];
  const chess = new Chess(fenAfter);
  try {
    const move = chess.move(uciToMove(reply));
    const enough = chess.isGameOver() || (move.captured && explanation.kind !== 'fork' && explanation.kind !== 'thenLoses');
    return enough || explanation.punish.length < 3 ? [reply] : explanation.punish.slice(0, 3);
  } catch {
    return [];
  }
}

export async function whyWrong(fenBefore: string, uci: string, signal?: AbortSignal): Promise<Why | null> {
  const after = new Chess(fenBefore);
  const side = after.turn() as Side;
  after.move(uciToMove(uci));
  const [before, then] = [await evaluate(fenBefore, signal), await evaluate(after.fen(), signal)];
  if (!before || !then) return null;
  const loss = Math.max(0, winFor(before.cp, side) - winFor(then.cp, side));
  const explanation = explainMove({ fenBefore, move: uci, before, after: then });
  return { explanation, loss, punish: punishment(after.fen(), explanation, loss) };
}

export function whyText(why: Why | null, i18n: I18n, over: boolean): string {
  if (!why) return '';
  if (why.explanation && (over || !spoils(why.explanation.kind))) return explainText(why.explanation, i18n);
  return i18n.t(why.loss < 5 ? 'why.fine' : 'why.missed');
}

/** A posição que o tabuleiro mostra enquanto toca o castigo, no lugar da do exercício. */
export interface Demo {
  fen: string;
  last: [string, string];
  san: string;
  /** o ✗ no lance errado, só no primeiro quadro */
  verdict?: MoveVerdict;
}

export interface Refutation {
  demo: Demo | null;
  /** ainda consultando o motor */
  thinking: boolean;
  /** a frase; `over` libera as que contam qual era o lance */
  text: (over?: boolean) => string;
  /** dá para tocar de novo no tabuleiro */
  canReplay: boolean;
  show: (fenBefore: string, uci: string) => void;
  /** toca lances já conhecidos, sem consultar o motor */
  play: (fenBefore: string, moves: readonly string[], ok: boolean) => void;
  replay: () => void;
  /** volta o tabuleiro ao exercício; a frase fica */
  stop: () => void;
  /** exercício novo: esquece tudo */
  clear: () => void;
}

/** Mostra o lance errado e a resposta que castiga, com pausa entre os lances, e devolve o tabuleiro sozinho. */
export function useRefutation(i18n: I18n): Refutation {
  const { settings } = useSettings();
  const [frames, setFrames] = useState<Demo[]>([]);
  const [at, setAt] = useState<number | null>(null);
  const [thinking, setThinking] = useState(false);
  const [why, setWhy] = useState<Why | null>(null);
  const abort = useRef<AbortController | null>(null);
  const sound = settings.sound;

  const clear = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    setFrames([]);
    setAt(null);
    setThinking(false);
    setWhy(null);
  }, []);
  useEffect(() => () => abort.current?.abort(), []);

  const show = useCallback(
    (fenBefore: string, uci: string) => {
      clear();
      const controller = new AbortController();
      abort.current = controller;
      const chess = new Chess(fenBefore);
      const first = chess.move(uciToMove(uci));
      const start: Demo = { fen: chess.fen(), last: [first.from, first.to], san: first.san, verdict: { at: first.to, ok: false } };
      setFrames([start]);
      setAt(0);
      setThinking(true);
      whyWrong(fenBefore, uci, controller.signal)
        .catch(() => null)
        .then((found) => {
          if (controller.signal.aborted) return;
          setThinking(false);
          setWhy(found);
          const line = [start];
          for (const reply of found?.punish ?? []) {
            const move = chess.move(uciToMove(reply));
            line.push({ fen: chess.fen(), last: [move.from, move.to], san: move.san });
          }
          setFrames(line);
          // Quem já voltou a jogar não é interrompido: fica só a frase.
          if (line.length === 1) setAt(null);
        });
    },
    [clear],
  );

  const play = useCallback(
    (fenBefore: string, moves: readonly string[], ok: boolean) => {
      clear();
      const chess = new Chess(fenBefore);
      setFrames(
        moves.map((uci, i) => {
          const move = chess.move(uciToMove(uci));
          return { fen: chess.fen(), last: [move.from, move.to], san: move.san, verdict: i === 0 ? { at: move.to, ok } : undefined };
        }),
      );
      setAt(0);
    },
    [clear],
  );

  // Um quadro por vez; depois do último, uma pausa maior e o tabuleiro volta.
  useEffect(() => {
    if (at === null) return;
    // Motor lento ou fora do ar: o tabuleiro não fica preso esperando.
    if (thinking) {
      const timer = window.setTimeout(() => setAt(null), 3000);
      return () => window.clearTimeout(timer);
    }
    const timer = window.setTimeout(
      () => {
        if (at + 1 >= frames.length) return setAt(null);
        if (sound) playMove(frames[at + 1].san);
        setAt(at + 1);
      },
      at + 1 >= frames.length ? STEP * 2 : STEP,
    );
    return () => window.clearTimeout(timer);
  }, [at, thinking, frames, sound]);

  const text = useCallback((over = false) => whyText(why, i18n, over), [why, i18n]);
  const replay = useCallback(() => setAt(0), []);
  const stop = useCallback(() => setAt(null), []);
  const canReplay = !thinking && frames.length > 1;
  return useMemo(() => ({ demo: at === null ? null : (frames[at] ?? null), thinking, text, canReplay, show, play, replay, stop, clear }), [at, frames, thinking, text, canReplay, show, play, replay, stop, clear]);
}
