import { ApiError, type ApiErrorCode } from '../network/ApiError';

const messages: Record<ApiErrorCode, string> = {
  offline: 'You are offline. Your changes stay on this device until the connection returns.',
  timeout: 'The request took too long. Try again.',
  bad_request: 'The request could not be completed.',
  unauthorized: 'Sign in again to continue.',
  forbidden: 'You do not have access to this action.',
  not_found: 'That record was not found.',
  validation: 'Check the entered details and try again.',
  rate_limit: 'Too many requests. Wait a moment and try again.',
  server: 'The server had a problem. Try again shortly.',
  unavailable: 'The server could not be reached.',
  invalid_json: 'The server sent a response that could not be read.',
  cancelled: 'The request was cancelled.',
  unexpected: 'Something went wrong. Try again.',
};

function codeForStatus(status: number): ApiErrorCode {
  if (status === 400) return 'bad_request';
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 422) return 'validation';
  if (status === 429) return 'rate_limit';
  if (status >= 500) return 'server';
  if (status === 0) return 'unavailable';
  return 'unexpected';
}

function retryable(code: ApiErrorCode) {
  return code === 'timeout' || code === 'rate_limit' || code === 'server' || code === 'unavailable' || code === 'offline';
}

export function errorFromStatus(status: number, detail?: string, fieldErrors?: Record<string, string>) {
  const code = codeForStatus(status);
  const safeDetail = code === 'validation' || code === 'bad_request' || code === 'not_found' ? detail : undefined;
  return new ApiError({
    code,
    status,
    userMessage: safeDetail || messages[code],
    details: fieldErrors,
    retryable: retryable(code),
  });
}

export function errorFromUnknown(error: unknown) {
  if (error instanceof ApiError) {
    return error;
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return new ApiError({ code: 'cancelled', status: 0, userMessage: messages.cancelled, retryable: false });
  }
  if (error instanceof Error && error.message === 'timeout') {
    return new ApiError({ code: 'timeout', status: 0, userMessage: messages.timeout, retryable: true });
  }
  if (error instanceof Error && error.message === 'invalid_json') {
    return new ApiError({ code: 'invalid_json', status: 0, userMessage: messages.invalid_json, retryable: false });
  }
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    if (message.includes('network request failed') || message.includes('failed to fetch') || message.includes('network error')) {
      return new ApiError({ code: 'offline', status: 0, userMessage: messages.offline, retryable: true });
    }
    if (error.message) {
      return new ApiError({ code: 'unexpected', status: 0, userMessage: error.message, retryable: false });
    }
  }
  return new ApiError({ code: 'unexpected', status: 0, userMessage: messages.unexpected, retryable: false });
}
