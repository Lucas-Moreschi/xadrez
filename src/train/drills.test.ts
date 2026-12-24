import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { describe, expect, it, vi } from 'vitest';
import { capturesOf, isSafe, looseSquares, passTurn, pickRound, pieceCount, VALUE, type Drills } from './drills';

// São centenas de posições conferidas lance a lance.
vi.setConfig({ testTimeout: 60_000 });

const drills = JSON.parse(readFileSync('public/puzzles/drills.json', 'utf8')) as Drills;
const play = (fen: string, uci: string) => {
  const chess = new Chess(fen);
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return chess;
};

describe('regra das peças soltas', () => {
  it('peça sem defesa é solta; peça defendida não', () => {
    expect(looseSquares('4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1')).toEqual(['d5']);
    expect(looseSquares('4k3/8/4p3/3n4/8/8/8/3RK3 w - - 0 1')).toEqual([]);
  });
  it('defesa cravada no rei não conta como defesa', () => {
    // o cavalo de e7 está cravado pela torre de e1
    expect(looseSquares('4k3/4n3/8/3b4/8/8/8/3QRK2 w - - 0 1')).toEqual(['d5']);
  });
  it('posição discutível fica de fora', () => {
    expect(looseSquares('4k3/8/8/3p4/8/8/8/3RK3 w - - 0 1')).toBeNull(); // peão solto
    expect(looseSquares('4k3/8/4p3/3q4/8/4N3/8/4K3 w - - 0 1')).toBeNull(); // troca boa numa casa defendida
  });
  it('passar a vez só vale fora do xeque', () => {
    expect(passTurn('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1')).toBeNull();
    expect(passTurn('4k3/8/8/8/8/8/3r4/K7 w - - 0 1')).toContain(' b ');
  });
});

describe('posições dos treinos', () => {
  it('há variedade e nenhuma posição repetida', () => {
    for (const kind of ['loose', 'safe', 'threat', 'quiet'] as const) {
      const fens = drills[kind].map((item) => item.fen);
      expect(fens.length, kind).toBeGreaterThanOrEqual(150);
      expect(new Set(fens).size, kind).toBe(fens.length);
    }
  });
  it('a resposta de "O que está solto?" é a da regra, e há o que descartar', () => {
    for (const { fen, answer } of drills.loose) {
      expect([...looseSquares(fen)!].sort(), fen).toEqual([...answer].sort());
      expect(answer.length).toBeGreaterThan(0);
      expect(capturesOf(fen).some((capture) => !answer.includes(capture.to)), fen).toBe(true);
    }
  });
  it('"É seguro capturar?" mostra uma captura, e o motivo confere no tabuleiro', () => {
    for (const drill of drills.safe) {
      const capture = capturesOf(drill.fen).find((item) => item.move === drill.move);
      expect(capture, drill.fen).toBeDefined();
      const { recapture, attacker, target } = capture!;
      if (drill.reason === 'gain') expect(recapture && VALUE[target] >= VALUE[attacker] + 2, drill.fen).toBe(true);
      else if (drill.reason === 'defended') expect(recapture && VALUE[attacker] >= VALUE[target] + 2 && drill.line[0].slice(2, 4) === capture!.to, drill.fen).toBe(true);
      else expect(recapture, drill.fen).toBe(false);
      const chess = play(drill.fen, drill.move);
      for (const uci of drill.line) chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      if (drill.reason === 'mate') expect(chess.isCheckmate(), drill.fen).toBe(true);
    }
    const yes = drills.safe.filter(isSafe).length / drills.safe.length;
    expect(yes).toBeGreaterThan(0.4);
    expect(yes).toBeLessThan(0.6);
  });
  it('a ameaça é um mate ou uma captura boa do adversário, e a defesa é legal', () => {
    for (const drill of drills.threat) {
      const passed = passTurn(drill.fen)!;
      expect(passed, drill.fen).not.toBeNull();
      play(drill.fen, drill.defence);
      for (const uci of drill.answer) {
        const after = play(passed, uci);
        if (drill.kind === 'mate') expect(after.isCheckmate(), drill.fen).toBe(true);
        else {
          const capture = capturesOf(passed).find((item) => item.move === uci);
          expect(capture && (!capture.recapture || VALUE[capture.target] >= VALUE[capture.attacker] + 2), drill.fen).toBe(true);
        }
      }
    }
  });
  it('sem golpe: os lances aceitos existem e há lances ruins para evitar', () => {
    for (const drill of drills.quiet) {
      const legal = play(drill.fen, drill.setup).moves({ verbose: true }).map((move) => move.from + move.to + (move.promotion ?? ''));
      expect(drill.good.every((uci) => legal.includes(uci)), drill.fen).toBe(true);
      expect(legal.length - drill.good.length).toBeGreaterThanOrEqual(5);
    }
  });
});

describe('rodada', () => {
  it('quem começa recebe tabuleiros vazios, sem repetir os já vistos', () => {
    const mean = (list: Array<{ fen: string }>) => list.reduce((sum, item) => sum + pieceCount(item.fen), 0) / list.length;
    const first = pickRound(drills.safe, 400, 10, new Set());
    expect(first).toHaveLength(10);
    expect(mean(first)).toBeLessThan(mean(pickRound(drills.safe, 1300, 10, new Set())));
    const again = pickRound(drills.safe, 400, 10, new Set(first.map((item) => item.fen)));
    expect(again.some((item) => first.includes(item))).toBe(false);
  });
});
