import { useSyncExternalStore } from 'react';
import { getData, onDataChange, updateData } from './data';
import { cleanProfile, DEFAULT_PROFILE, type Profile } from './profileShape';

export * from './profileShape';

let current: Profile = DEFAULT_PROFILE;
let loaded = false;
/** muda a cada gravação ou leitura nova: uma leitura mais lenta não pode passar por cima dela */
let version = 0;
const listeners = new Set<() => void>();

function show(next: Profile): Profile {
  current = next;
  loaded = true;
  version += 1;
  for (const listener of [...listeners]) listener();
  return current;
}

/** O banco do navegador às vezes perde a conexão por um instante: tenta de novo antes de desistir. */
async function readSaved(): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await getData('profile', 'me');
    } catch (error) {
      if (attempt >= 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100 * 2 ** attempt));
    }
  }
}

async function refresh(): Promise<Profile> {
  const started = ++version;
  const saved = await readSaved();
  return started === version ? show(cleanProfile(saved)) : current;
}

/** O perfil guardado. Se não der para ler, devolve o que tem e tenta de novo na próxima vez, sem dar o padrão por lido. */
export async function loadProfile(): Promise<Profile> {
  return loaded ? current : refresh().catch(() => current);
}

/** Recarrega do banco (depois de mudar em outra aba ou em outro aparelho). */
export const reloadProfile = (): Promise<Profile> => refresh().catch(() => current);

// Outra aba ou a sincronização mexeu no perfil: esta aba passa a mostrar o novo.
onDataChange((ns, _key, origin) => {
  if (ns === 'profile' && origin !== 'here') void reloadProfile();
});

// Uma aba parada em segundo plano pode não receber o aviso: confere ao voltar.
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void reloadProfile());

/** Muda o perfil em cima do que está no banco, na mesma transação. Se não der para ler, nada é gravado. */
export async function updateProfile(change: Partial<Profile> | ((profile: Profile) => Partial<Profile>)): Promise<Profile> {
  const next = await updateData<Profile>('profile', 'me', DEFAULT_PROFILE, (saved) => {
    const now = cleanProfile(saved);
    const patch = typeof change === 'function' ? change(now) : change;
    return Object.keys(patch).length === 0 ? saved : { ...now, ...patch };
  });
  return show(cleanProfile(next));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  void loadProfile();
  return () => listeners.delete(listener);
};

export function useProfile(): Profile {
  return useSyncExternalStore(subscribe, () => current);
}
