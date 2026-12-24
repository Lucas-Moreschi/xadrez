// Conversa com o servidor pequeno (treinador, contas, sincronização). O app funciona sem ele:
// quando não há servidor, as chamadas falham e as telas explicam o que fica indisponível.

const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';
const SESSION_KEY = 'xadrez.sessao';
/** nome de quem estava na conta quando o servidor encerrou a sessão */
const ENDED_KEY = 'xadrez.sessao-encerrada';

export interface Session {
  name: string;
  token: string;
}

export function getSession(): Session | null {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as Session | null;
    return saved && typeof saved.token === 'string' && typeof saved.name === 'string' ? saved : null;
  } catch {
    return null;
  }
}

const sessionListeners = new Set<() => void>();
export function onSessionChange(listener: () => void): () => void {
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
}

const tellSession = () => {
  for (const listener of [...sessionListeners]) listener();
};
// Entrou ou saiu em outra aba.
if (typeof window !== 'undefined') window.addEventListener('storage', (event) => (event.key === SESSION_KEY || event.key === null) && tellSession());

export function setSession(session: Session | null): void {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify({ name: session.name, token: session.token } satisfies Session));
  else localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(ENDED_KEY);
  tellSession();
}

/** A sessão acabou sem a pessoa pedir (saiu pelos outros aparelhos, trocou a senha, ficou meses sem usar). */
export const endedSession = (): string | null => localStorage.getItem(ENDED_KEY);

/** Erro devolvido pelo servidor, com o código curto que as telas traduzem. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}

interface Init {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  /** em nome de quem; sem isto, de quem está na conta agora */
  session?: Session;
}

export async function api(path: string, init: Init = {}): Promise<Response> {
  const session = init.session ?? getSession();
  let response: Response;
  try {
    response = await fetch(`${BASE}/api/${path}`, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers: {
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(session ? { Authorization: `Bearer ${session.token}` } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: init.signal,
    });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new ApiError(0, 'offline');
  }
  if (!response.ok) {
    let code = 'server';
    try {
      const body = (await response.json()) as { error?: string };
      if (typeof body.error === 'string') code = body.error;
    } catch {
      // Sem servidor por trás (hospedagem só de arquivos), a resposta nem é JSON.
      if (response.status === 404) code = 'offline';
    }
    // A sessão guardada não vale mais: sai da conta neste aparelho. Se já é outra, a resposta não é sobre ela.
    if (response.status === 401 && code === 'login' && session && getSession()?.token === session.token) {
      setSession(null);
      localStorage.setItem(ENDED_KEY, session.name);
      tellSession();
    }
    throw new ApiError(response.status, code);
  }
  return response;
}

export async function apiJson<T>(path: string, init?: Init): Promise<T> {
  const response = await api(path, init);
  if (!(response.headers.get('Content-Type') ?? '').includes('json')) throw new ApiError(0, 'offline');
  return (await response.json()) as T;
}

/**
 * A senha nunca sai do aparelho: o servidor recebe só o resultado desta conta, lenta de propósito.
 * Quem roubasse o banco teria de repetir a conta inteira para cada senha chutada.
 */
async function derivePassword(name: string, password: string): Promise<string> {
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', text.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const salt = text.encode(`xadrez:${name.trim().toLowerCase()}`);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 }, key, 256);
  return [...new Uint8Array(bits)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const OBVIOUS = ['12345678', '87654321', 'password', 'senha123', 'senhasenha', 'qwertyui', 'xadrez12', 'xadrezxadrez', 'abcdefgh', 'iloveyou'];
/** Só o aparelho vê a senha, então é aqui que as óbvias são recusadas. */
function checkPassword(name: string, password: string): void {
  if (password.length < 8) throw new ApiError(400, 'badPassword');
  const plain = password.toLowerCase();
  const person = name.trim().toLowerCase();
  const obvious = OBVIOUS.some((word) => plain.startsWith(word) && plain.length < word.length + 4);
  if (obvious || new Set(plain).size < 3 || (person.length > 3 && plain.replace(/[\d\W]+$/, '') === person)) throw new ApiError(400, 'weakPassword');
}

/** Quem entrou e, quando há um código de recuperação novo, o código (o servidor só o mostra uma vez). */
export type SignedIn = Session & { recovery?: string };

/** Entra ou cria a conta. Só quem cria manda o código de convite. */
export async function signIn(mode: 'login' | 'register', form: { name: string; password: string; invite: string }): Promise<SignedIn> {
  if (mode === 'register') checkPassword(form.name, form.password);
  const password = await derivePassword(form.name, form.password);
  return apiJson<SignedIn>(mode, { body: { name: form.name, password, ...(mode === 'register' ? { invite: form.invite } : {}) } });
}

/** Esqueceu a senha: o código de recuperação deixa escolher outra. */
export async function recoverAccount(name: string, code: string, password: string): Promise<SignedIn> {
  checkPassword(name, password);
  return apiJson<SignedIn>('recover', { body: { name, code, password: await derivePassword(name, password) } });
}

export async function changePassword(name: string, current: string, next: string): Promise<void> {
  checkPassword(name, next);
  await apiJson('password', { body: { password: await derivePassword(name, current), next: await derivePassword(name, next) } });
}

/** Gera um código de recuperação novo; o anterior deixa de valer. */
export const newRecoveryCode = async (name: string, password: string): Promise<string> =>
  (await apiJson<{ recovery: string }>('recovery', { body: { password: await derivePassword(name, password) } })).recovery;

export const deleteAccount = async (name: string, password: string): Promise<void> =>
  void (await apiJson('delete-account', { body: { password: await derivePassword(name, password) } }));

export const logoutOthers = async (): Promise<void> => void (await apiJson('logout-others', { body: {} }));

/** Encerra uma sessão no servidor. Sem resposta, ela acaba sozinha depois de meses sem uso. */
export const closeSession = (session: Session | null): void => void (session && api('logout', { body: {}, session }).catch(() => undefined));

export interface ServerStatus {
  hosted: boolean;
  user: string | null;
  coach: 'ready' | 'mock' | 'noKey';
  model: string;
  /** a conta já tem código de recuperação */
  recovery?: boolean;
  /** em quantos aparelhos a conta está aberta */
  devices?: number;
  budget?: { usedToday: number; dailyLimit: number; monthUsd: number; monthlyUsd: number };
}

export const getStatus = (signal?: AbortSignal) => apiJson<ServerStatus>('status', { signal });
