// Conversa com o servidor pequeno (treinador, contas, sincronização). O app funciona sem ele:
// quando não há servidor, as chamadas falham e as telas explicam o que fica indisponível.

const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';
const SESSION_KEY = 'xadrez.sessao';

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

export function setSession(session: Session | null): void {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(SESSION_KEY);
  for (const listener of [...sessionListeners]) listener();
}

/** Erro devolvido pelo servidor, com o código curto que as telas traduzem. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}

export async function api(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<Response> {
  const session = getSession();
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
    // A sessão guardada não vale mais: sai da conta neste aparelho.
    if (response.status === 401 && code === 'login' && session) setSession(null);
    throw new ApiError(response.status, code);
  }
  return response;
}

export async function apiJson<T>(path: string, init?: { method?: string; body?: unknown; signal?: AbortSignal }): Promise<T> {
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

/** Entra ou cria a conta. Só quem cria manda o código de convite. */
export async function signIn(mode: 'login' | 'register', form: { name: string; password: string; invite: string }): Promise<Session> {
  if (mode === 'register' && form.password.length < 8) throw new ApiError(400, 'badPassword');
  const password = await derivePassword(form.name, form.password);
  return apiJson<Session>(mode, { body: { name: form.name, password, ...(mode === 'register' ? { invite: form.invite } : {}) } });
}

export interface ServerStatus {
  hosted: boolean;
  user: string | null;
  coach: 'ready' | 'mock' | 'noKey';
  model: string;
  budget?: { usedToday: number; dailyLimit: number; monthUsd: number; monthlyUsd: number };
}

export const getStatus = (signal?: AbortSignal) => apiJson<ServerStatus>('status', { signal });
