import { Chess } from 'chess.js';
import type { Side } from '../chess/clock';
import type { MoveInput } from '../chess/game';
import { buildPgn, parsePgn } from '../chess/pgn';
import { moveNumberOf } from '../chess/position';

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

/** Os lances com os outros caminhos entre parênteses, como manda o PGN. O primeiro caminho é o principal. */
function withVariations(startFen: string, paths: ReadonlyArray<readonly string[]>, ply = 1, fresh = true): string {
  const head = paths[0]?.[0];
  if (!head) return '';
  const { number, side } = moveNumberOf(startFen, ply);
  const rest = paths.filter((path) => path[0] === head).map((path) => path.slice(1));
  const others = [...new Set(paths.map((path) => path[0]))].filter((san) => san && san !== head);
  const text = [
    side === 'w' ? `${number}. ${head}` : fresh ? `${number}... ${head}` : head,
    ...others.map((san) => `(${withVariations(startFen, paths.filter((path) => path[0] === san), ply)})`),
    withVariations(startFen, rest.filter((path) => path.length > 0), ply + 1, others.length > 0),
  ];
  return text.filter(Boolean).join(' ');
}

/** O PGN da análise, com todos os caminhos. */
export function studyPgn(study: Study, headers: Record<string, string> = {}): string {
  const base = buildPgn(study.lines[0], { ...headers, ...(study.startFen === START ? {} : { FEN: study.startFen }) });
  if (study.lines.length < 2) return base;
  const top = base.split(/\n\n/)[0];
  return `${top.startsWith('[') ? `${top}\n\n` : ''}${withVariations(study.startFen, study.lines)} ${headers.Result ?? '*'}`;
}

/** Caminhos demais só atrapalham a tela. */
const MAX_LINES = 40;

/** Os caminhos de um PGN: o principal e os que vêm entre parênteses. Lança erro se o principal não puder ser lido. */
export function studyFromPgn(text: string): Pick<Study, 'startFen' | 'lines'> {
  const parsed = parsePgn(text);
  const main = parsed.moves.map((move) => move.san);
  const lines = [main];
  const moves = text
    .replace(/^\s*\[[^\n]*\]\s*$/gm, '')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/;[^\n]*/g, ' ');
  if (!moves.includes('(')) return { startFen: parsed.startFen, lines };
  try {
    const stack: string[][] = [];
    let path: string[] = [];
    let position = new Chess(parsed.startFen);
    const back = (to: string[]) => {
      path = to;
      position = new Chess(parsed.startFen);
      for (const san of path) position.move(san);
    };
    for (const [token] of moves.replace(/\d+\.+/g, ' ').matchAll(/[()]|[^\s()]+/g)) {
      if (token === '(') {
        stack.push(path);
        back(path.slice(0, -1));
      } else if (token === ')') {
        if (lines.length < MAX_LINES && !lines.some((line) => shared(line, path) === path.length)) lines.push(path);
        back(stack.pop() ?? []);
      } else if (/^[a-hKQRBNO0]/.test(token) && !/^(0-1|1-0)$/.test(token)) {
        path = [...path, position.move(token.replace(/[!?]+$/, '').replace(/0/g, 'O')).san];
      }
    }
  } catch {
    // variante escrita de um jeito que não dá para ler: ficam as que já entraram
  }
  return { startFen: parsed.startFen, lines };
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
