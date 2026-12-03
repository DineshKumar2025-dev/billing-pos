import type { ApiError } from './ApiError';

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiError };

export type ApiMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type LoadingKind = 'load' | 'refresh' | 'submit' | 'sync';

export type ApiExecutionOptions = {
  key?: string;
  kind?: LoadingKind;
  retry?: boolean;
  timeoutMs?: number;
  dedupeKey?: string;
};

export type ViewModelFlags = {
  isLoading: boolean;
  isRefreshing: boolean;
  isSubmitting: boolean;
  isSyncing: boolean;
  error: string;
  hasError: boolean;
};
