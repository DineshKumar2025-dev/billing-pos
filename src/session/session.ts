import { openDatabase } from '../data/local/database';
import { API, apiFetch, clearLogin, readLogin, rememberUsername, saveLogin } from '../data/net/apiClient';
import type { LoginResult } from '../pages/login/model/LoginModel';

function asSession(body: unknown): LoginResult | null {
  if (!body || typeof body !== 'object') {
    return null;
  }
  const parsed = body as Partial<LoginResult>;
  if (!parsed.ok || !parsed.email) {
    return null;
  }
  return {
    ok: true,
    email: String(parsed.email),
    role: String(parsed.role || 'home'),
    schema_name: String(parsed.schema_name || ''),
    store_id: Number(parsed.store_id || 0),
  };
}

export async function loadSession(): Promise<LoginResult | null> {
  await openDatabase();
  const saved = readLogin();
  const local = saved ? asSession(saved) : null;
  try {
    const response = await Promise.race([
      apiFetch(`${API}/client-session`),
      new Promise<Response>((_, reject) => {
        setTimeout(() => reject(new Error('timeout')), 2000);
      }),
    ]);
    if (response.ok) {
      const remote = asSession(await response.json());
      if (remote) {
        saveLogin({ ...remote, ok: true, store_id: remote.store_id || 0 });
        return remote;
      }
    }
  } catch {
    return local;
  }
  return local;
}

export async function saveSession(session: LoginResult): Promise<void> {
  if (!session?.ok || !session.email) {
    return;
  }
  await openDatabase();
  saveLogin({
    ok: true,
    email: session.email,
    role: session.role,
    schema_name: session.schema_name || '',
    store_id: session.store_id || 0,
  });
  void apiFetch(`${API}/client-session`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ok: true,
      email: session.email,
      role: session.role,
      schema_name: session.schema_name || '',
      store_id: session.store_id || 0,
    }),
  }).catch(() => undefined);
}

export async function clearSession(): Promise<void> {
  await openDatabase();
  const current = readLogin();
  if (current?.email) {
    rememberUsername(current.email);
  }
  clearLogin();
  try {
    await apiFetch(`${API}/client-session`, { method: 'DELETE' });
  } catch {
    // The local login is already cleared.
  }
}
