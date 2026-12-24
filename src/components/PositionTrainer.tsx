import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useI18n, type Text } from '../i18n';
import { StepRunner } from '../learn/StepRunner';
import type { PlayStep } from '../learn/types';
import { MiniBoard } from './MiniBoard';
import { logActivity, type Activity } from '../progress/day';
import { listData, updateData } from '../storage/data';

interface Item {
  id: string;
  name: Text;
  text: Text;
  fen: string;
  goal: PlayStep['goal'];
  maxMoves: number;
  idea: Text;
}

interface PositionRecord {
  wins: number;
  tries: number;
  at: number;
}

interface Props {
  title: string;
  help: string;
  /** endereço da lista; cada posição fica em `${path}/${id}` */
  path: string;
  /** começo da chave do resultado em "train" */
  store: string;
  activity: Activity;
  groups: Array<{ title?: string; items: readonly Item[] }>;
  /** o que aparece embaixo do nome na lista */
  note: (item: Item) => string;
}

/** Posições para jogar contra o motor até cumprir o objetivo: a lista e o treino de cada uma. */
export function PositionTrainer({ title, help, path, store, activity, groups, note }: Props) {
  const { t, tx } = useI18n();
  const { id } = useParams();
  const navigate = useNavigate();
  const [records, setRecords] = useState<Map<string, PositionRecord>>(new Map());
  const [round, setRound] = useState(0);
  const prefix = `${store}:`;

  useEffect(() => {
    void listData<PositionRecord>('train').then((rows) =>
      setRecords(new Map(rows.filter(([key]) => key.startsWith(prefix)).map(([key, value]) => [key.slice(prefix.length), value]))),
    );
  }, [id, round, prefix]);

  const items = groups.flatMap((group) => group.items);
  const current = items.find((item) => item.id === id);
  if (current) {
    const step: PlayStep = { type: 'play', fen: current.fen, text: current.text, goal: current.goal, maxMoves: current.maxMoves, explain: current.idea, tablebase: true };
    const next = items[items.indexOf(current) + 1];
    return (
      <StepRunner
        key={`${current.id}:${round}`}
        steps={[step]}
        mode="learn"
        title={tx(current.name)}
        label={title}
        exitLabel={title}
        onExit={() => navigate(path)}
        onFinish={([clean]) => {
          void updateData<PositionRecord>('train', prefix + current.id, { wins: 0, tries: 0, at: 0 }, (old) => ({ wins: old.wins + (clean ? 1 : 0), tries: old.tries + 1, at: Date.now() }));
          void logActivity(activity);
          navigate(next ? `${path}/${next.id}` : path);
          setRound((n) => n + 1);
        }}
      />
    );
  }

  return (
    <div className="page">
      <Link className="backlink" to="/treinar">
        ‹ {t('nav.train')}
      </Link>
      <header className="page__header">
        <h1 className="page__title">{title}</h1>
      </header>
      <p className="lede">{help}</p>
      {groups.map((group, index) => (
        <section key={index} className={group.title ? 'themes' : undefined}>
          {group.title && <h2 className="themes__title">{group.title}</h2>}
          <ul className="cartas">
            {group.items.map((item) => {
              const record = records.get(item.id);
              return (
                <li key={item.id}>
                  <Link className="carta" to={`${path}/${item.id}`}>
                    <MiniBoard fen={item.fen} orientation={item.fen.split(' ')[1] === 'b' ? 'b' : 'w'} />
                    <span className="carta__texto">
                    <strong>
                      {tx(item.name)} {record && record.wins > 0 && <span className="tag tag--best">{t('endgames.done', { n: record.wins })}</span>}
                    </strong>
                    <span>{note(item)}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
