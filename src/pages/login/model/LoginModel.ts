import { API, apiFetch } from '../../../data/net/apiClient';

export type LoginResult = {
  ok: boolean;
  email: string;
  role: string;
  schema_name: string;
  store_id?: number;
};

export async function signIn(email: string, password: string): Promise<LoginResult> {
  const response = await apiFetch(`${API}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  let body: { ok?: boolean; detail?: string; email?: string; role?: string; schema_name?: string; store_id?: number } = {};
  try {
    body = await response.json();
  } catch {
    throw new Error('Could not sign in.');
  }
  if (!response.ok || !body.ok) {
    throw new Error(body.detail || 'Invalid username or password.');
  }
  return body as LoginResult;
}
