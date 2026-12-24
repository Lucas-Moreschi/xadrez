import { useMemo } from 'react';
import { localizeSan, type Lang } from '../chess/notation';
import { useSettings } from '../storage/settings';
import { en as coreEn } from './en';
import { pt as corePt } from './pt';
import * as account from './messages/account';
import * as analysis from './messages/analysis';
import * as bots from './messages/bots';
import * as coach from './messages/coach';
import * as learn from './messages/learn';
import * as guide from './messages/guide';
import * as profile from './messages/profile';
import * as progress from './messages/progress';
import * as drills from './messages/drills';
import * as week from './messages/week';
import * as explain from './messages/explain';
import * as explore from './messages/explore';
import * as tablebase from './messages/tablebase';
import * as blind from './messages/blind';
import * as play from './messages/play';
import * as positions from './messages/positions';
import * as timing from './messages/timing';
import * as train from './messages/train';

// Os textos da interface ficam divididos por área do app. Cada arquivo traz as duas línguas lado a lado,
// e o TypeScript recusa a compilação se faltar uma chave em inglês.
const ptAll = {
  ...corePt,
  ...analysis.pt,
  ...coach.pt,
  ...learn.pt,
  ...train.pt,
  ...drills.pt,
  ...bots.pt,
  ...progress.pt,
  ...profile.pt,
  ...guide.pt,
  ...account.pt,
  ...timing.pt,
  ...week.pt,
  ...explain.pt,
  ...explore.pt,
  ...tablebase.pt,
  ...blind.pt,
  ...positions.pt,
  ...play.pt,
};

export type MessageKey = keyof typeof ptAll;

const enAll: Record<MessageKey, string> = {
  ...coreEn,
  ...analysis.en,
  ...coach.en,
  ...learn.en,
  ...train.en,
  ...drills.en,
  ...bots.en,
  ...progress.en,
  ...profile.en,
  ...guide.en,
  ...account.en,
  ...timing.en,
  ...week.en,
  ...explain.en,
  ...explore.en,
  ...tablebase.en,
  ...blind.en,
  ...positions.en,
  ...play.en,
};

const dictionaries: Record<Lang, Record<MessageKey, string>> = { pt: ptAll, en: enAll };

type Params = Record<string, string | number>;

/** Chaves que têm versão ".one" e ".other", para singular e plural. */
type CountKey = {
  [K in MessageKey]: K extends `${infer Base}.one` ? Base : never;
}[MessageKey];

/** Texto de conteúdo (lições, bots, aberturas) nas duas línguas. */
export interface Text {
  pt: string;
  en: string;
}

export function translate(lang: Lang, key: MessageKey, params?: Params): string {
  const text = dictionaries[lang][key];
  return params ? text.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? '')) : text;
}

/** Troca os lances escritos entre colchetes ("[Nf3]") pela notação do idioma: "Cf3" em português. */
export function localizeMoves(text: string, lang: Lang): string {
  return text.replace(/\[([^\]]+)\]/g, (_, san: string) => localizeSan(san, lang));
}

export interface I18n {
  lang: Lang;
  t: (key: MessageKey, params?: Params) => string;
  /** texto com contagem: escolhe singular ou plural */
  count: (key: CountKey, n: number, vars?: Record<string, string | number>) => string;
  /** lance em notação algébrica, com as letras das peças no idioma do usuário */
  san: (san: string) => string;
  /** texto de conteúdo no idioma do usuário, com os lances entre colchetes já convertidos */
  tx: (text: Text | undefined) => string;
}

export function useI18n(): I18n {
  const { lang } = useSettings().settings;
  return useMemo(
    () => ({
      lang,
      t: (key, params) => translate(lang, key, params),
      count: (key, n, vars) => translate(lang, `${key}.${n === 1 ? 'one' : 'other'}` as MessageKey, { ...vars, n }),
      san: (san) => localizeSan(san, lang),
      tx: (text) => (text ? localizeMoves(text[lang] ?? text.pt, lang) : ''),
    }),
    [lang],
  );
}
