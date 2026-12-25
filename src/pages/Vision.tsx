import { useEffect, useMemo, useRef, useState } from 'react';
import { Painel } from '../components/Painel';
import { Link } from 'react-router-dom';
import { Board } from '../components/Board';
import type { Side } from '../chess/clock';
import { useI18n } from '../i18n';
import { logActivity } from '../progress/day';
import { getData, putData } from '../storage/data';

type Mode = 'square' | 'color' | 'follow';
const MODES: Mode[] = ['square', 'color', 'follow'];
const FILES = 'abcdefgh';
const SECONDS = 30;
const EMPTY = '8/8/8/8/8/8/8/8 w - - 0 1';

const randomSquare = () => FILES[Math.floor(Math.random() * 8)] + (1 + Math.floor(Math.random() * 8));
const isLight = (square: string) => (FILES.indexOf(square[0]) + Number(square[1])) % 2 === 0;

const STEPS: Record<string, Array<[number, number]>> = {
  N: [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]],
  B: [[1, 1], [2, 2], [3, 3], [-1, -1], [-2, -2], [1, -1], [2, -2], [-1, 1], [-2, 2], [-3, 3], [3, -3], [-3, -3]],
  R: [[0, 1], [0, 2], [0, 3], [0, -1], [0, -2], [0, -3], [1, 0], [2, 0], [3, 0], [-1, 0], [-2, 0], [-3, 0]],
};

/** Uma peça sozinha no tabuleiro faz alguns lances; onde ela termina? */
function followTask(length: number): { piece: string; start: string; moves: string[]; end: string } {
  const piece = 'NBR'[Math.floor(Math.random() * 3)];
  let square = randomSquare();
  const start = square;
  const moves: string[] = [];
  while (moves.length < length) {
    const options = STEPS[piece]
      .map(([df, dr]) => [FILES.indexOf(square[0]) + df, Number(square[1]) + dr])
      .filter(([f, r]) => f >= 0 && f < 8 && r >= 1 && r <= 8)
      .map(([f, r]) => FILES[f] + r)
      .filter((to) => to !== start && !moves.includes(piece + to));
    if (options.length === 0) return followTask(length);
    square = options[Math.floor(Math.random() * options.length)];
    moves.push(piece + square);
  }
  return { piece, start, moves, end: square };
}

