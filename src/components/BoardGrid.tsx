import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Side } from '../chess/clock';
import { useI18n, type I18n, type MessageKey } from '../i18n';

const FILES = [...'abcdefgh'];
const RANKS = [8, 7, 6, 5, 4, 3, 2, 1];

/** Peça de cada casa ocupada, só com a parte do tabuleiro do FEN: "e4" -> "wp". */
export function piecesOf(fen: string): Map<string, string> {
  const out = new Map<string, string>();
  fen
    .split(' ')[0]
    .split('/')
    .forEach((row, i) => {
      let file = 0;
      for (const char of row) {
        if (/\d/.test(char)) file += Number(char);
        else out.set(`${FILES[file++]}${8 - i}`, (char === char.toUpperCase() ? 'w' : 'b') + char.toLowerCase());
      }
    });
  return out;
}

export interface Change {
  fen: string;
  lastMove?: readonly [string, string];
  check?: boolean;
  mate?: boolean;
  /** é a vez de quem está usando este tabuleiro */
  yourTurn?: boolean;
}

/** O que mudou no tabuleiro, em palavras, para quem não vê as peças andarem. Vazio se não foi um lance. */
export function describeChange({ t }: Pick<I18n, 't'>, before: string, { fen, lastMove, check, mate, yourTurn }: Change): string {
  if (!lastMove) return '';
  const [from, to] = lastMove;
  const old = piecesOf(before);
  const piece = piecesOf(fen).get(to);
  // Voltar um lance também muda a posição, mas ninguém jogou nada agora.
  if (!piece || old.get(from)?.[0] !== piece[0]) return '';
  const taken = old.get(to);
  return [
    t(taken ? 'spoken.capture' : 'spoken.move', { piece: t(`spoken.${old.get(from)}` as MessageKey), from, to, taken: taken ? t(`spoken.${taken}` as MessageKey) : '' }),
    mate ? t('spoken.mate') : check ? t('spoken.check') : '',
    yourTurn && !mate ? t('spoken.yourTurn') : '',
  ]
    .filter(Boolean)
    .join(' ');
}

interface Props {
  fen: string;
  orientation: Side;
  /** às cegas: só o nome das casas */
  blind?: boolean;
  dests?: ReadonlyMap<string, readonly string[]>;
  /** escolhe a casa, como um toque; devolve a que ficou escolhida */
  onPick: (square: string) => string | undefined;
  onCancel: () => void;
}

/**
 * As 64 casas com nome, por cima do tabuleiro desenhado, para o teclado e o leitor de tela. Não recebe mouse nem toque:
 * eles atravessam e chegam ao tabuleiro. Uma parada só no Tab; dentro dele, as setas andam de casa em casa.
 */
export const BoardGrid = memo(function BoardGrid({ fen, orientation, blind, dests, onPick, onCancel }: Props) {
  const { t } = useI18n();
  const [at, setAt] = useState(orientation === 'w' ? 'e2' : 'e7');
  const [picked, setPicked] = useState<string>();
  const [said, setSaid] = useState('');
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setPicked(undefined);
    setSaid('');
  }, [fen]);
  const pieces = useMemo(() => (blind ? new Map<string, string>() : piecesOf(fen)), [fen, blind]);
  const files = orientation === 'w' ? FILES : [...FILES].reverse();
  const ranks = orientation === 'w' ? RANKS : [...RANKS].reverse();
  const targets = picked && !blind ? (dests?.get(picked) ?? []) : [];

  const pick = (square: string) => {
    const now = onPick(square);
    setPicked(now);
    const piece = now && pieces.get(now);
    const to = (now && dests?.get(now)) || [];
    setSaid(!piece ? '' : to.length > 0 ? t('grid.picked', { piece: t(`spoken.${piece}` as MessageKey), square: now, moves: to.join(', ') }) : t('grid.pickedNone', { piece: t(`spoken.${piece}` as MessageKey), square: now }));
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const [x, y] = [files.indexOf(at[0]), ranks.indexOf(Number(at[1]))];
    const go = (column: number, row: number) => {
      const square = `${files[Math.max(0, Math.min(7, column))]}${ranks[Math.max(0, Math.min(7, row))]}`;
      setAt(square);
      root.current?.querySelector<HTMLElement>(`[data-square="${square}"]`)?.focus();
    };
    if (event.key === 'ArrowLeft') go(x - 1, y);
    else if (event.key === 'ArrowRight') go(x + 1, y);
    else if (event.key === 'ArrowUp') go(x, y - 1);
    else if (event.key === 'ArrowDown') go(x, y + 1);
    else if (event.key === 'Home') go(0, y);
    else if (event.key === 'End') go(7, y);
    else if (event.key === 'Enter' || event.key === ' ') pick(at);
    else if (event.key === 'Escape' && picked) {
      onCancel();
      setPicked(undefined);
      setSaid('');
    } else return;
    event.preventDefault();
    event.stopPropagation(); // na tela, as mesmas setas passam os lances da partida
  };

  return (
    <>
      <div ref={root} className="casas" role="grid" aria-label={t('grid.label')} onKeyDown={onKey}>
        {ranks.map((rank) => (
          <div key={rank} className="casas__fila" role="row">
            {files.map((file) => {
              const square = `${file}${rank}`;
              const piece = pieces.get(square);
              const words = [blind ? square : t(piece ? 'grid.piece' : 'grid.empty', { square, piece: piece ? t(`spoken.${piece}` as MessageKey) : '' }), targets.includes(square) ? t('grid.target') : ''];
              return (
                <div
                  key={square}
                  className="casas__casa"
                  role="gridcell"
                  data-square={square}
                  tabIndex={square === at ? 0 : -1}
                  aria-selected={square === picked}
                  aria-label={words.filter(Boolean).join(', ')}
                  onFocus={() => setAt(square)}
                  // toque duplo do leitor de tela no celular
                  onClick={() => pick(square)}
                />
              );
            })}
          </div>
        ))}
      </div>
      <p className="visually-hidden" role="status">
        {said}
      </p>
    </>
  );
});
