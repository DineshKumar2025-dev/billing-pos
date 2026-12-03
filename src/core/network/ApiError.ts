export type ApiErrorCode =
  | 'offline'
  | 'timeout'
  | 'bad_request'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'validation'
  | 'rate_limit'
  | 'server'
  | 'unavailable'
  | 'invalid_json'
  | 'cancelled'
  | 'unexpected';

export type ApiErrorInput = {
  code: ApiErrorCode;
  status: number;
  userMessage: string;
  details?: Record<string, string>;
  retryable: boolean;
};

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly userMessage: string;
  readonly details?: Record<string, string>;
  readonly retryable: boolean;

  constructor(input: ApiErrorInput) {
    super(input.userMessage);
    this.name = 'ApiError';
    this.code = input.code;
    this.status = input.status;
    this.userMessage = input.userMessage;
    this.details = input.details;
    this.retryable = input.retryable;
  }
}
