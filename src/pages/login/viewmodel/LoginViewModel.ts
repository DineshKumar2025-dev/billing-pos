import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { readLastUsername } from '../../../data/net/apiClient';
import { apiClient } from '../../../core/network/ApiClient';
import { BaseViewModel } from '../../../core/viewmodels/BaseViewModel';
import { signIn, type LoginResult } from '../model/LoginModel';

export class LoginScreenModel extends BaseViewModel {
  signIn(email: string, password: string) {
    return this.executeApi(() => signIn(email, password), { key: 'sign-in', kind: 'submit' });
  }

  lastUsername() {
    return this.executeApi(() => apiClient.get<{ email?: string }>('/last-username'), { key: 'last-username', kind: 'load' });
  }
}

export function useLoginViewModel(onSuccess: (result: LoginResult) => void | Promise<void>) {
  const model = useMemo(() => new LoginScreenModel(), []);
  const flags = useSyncExternalStore(model.subscribe, model.snapshot);
  useEffect(() => () => model.dispose(), [model]);
  const [username, setUsername] = useState(readLastUsername);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const signingIn = useRef(false);

  async function submit() {
    const email = username.trim();
    if (!email) {
      setError('Enter a username.');
      return;
    }
    if (!password) {
      setError('Enter a password.');
      return;
    }

    if (signingIn.current) {
      return;
    }
    signingIn.current = true;
    setLoading(true);
    setError('');
    try {
      const result = await model.signIn(email, password);
      if (!result.ok) {
        setError(result.error.userMessage);
        return;
      }
      if (!result.data.ok) {
        setError('Invalid username or password.');
        return;
      }
      onSuccess(result.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in.');
    } finally {
      signingIn.current = false;
      setLoading(false);
    }
  }

  return {
    username,
    password,
    error,
    loading: loading || flags.isSubmitting,
    setUsername,
    setPassword,
    submit,
  };
}
