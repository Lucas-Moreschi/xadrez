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
  { path: '/jogar', id: 'play', terms: ['rating', 'rhythm', 'increment'] },
  { path: '/partidas', id: 'games', terms: ['blunder', 'accuracy', 'pgn'] },
  { path: '/analise', id: 'analysis', terms: ['engine', 'evaluation'] },
  { path: '/evoluir', id: 'progress', terms: ['rating', 'accuracy'] },
];

/** A ajuda da tela aberta: vale o endereço mais específico. Dentro de uma lição ou partida não há ajuda. */
export function areaOf(pathname: string): Area | undefined {
  if (/^\/(aprender|partidas)\/./.test(pathname)) return undefined;
  return AREAS.filter((area) => pathname === area.path || pathname.startsWith(`${area.path}/`)).sort((a, b) => b.path.length - a.path.length)[0];
}

const KEY = 'xadrez.ajuda';

export function seenHelp(): string[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}
export function markHelpSeen(id: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...new Set([...seenHelp(), id])]));
  } catch {
    // sem armazenamento: a explicação aparece de novo na próxima vez
  }
}

/** Bilhete que explica a tela. Abre sozinho na primeira visita e pelo botão "Como funciona" depois. */
export function AreaHelp({ area, onClose }: { area: Area; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <aside className="help" id="ajuda" aria-label={t('help.button')}>
      <h2 className="help__title">{t(`help.${area.id}.title`)}</h2>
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
      <button type="button" className="btn" onClick={onClose}>
        {t('help.close')}
      </button>
    </aside>
  );
}
