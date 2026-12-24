import { Chess } from 'chess.js';
import type { Side } from '../chess/clock';
import type { MoveInput } from '../chess/game';

/** Uma análise em andamento: um ou mais caminhos a partir da mesma posição. */
export interface Study {
  startFen: string;
  /** cada caminho é a lista inteira de lances (SAN), desde a posição inicial */
  lines: string[][];
  /** caminho no tabuleiro */
  active: number;
  /** quantos lances dele estão no tabuleiro */
  cursor: number;
  /** lado que aparece embaixo */
  side: Side;
  /** partida de onde a análise veio */
  gameId?: string;
}

export const START = new Chess().fen();
export const newStudy = (change: Partial<Study> = {}): Study => ({ startFen: START, lines: [[]], active: 0, cursor: 0, side: 'w', ...change });

const shared = (a: readonly string[], b: readonly string[]) => {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
};

/** Joga um lance. No meio de um caminho, um lance diferente abre outro caminho; nada do que já existe é apagado. */
export function playInStudy(study: Study, input: MoveInput): Study {
  const line = study.lines[study.active];
  const position = new Chess(study.startFen);
  for (const san of line.slice(0, study.cursor)) position.move(san);
  let san: string;
  try {
    san = position.move(input).san;
  } catch {
    return study;
  }
  const cursor = study.cursor + 1;
  if (line[study.cursor] === san) return { ...study, cursor };
  const path = [...line.slice(0, study.cursor), san];
  const known = study.lines.findIndex((other) => shared(other, path) === path.length);
  if (known >= 0) return { ...study, active: known, cursor };
  if (study.cursor === line.length) return { ...study, cursor, lines: study.lines.map((other, i) => (i === study.active ? path : other)) };
  return { ...study, cursor, active: study.lines.length, lines: [...study.lines, path] };
}

/** Em que lance um caminho se separa do primeiro. */
export const forkOf = (study: Study, index: number): number => shared(study.lines[0], study.lines[index]);

/** Troca de caminho e para no lance em que ele se separa do atual. */
export function openLine(study: Study, index: number): Study {
  const line = study.lines[index];
  return { ...study, active: index, cursor: Math.min(line.length, shared(line, study.lines[study.active]) + 1) };
}

/** Apaga um caminho. Se era o que estava aberto, volta ao primeiro, no lance da separação. */
export function dropLine(study: Study, index: number): Study {
  if (study.lines.length < 2) return study;
  const lines = study.lines.filter((_, i) => i !== index);
  if (index !== study.active) return { ...study, lines, active: study.active - (index < study.active ? 1 : 0) };
  return { ...study, lines, active: 0, cursor: Math.min(study.cursor, shared(lines[0], study.lines[index])) };
}

const KEY = 'xadrez.analise';
const PREVIOUS = 'xadrez.analise-anterior';

function read(key: string): Study | null {
  try {
    const study = JSON.parse(localStorage.getItem(key) ?? 'null') as Study | null;
    if (!study || !study.lines[study.active]) return null;
    for (const line of study.lines) {
      const position = new Chess(study.startFen);
      for (const san of line) position.move(san); // lança erro se os lances guardados não fizerem sentido
    }
    return study;
  } catch {
    return null;
  }
}

function write(key: string, study: Study) {
  try {
    localStorage.setItem(key, JSON.stringify(study));
  } catch {
    // sem espaço: a análise só não sobrevive à saída da tela
  }
}

const worthKeeping = (study: Study | null): study is Study => study !== null && study.lines.some((line) => line.length > 0);

export const loadStudy = () => read(KEY);
export const saveStudy = (study: Study) => write(KEY, study);
export const previousStudy = () => read(PREVIOUS);
/** Antes de trocar de análise, guarda a que estava aberta: dá para voltar a ela. */
export function setAside(study: Study | null) {
  if (worthKeeping(study)) write(PREVIOUS, study);
}