/** Visão de tabuleiro: achar casas pelo nome, saber a cor delas e seguir uma peça de cabeça. */
export default function VisionPage() {
  const { t, san, count } = useI18n();
  const [mode, setMode] = useState<Mode>('square');
  const [side, setSide] = useState<Side>('w');
  const [running, setRunning] = useState(false);
  /** sem relógio: para aprender com calma; não entra no recorde */
  const [calm, setCalm] = useState(false);
  const [left, setLeft] = useState(SECONDS);
  const [score, setScore] = useState(0);
  const [wrong, setWrong] = useState(0);
  const [round, setRound] = useState(0);
  const [flash, setFlash] = useState<{ square: string; ok: boolean; /** a casa certa */ right: string; text?: string } | null>(null);
  const [best, setBest] = useState<Record<string, number>>({});
  const scoreRef = useRef(0);
  // Em "Clara ou escura" quem chuta acerta metade: cada erro desconta um acerto do recorde.
  const net = Math.max(0, score - wrong);
  scoreRef.current = net;

  useEffect(() => {
    void getData<Record<string, number>>('train', 'vision').then((saved) => setBest(saved ?? {}));
  }, []);

  const target = useMemo(() => randomSquare(), [round, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const follow = useMemo(() => followTask(Math.min(2 + Math.floor(score / 2), 6)), [round, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!running || calm) return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      const remaining = SECONDS - Math.floor((Date.now() - started) / 1000);
      setLeft(Math.max(0, remaining));
      if (remaining <= 0) {
        window.clearInterval(timer);
        setRunning(false);
        const final = scoreRef.current;
        setBest((old) => {
          if (final <= (old[mode] ?? 0)) return old;
          const next = { ...old, [mode]: final };
          void putData('train', 'vision', next);
          return next;
        });
        if (final > 0) void logActivity('drills');
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [running, mode, calm]);

  const finish = () => {
    setRunning(false);
    setLeft(0);
    if (score > 0) void logActivity('drills');
  };

  const start = () => {
    setScore(0);
    setWrong(0);
    setLeft(SECONDS);
    setFlash(null);
    setRound((n) => n + 1);
    setRunning(true);
  };

  const answer = (ok: boolean, square: string, right: string) => {
    if (!running) return;
    if (ok) setScore((n) => n + 1);
    else setWrong((n) => n + 1);
    const text = ok ? undefined : mode === 'color' ? t(isLight(right) ? 'vision.isLight' : 'vision.isDark', { square: right }) : t('vision.was', { square: right });
    setFlash({ square, ok, right, text });
    setRound((n) => n + 1);
  };

  const marks = useMemo(() => (flash ? new Map([[flash.right, 'pick-ok'], ...(flash.ok ? [] : [[flash.square, 'pick-bad'] as const])]) : undefined), [flash]);
  const over = !running && left === 0;
  const prompt = mode === 'follow' ? null : target;

  return (
    <div className="play lesson">
      <section className="play__stage">
        <div className="play__board play__board--blank">
          <Board
            fen={EMPTY}
            orientation={side}
            turn="w"
            coordinates={false}
            marks={marks}
            onSelect={(square) => {
              if (mode === 'square') answer(square === target, square, target);
              if (mode === 'follow') answer(square === follow.end, square, follow.end);
            }}
          />
        </div>
        {running && (
          <div className="movebar movebar--vision">
            <p className="rush__stats">
              {!calm && (
                <span>
                  {t('vision.time')} <strong>{left}s</strong>
                </span>
              )}
              <span>
                {t('vision.score')} <strong>{score}</strong>
              </span>
              <span role="status">{flash?.text}</span>
            </p>
            {prompt && <p className="vision__prompt">{prompt}</p>}
            {mode === 'color' && (
              <div className="actions">
                <button type="button" className="btn btn--large" onClick={() => answer(isLight(target), target, target)}>
                  {t('vision.light')}
                </button>
                <button type="button" className="btn btn--large vision__dark" onClick={() => answer(!isLight(target), target, target)}>
                  {t('vision.dark')}
                </button>
              </div>
            )}
            {mode === 'follow' && (
              <p className="lesson__text">
                {t(`vision.piece.${follow.piece as 'N' | 'B' | 'R'}`, { square: follow.start })} <strong>{san(follow.moves.join(' '))}</strong>
                <br />
                {t('vision.where')}
              </p>
            )}
            {calm && (
              <button type="button" className="btn" onClick={finish}>
                {t('vision.stop')}
              </button>
            )}
          </div>
        )}
      </section>
      <Painel
        main={!running}
        options={!running}
        head={
            <header className="lesson__head">
              <Link className="backlink" to="/treinar">
                ‹ {t('nav.train')}
              </Link>
              <h1 className="lesson__title">{t('vision.title')}</h1>
            </header>
        }
      >
        {!running && (
          <>
            <fieldset className="field">
              <legend>{t('vision.mode')}</legend>
              <div className="segmented">
                {MODES.map((value) => (
                  <label key={value} className="segmented__option">
                    <input type="radio" name="vision-mode" checked={mode === value} onChange={() => { setMode(value); setLeft(SECONDS); }} />
                    <span>{t(`vision.mode.${value}`)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="field">
              <legend>{t('vision.side')}</legend>
              <div className="segmented">
                {(['w', 'b'] as const).map((value) => (
                  <label key={value} className="segmented__option">
                    <input type="radio" name="vision-side" checked={side === value} onChange={() => setSide(value)} />
                    <span>{t(`side.${value}`)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="switch">
              <input type="checkbox" checked={calm} onChange={(event) => { setCalm(event.target.checked); setLeft(SECONDS); }} />
              <span>{t('vision.calm')}</span>
            </label>
            <p className="lesson__text">
              {t(`vision.help.${mode}`)} {t(calm ? 'vision.calmHelp' : 'vision.timed')}
            </p>
            {over && (
              <p className="scorecard">
                <span className="scorecard__number">{net}</span>
                {count('vision.result', wrong, { score })}
                {wrong > 0 && <span>{t('vision.net', { n: net })}</span>}
              </p>
            )}
            <p className="field__note">{t('vision.best', { n: best[mode] ?? 0 })}</p>
            <div className="actions">
              <button type="button" className="btn btn--primary btn--large" onClick={start}>
                {t(over ? 'vision.again' : 'home.start')}
              </button>
            </div>
          </>
        )}
      </Painel>
    </div>
  );
}
