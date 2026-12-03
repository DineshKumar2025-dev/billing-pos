import { API, apiFetch } from '../../data/net/apiClient';
import { ApiError } from './ApiError';
import { errorFromStatus, errorFromUnknown } from '../utils/ErrorHandler';
import type { ApiMethod } from './ApiResponse';

type RequestOptions = {
  body?: unknown;
  signal?: AbortSignal;
};

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw errorFromUnknown(error instanceof SyntaxError ? new Error('invalid_json') : error);
  }
}

function detailOf(body: unknown) {
  if (!body || typeof body !== 'object') {
    return undefined;
  }
  const record = body as { detail?: unknown };
  return typeof record.detail === 'string' ? record.detail : undefined;
}

export class ApiClient {
  async request<T>(method: ApiMethod, path: string, options?: RequestOptions): Promise<T> {
    const response = await apiFetch(`${API}${path}`, {
      method,
      headers: options?.body ? { 'Content-Type': 'application/json' } : undefined,
      body: options?.body ? JSON.stringify(options.body) : undefined,
      signal: options?.signal,
    });
    let body: unknown = null;
    try {
      body = await readBody(response);
    } catch (error) {
      throw error instanceof ApiError ? error : errorFromStatus(0);
    }
    if (!response.ok) {
      throw errorFromStatus(response.status, detailOf(body));
    }
    return body as T;
  }

  get<T>(path: string, signal?: AbortSignal) {
    return this.request<T>('GET', path, { signal });
  }

  post<T>(path: string, body?: unknown, signal?: AbortSignal) {
    return this.request<T>('POST', path, { body, signal });
  }

  put<T>(path: string, body?: unknown, signal?: AbortSignal) {
    return this.request<T>('PUT', path, { body, signal });
  }

  patch<T>(path: string, body?: unknown, signal?: AbortSignal) {
    return this.request<T>('PATCH', path, { body, signal });
  }

  delete<T>(path: string, signal?: AbortSignal) {
    return this.request<T>('DELETE', path, { signal });
  }
}

export const apiClient = new ApiClient();
