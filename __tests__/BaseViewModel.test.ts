import { ApiError } from '../src/core/network/ApiError';
import type { ApiExecutionOptions } from '../src/core/network/ApiResponse';
import { BaseViewModel } from '../src/core/viewmodels/BaseViewModel';

jest.mock('../src/data/net/apiClient', () => ({
  isOnline: jest.fn(async () => true),
  apiFetch: jest.fn(),
  API: 'http://127.0.0.1:8000',
}));

const { isOnline } = jest.requireMock('../src/data/net/apiClient') as {
  isOnline: jest.Mock<Promise<boolean>, []>;
};

class Probe extends BaseViewModel {
  run<T>(request: () => Promise<T>, options?: ApiExecutionOptions) {
    return this.executeApi(request, options);
  }

  stop(key: string) {
    this.cancelRequest(key);
  }

  together<T>(requests: Array<() => Promise<T>>) {
    return this.executeParallel(requests, { key: 'parallel', kind: 'load' });
  }

  inOrder<T>(requests: Array<() => Promise<T>>) {
    return this.executeSequential(requests, { key: 'sequence', kind: 'sync' });
  }

  state() {
    return this.snapshot();
  }
}

describe('BaseViewModel', () => {
  beforeEach(() => {
    isOnline.mockReset();
    isOnline.mockResolvedValue(true);
  });

  test('returns data from a successful request', async () => {
    const model = new Probe();
    const result = await model.run(async () => ({ id: 1 }), { key: 'ok', kind: 'load' });
    expect(result.ok && result.data).toEqual({ id: 1 });
    expect(model.state().isLoading).toBe(false);
    model.dispose();
  });

  test('returns a user-facing error when the request throws', async () => {
    const model = new Probe();
    const result = await model.run(async () => {
      throw new ApiError({ code: 'server', status: 500, userMessage: 'The server had a problem. Try again shortly.', retryable: true });
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.userMessage).toBe('The server had a problem. Try again shortly.');
      expect(result.error.status).toBe(500);
    }
  });

  test('maps a network failure to offline', async () => {
    const model = new Probe();
    const result = await model.run(async () => {
      throw new Error('Network request failed');
    }, { key: 'offline', kind: 'load' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('offline');
      expect(result.error.retryable).toBe(true);
    }
  });

  test('maps a timeout', async () => {
    const model = new Probe();
    const result = await model.run(() => new Promise<string>(() => undefined), { key: 'timeout', timeoutMs: 10 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('timeout');
      expect(result.error.retryable).toBe(true);
    }
  });

  test('does not retry an unauthorized response', async () => {
    const model = new Probe();
    const request = jest.fn(async () => {
      throw new ApiError({ code: 'unauthorized', status: 401, userMessage: 'Sign in again to continue.', retryable: false });
    });
    const result = await model.run(request, { key: 'auth', retry: true });
    expect(request).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(false);
  });

  test('keeps a partial success when one call fails', async () => {
    const model = new Probe();
    const results = await model.together([async () => 'saved', async () => {
      throw new ApiError({ code: 'validation', status: 422, userMessage: 'Check the entered details and try again.', retryable: false });
    }]);
    expect(results[0].ok).toBe(true);
    expect(results[1].ok).toBe(false);
  });

  test('runs calls in order', async () => {
    const model = new Probe();
    const seen: number[] = [];
    const results = await model.inOrder([
      async () => {
        seen.push(1);
        return 1;
      },
      async () => {
        seen.push(2);
        return 2;
      },
    ]);
    expect(seen).toEqual([1, 2]);
    expect(results.every(item => item.ok)).toBe(true);
  });

  test('ignores a result after cancellation', async () => {
    const model = new Probe();
    const result = await model.run(async () => {
      model.stop('cancel');
      return 'late';
    }, { key: 'cancel' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('cancelled');
    }
  });

  test('retries a retryable failure then succeeds', async () => {
    const model = new Probe();
    let calls = 0;
    const result = await model.run(async () => {
      calls += 1;
      if (calls < 2) {
        throw new ApiError({ code: 'unavailable', status: 503, userMessage: 'The server could not be reached.', retryable: true });
      }
      return 'done';
    }, { key: 'retry', retry: true });
    expect(calls).toBe(2);
    expect(result.ok && result.data).toBe('done');
  });

  test('dispose rejects further work', async () => {
    const model = new Probe();
    model.dispose();
    const result = await model.run(async () => 'nope');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('cancelled');
    }
  });
});
