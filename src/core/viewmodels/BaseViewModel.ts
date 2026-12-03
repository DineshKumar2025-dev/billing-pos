import { ApiError } from '../network/ApiError';
import type { ApiExecutionOptions, ApiResult, LoadingKind, ViewModelFlags } from '../network/ApiResponse';
import { errorFromUnknown } from '../utils/ErrorHandler';
import { logger } from '../utils/Logger';

const emptyFlags: ViewModelFlags = {
  isLoading: false,
  isRefreshing: false,
  isSubmitting: false,
  isSyncing: false,
  error: '',
  hasError: false,
};

const MAX_RETRIES = 3;

export class BaseViewModel {
  private readonly counts: Record<LoadingKind, number> = { load: 0, refresh: 0, submit: 0, sync: 0 };
  private errorText = '';
  private flags: ViewModelFlags = emptyFlags;
  private readonly listeners = new Set<() => void>();
  private readonly generations = new Map<string, number>();
  private readonly inflight = new Map<string, Promise<ApiResult<unknown>>>();
  private disposed = false;
  private unauthorizedHandled = false;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  snapshot = () => this.flags;

  dispose() {
    this.disposed = true;
    this.generations.clear();
    this.inflight.clear();
    this.listeners.clear();
  }

  protected setLoading(kind: LoadingKind, active: boolean) {
    this.counts[kind] += active ? 1 : -1;
    if (this.counts[kind] < 0) {
      this.counts[kind] = 0;
    }
    this.publish();
  }

  protected setError(message: string) {
    this.errorText = message;
    this.publish();
  }

  protected clearError() {
    this.errorText = '';
    this.publish();
  }

  protected cancelRequest(key: string) {
    this.generations.set(key, (this.generations.get(key) ?? 0) + 1);
  }

  protected async retryRequest<T>(request: () => Promise<T>, options?: ApiExecutionOptions) {
    return this.executeApi(request, { ...options, retry: true });
  }

  protected handleApiError(error: unknown) {
    const apiError = errorFromUnknown(error);
    if (apiError.code === 'unauthorized' && !this.unauthorizedHandled) {
      this.unauthorizedHandled = true;
      logger.warn('Sign in is required.');
    }
    if (apiError.code !== 'cancelled') {
      this.setError(apiError.userMessage);
    }
    return apiError;
  }

  protected async executeParallel<T>(requests: Array<() => Promise<T>>, options?: ApiExecutionOptions) {
    const settled = await Promise.allSettled(requests.map(request => this.executeApi(request, options)));
    return settled.map(item => (item.status === 'fulfilled' ? item.value : { ok: false as const, error: this.handleApiError(item.reason) }));
  }

  protected async executeSequential<T>(requests: Array<() => Promise<T>>, options?: ApiExecutionOptions) {
    const results: ApiResult<T>[] = [];
    for (const request of requests) {
      results.push(await this.executeApi(request, options));
    }
    return results;
  }

  protected async executeApi<T>(request: () => Promise<T>, options?: ApiExecutionOptions): Promise<ApiResult<T>> {
    if (this.disposed) {
      return { ok: false, error: new ApiError({ code: 'cancelled', status: 0, userMessage: 'The request was cancelled.', retryable: false }) };
    }
    const key = options?.key || 'request';
    const kind = options?.kind || 'load';
    const dedupeKey = options?.dedupeKey;
    if (dedupeKey) {
      const existing = this.inflight.get(dedupeKey);
      if (existing) {
        return existing as Promise<ApiResult<T>>;
      }
    }
    const generation = (this.generations.get(key) ?? 0);
    const run = this.runRequest(request, { ...options, key, kind }, generation);
    if (dedupeKey) {
      this.inflight.set(dedupeKey, run as Promise<ApiResult<unknown>>);
      void run.finally(() => this.inflight.delete(dedupeKey));
    }
    return run;
  }

  private async runRequest<T>(request: () => Promise<T>, options: ApiExecutionOptions, generation: number): Promise<ApiResult<T>> {
    const kind = options.kind || 'load';
    const attempts = options.retry ? MAX_RETRIES : 1;
    this.clearError();
    this.setLoading(kind, true);
    try {
      let lastError: ApiError | null = null;
      for (let attempt = 1; attempt <= attempts; attempt += 1) {
        if ((this.generations.get(options.key || 'request') ?? 0) !== generation) {
          return { ok: false, error: this.handleApiError(new ApiError({ code: 'cancelled', status: 0, userMessage: 'The request was cancelled.', retryable: false })) };
        }
        try {
          const data = options.timeoutMs ? await this.withTimeout(request, options.timeoutMs) : await request();
          if ((this.generations.get(options.key || 'request') ?? 0) !== generation) {
            return { ok: false, error: this.handleApiError(new ApiError({ code: 'cancelled', status: 0, userMessage: 'The request was cancelled.', retryable: false })) };
          }
          this.clearError();
          return { ok: true, data };
        } catch (error) {
          lastError = this.handleApiError(error);
          if (!options.retry || !lastError.retryable || attempt === attempts) {
            break;
          }
          await this.delay(200 * 2 ** (attempt - 1));
        }
      }
      return { ok: false, error: lastError || this.handleApiError(new Error('unexpected')) };
    } finally {
      this.setLoading(kind, false);
    }
  }

  private withTimeout<T>(request: () => Promise<T>, timeoutMs: number) {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      request().then(
        value => {
          clearTimeout(timer);
          resolve(value);
        },
        error => {
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  }

  private delay(ms: number) {
    return new Promise<void>(resolve => setTimeout(resolve, ms));
  }

  private publish() {
    const next: ViewModelFlags = {
      isLoading: this.counts.load > 0,
      isRefreshing: this.counts.refresh > 0,
      isSubmitting: this.counts.submit > 0,
      isSyncing: this.counts.sync > 0,
      error: this.errorText,
      hasError: this.errorText !== '',
    };
    if (
      next.isLoading === this.flags.isLoading
      && next.isRefreshing === this.flags.isRefreshing
      && next.isSubmitting === this.flags.isSubmitting
      && next.isSyncing === this.flags.isSyncing
      && next.error === this.flags.error
    ) {
      return;
    }
    this.flags = next;
    this.listeners.forEach(listener => listener());
  }
}
