import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { APPLAUSE, Board, type BoardShape, type MoveVerdict } from '../components/Board';
import { PromotionPicker } from '../components/PromotionPicker';
import type { Side } from '../chess/clock';
import { destsOf, isPromotion, uciToMove } from '../chess/game';
import { isSacrifice } from '../analysis/sacrifice';
import { playMove, playSound } from '../sound';
import { useSettings } from '../storage/settings';
import type { Puzzle } from './puzzles';
import type { Demo } from './why';

export interface PuzzleResult {
  /** chegou ao fim da solução */
  solved: boolean;
  /** sem errar nenhum lance e sem pedir a solução */
  clean: boolean;
}

/** 'next': acertou um lance do meio da solução e falta o seguinte */
export type PuzzleStatus = 'playing' | 'next' | 'wrong' | 'solved' | 'shown';

interface Props {
  puzzle: Puzzle;
  onStatus?: (status: PuzzleStatus, side: Side) => void;
  onDone: (result: PuzzleResult) => void;
  /** mude para mostrar a solução (o problema conta como errado) */
  reveal?: number;
  /** mude para mostrar o próximo lance como dica */
  hint?: number;
  /** depois de terminar: quantos lances da solução mostrar no tabuleiro */
  view?: number;
  /** lance errado: a posição antes dele e o lance, em UCI. Quem recebe mostra por que falhou */
  onWrong?: (fen: string, uci: string) => void;
  /** posição mostrada no lugar da do problema, enquanto o castigo do lance errado é tocado */
  demo?: Demo | null;
  /** posição sem golpe: qualquer um destes lances serve */
  accept?: readonly string[];
  /** corrida contra o relógio: sem parar para o estouro do lance brilhante */
  hurry?: boolean;
}

/**
 * Um problema no tabuleiro: o adversário faz o lance que arma a posição, e o usuário joga a solução.
 * Lance errado volta atrás e deixa tentar de novo; o resultado "limpo" só vale sem erro.
 */
