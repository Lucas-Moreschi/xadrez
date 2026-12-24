import { useEffect, useRef } from 'react';
import { useI18n, type MessageKey } from '../i18n';

type HelpKey = MessageKey extends infer K ? (K extends `help.${infer Id}.title` ? Id : never) : never;

interface Area {
  path: string;
  id: HelpKey;
  /** palavras de xadrez que aparecem na tela e que um iniciante não conhece */
  terms?: Term[];
}
type Term = MessageKey extends infer K ? (K extends `term.${infer Id}.name` ? Id : never) : never;

const AREAS: Area[] = [
  { path: '/aprender', id: 'learn', terms: ['rating', 'review'] },
  { path: '/treinar', id: 'train', terms: ['tactic', 'opening', 'endgame'] },
  { path: '/treinar/problemas', id: 'puzzles', terms: ['tactic', 'rating'] },
  { path: '/treinar/corrida', id: 'rush' },
  { path: '/treinar/erros', id: 'mistakes' },
  { path: '/treinar/aberturas', id: 'openings', terms: ['opening', 'repertoire'] },
  { path: '/treinar/finais', id: 'endgames', terms: ['endgame'] },
  { path: '/treinar/posicoes', id: 'positions' },
  { path: '/treinar/calculo', id: 'calc' },
  { path: '/treinar/visao', id: 'vision', terms: ['coordinate'] },
  { path: '/treinar/adivinhe', id: 'guess' },
  { path: '/treinar/solto', id: 'solto' },
  { path: '/treinar/capturar', id: 'capturar' },
  { path: '/treinar/ameaca', id: 'ameaca' },
  { path: '/jogar', id: 'play', terms: ['rating', 'rhythm', 'increment'] },
  { path: '/partidas', id: 'games', terms: ['blunder', 'accuracy', 'pgn'] },
  { path: '/analise', id: 'analysis', terms: ['engine', 'evaluation'] },
  { path: '/evoluir', id: 'progress', terms: ['rating', 'accuracy'] },
];

const INSIDE: Record<string, Area> = {
  aprender: { path: '/aprender/', id: 'lesson', terms: ['review'] },
  partidas: { path: '/partidas/', id: 'review', terms: ['accuracy', 'evaluation', 'blunder'] },
};

/** A ajuda da tela aberta: vale o endereço mais específico. Lição e revisão de partida têm ajuda própria. */
export function areaOf(pathname: string): Area | undefined {
  // O teste de nível é uma tela só de perguntas, que já se explica.
  if (pathname === '/aprender/nivelamento') return undefined;
  const inside = /^\/(aprender|partidas)\/./.exec(pathname);
  if (inside) return INSIDE[inside[1]];
  return AREAS.filter((area) => pathname === area.path || pathname.startsWith(`${area.path}/`)).sort((a, b) => b.path.length - a.path.length)[0];
}

/** Explicação da tela, por cima de tudo. Só abre quando a pessoa pede, no botão de dúvida. */
export function AreaHelp({ area, onClose }: { area: Area; onClose: () => void }) {
  const { t } = useI18n();
  const box = useRef<HTMLDialogElement>(null);
  // showModal prende o foco, fecha com Esc e devolve o foco ao botão.
  useEffect(() => box.current?.showModal(), []);
  return (
    <dialog ref={box} className="help" aria-labelledby="ajuda-titulo" onClose={onClose} onClick={(event) => event.target === event.currentTarget && event.currentTarget.close()}>
      <div className="help__corpo">
        <h2 id="ajuda-titulo" className="help__title">
          {t(`help.${area.id}.title`)}
        </h2>
        <p>{t(`help.${area.id}.text`)}</p>
        {area.terms && (
          <dl className="help__terms">
            {area.terms.map((term) => (
              <div key={term}>
                <dt>{t(`term.${term}.name`)}</dt>
                <dd>{t(`term.${term}.text`)}</dd>
              </div>
            ))}
          </dl>
        )}
        <button type="button" className="btn" onClick={() => box.current?.close()}>
          {t('help.close')}
        </button>
      </div>
    </dialog>
  );
}
