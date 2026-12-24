import { useMemo, useRef, useState, type ReactNode } from 'react';
import { PathStrip } from '../components/PathStrip';
import { useI18n } from '../i18n';
import { facing } from './firstBoard';
import { park, parked, unpark } from './parked';
import { StepChrome, StepView, type Mode } from './steps';
import type { Step } from './types';

interface Props {
  steps: readonly Step[];
  mode: Mode;
  title: string;
  /** rótulo acima do título ("Prova", "Revisão") */
  label?: string;
  onExit: () => void;
  exitLabel: string;
  /** um resultado por passo: acertou de primeira? */
  onFinish: (results: boolean[]) => void;
  extra?: ReactNode;
  /** com um nome aqui, sair no meio não perde nada: ao voltar, continua do mesmo passo */
  saveAs?: string;
  /** semente do sorteio, guardada junto para a volta encontrar as mesmas perguntas */
  seed?: number;
  /** termina antes do último passo, quando os resultados já bastam */
  enough?: (results: readonly boolean[]) => boolean;
  /** mostra "Não sei" nas perguntas (nivelamento) */
  canPass?: boolean;
}

/** Conduz uma lista de passos, um por vez, e junta os resultados. */
export function StepRunner({ steps, mode, title, label, onExit, exitLabel, onFinish, extra, saveAs, seed, enough, canPass = false }: Props) {
  const { t } = useI18n();
  const [saved] = useState(() => (saveAs ? parked(saveAs, steps.length) : null));
  /** até onde a pessoa chegou */
  const [index, setIndex] = useState(saved?.index ?? 0);
  /** o passo na tela; fica atrás de `index` quando ela volta para reler */
  const [view, setView] = useState(index);
  const results = useRef<boolean[]>(saved?.results ?? []);

  const step = steps[view];
  // O tabuleiro virou em relação ao último passo que tinha posição.
  const side = step && facing(step);
  const before = steps.slice(0, view).map(facing).findLast(Boolean) ?? 'w';
  const turned = steps.length > 1 && side && side !== before ? side : undefined;

  const finish = (correct: boolean) => {
    // Reler um passo não muda o que já valeu.
    if (view < index) return setView(view + 1);
    results.current[index] = correct;
    const done = results.current.slice(0, index + 1);
    if (index + 1 >= steps.length || enough?.(done)) {
      if (saveAs) unpark(saveAs);
      onFinish(done);
    } else {
      if (saveAs) park(saveAs, index + 1, done, steps.length, seed);
      setIndex(index + 1);
      setView(index + 1);
    }
  };

  const chrome = useMemo(
    () => ({
      place: t('learn.stepOf', { n: view + 1, total: steps.length }),
      turned,
      canPass,
      head: (
        <header className="lesson__head">
          <button type="button" className="backlink" onClick={onExit}>
            ‹ {exitLabel}
          </button>
          <h1 className="lesson__title">
            {label && <span className="lesson__label">{label}</span>}
            {title}
          </h1>
          <div className="lesson__progress">
            <PathStrip index={view} total={steps.length} label={t('learn.progress')} />
            <span>
              {view + 1} / {steps.length}
            </span>
          </div>
          {mode === 'learn' && steps.length > 1 && index > 0 && (
            <div className="lesson__passos">
              <button type="button" className="btn btn--quiet" disabled={view === 0} onClick={() => setView(view - 1)}>
                ‹ <span>{t('learn.previous')}</span>
              </button>
              {view < index && (
                <button type="button" className="btn btn--quiet" onClick={() => setView(view + 1)}>
                  <span>{t('learn.following')}</span> ›
                </button>
              )}
            </div>
          )}
          {extra}
        </header>
      ),
    }),
    [view, index, steps.length, title, label, exitLabel, onExit, extra, mode, turned, canPass, t],
  );

  if (!step) return null;

  return (
    <StepChrome.Provider value={chrome}>
      <StepView key={view} step={step} mode={mode} onDone={finish} />
    </StepChrome.Provider>
  );
}