export function PuzzleBoard({ puzzle, onStatus, onDone, reveal = 0, hint = 0, view, onWrong, demo, accept, hurry = false }: Props) {
  const { settings } = useSettings();
  // Quantos lances da lista já estão no tabuleiro. Começa em 0 e o primeiro (do adversário) entra sozinho.
  const [played, setPlayed] = useState(0);
  // A linha em jogo: a solução do banco, ou o mate alternativo que o usuário achou.
  const [line, setLine] = useState(puzzle.moves);
  const [status, setStatus] = useState<PuzzleStatus>('playing');
  const [syncKey, setSyncKey] = useState(0);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [hintAt, setHintAt] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<MoveVerdict | null>(null);
  const clean = useRef(true);
  const finished = useRef(false);
  const callbacks = useRef({ onStatus, onDone });
  callbacks.current = { onStatus, onDone };

  const upTo = finished.current && view !== undefined ? Math.min(view, line.length) : played;
  const { chess, last } = useMemo(() => {
    const position = new Chess(puzzle.fen);
    let lastMove: [string, string] | undefined;
    for (const uci of line.slice(0, upTo)) {
      const move = position.move(uciToMove(uci));
      lastMove = [move.from, move.to];
    }
    return { chess: position, last: lastMove };
  }, [puzzle, line, upTo]);

  // Quem resolve é o lado que joga depois do primeiro lance.
  const side: Side = puzzle.fen.split(' ')[1] === 'w' ? 'b' : 'w';
  const sound = settings.sound;

  const finish = useCallback((solved: boolean) => {
    if (finished.current) return;
    finished.current = true;
    callbacks.current.onDone({ solved, clean: solved && clean.current });
  }, []);

  // Lances automáticos: o que arma o problema e as respostas do adversário.
  useEffect(() => {
    if (status === 'shown') return;
    const opponentToMove = played % 2 === 0 && played < line.length;
    if (!opponentToMove) return;
    const timer = window.setTimeout(() => {
      setVerdict(null);
      setPlayed((n) => n + 1);
      if (sound) playSound('move');
    }, played === 0 ? 500 : verdict?.brilliant ? APPLAUSE : 350);
    return () => window.clearTimeout(timer);
  }, [played, line, status, sound]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    callbacks.current.onStatus?.(status, side);
  }, [status, side]);

  // Mostrar a solução: joga os lances que faltam, um a um.
  useEffect(() => {
    if (reveal === 0 || finished.current) return;
    clean.current = false;
    setVerdict(null);
    setStatus('shown');
  }, [reveal]);
  useEffect(() => {
    if (status !== 'shown') return;
    if (played >= line.length) return finish(false);
    const timer = window.setTimeout(() => setPlayed((n) => n + 1), 700);
    return () => window.clearTimeout(timer);
  }, [status, played, line, finish]);

  useEffect(() => {
    if (hint === 0 || status === 'solved' || status === 'shown') return;
    clean.current = false;
    const next = line[played];
    if (next && played % 2 === 1) setHintAt(next.slice(0, 2));
  }, [hint]); // eslint-disable-line react-hooks/exhaustive-deps

  const tryMove = (from: string, to: string, promo?: string) => {
    const expected = line[played];
    const given = from + to + (promo ?? '');
    const test = new Chess(chess.fen());
    let san: string;
    try {
      san = test.move({ from, to, promotion: promo }).san;
    } catch {
      return setSyncKey((key) => key + 1);
    }
    setHintAt(null);
    // Qualquer lance que dê mate vale, mesmo que não seja o da lista.
    const mates = test.isCheckmate() || (accept?.includes(given) ?? false);
    const right = given === expected || mates;
    setVerdict({ at: to, ok: right, end: mates || (right && played + 1 >= line.length), brilliant: right && !hurry && isSacrifice(chess.fen(), from, to, promo) });
    if (given !== expected && !mates) {
      clean.current = false;
      setStatus('wrong');
      setSyncKey((key) => key + 1);
      if (onWrong) {
        setVerdict(null); // o ✗ vem com a demonstração
        onWrong(chess.fen(), given);
      }
      return;
    }
    if (sound) playMove(san);
    if (given !== expected || played + 1 >= line.length) {
      // Mate alternativo ou último lance: resolvido. Para o mate alternativo, o tabuleiro mostra o lance jogado.
      if (given !== expected) setLine([...line.slice(0, played), given]);
      setPlayed(played + 1);
      setStatus('solved');
      finish(true);
      return;
    }
    setStatus('next');
    setPlayed(played + 1);
  };

  const shown = useMemo(() => (demo ? new Chess(demo.fen) : chess), [demo, chess]);
  const myTurn = !demo && played % 2 === 1 && played < line.length && (status === 'playing' || status === 'next' || status === 'wrong');
  const dests = useMemo(() => destsOf(chess), [chess]);
  const shapes = useMemo<BoardShape[]>(() => (hintAt ? [{ at: hintAt, brush: 'yellow' }] : []), [hintAt]);

  return (
    <>
      <Board
        fen={shown.fen()}
        orientation={side}
        turn={shown.turn() as Side}
        movable={myTurn ? side : undefined}
        dests={dests}
        lastMove={demo ? demo.last : last}
        check={shown.inCheck()}
        coordinates={settings.coordinates}
        syncKey={syncKey}
        shapes={demo ? undefined : shapes}
        verdict={demo ? demo.verdict : upTo === played ? verdict : null}
        mate={shown.isCheckmate()}
        intro={side}
        onMove={(from, to) => (isPromotion(chess, from, to) ? setPromotion({ from, to }) : tryMove(from, to))}
      />
      {promotion && (
        <PromotionPicker
          side={side}
          onCancel={() => {
            setPromotion(null);
            setSyncKey((key) => key + 1);
          }}
          onPick={(piece) => {
            const { from, to } = promotion;
            setPromotion(null);
            tryMove(from, to, piece);
          }}
        />
      )}
    </>
  );
}
