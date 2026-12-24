import { useMemo, useRef, useState, type ReactNode } from 'react';
import { PathStrip } from '../components/PathStrip';
import { useI18n } from '../i18n';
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
}

/** Conduz uma lista de passos, um por vez, e junta os resultados. */
export function StepRunner({ steps, mode, title, label, onExit, exitLabel, onFinish, extra, saveAs }: Props) {
  const { t } = useI18n();
  const [index, setIndex] = useState(() => (saveAs ? parked(saveAs, steps.length)?.index : undefined) ?? 0);
  const results = useRef<boolean[]>((saveAs ? parked(saveAs, steps.length)?.results : undefined) ?? []);

  const chrome = useMemo(
    () => (
      <header className="lesson__head">
        <button type="button" className="backlink" onClick={onExit}>
          ‹ {exitLabel}
        </button>
        <p className="lesson__title">
          {label && <span className="lesson__label">{label}</span>}
          {title}
        </p>
        <div className="lesson__progress">
          <PathStrip index={index} total={steps.length} label={t('learn.progress')} />
          <span>
            {index + 1} / {steps.length}
          </span>
        </div>
        {extra}
      </header>
    ),
    [index, steps.length, title, label, exitLabel, onExit, extra, t],
  );

  const step = steps[index];
  if (!step) return null;

  return (
    <StepChrome.Provider value={chrome}>
      <StepView
        key={index}
        step={step}
        mode={mode}
        onDone={(correct) => {
          results.current[index] = correct;
          if (index + 1 >= steps.length) {
            if (saveAs) unpark(saveAs);
            onFinish(results.current.slice(0, steps.length));
          } else {
            if (saveAs) park(saveAs, index + 1, results.current, steps.length);
            setIndex(index + 1);
          }
        }}
      />
    </StepChrome.Provider>
  );
}
