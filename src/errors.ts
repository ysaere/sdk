export class YsaereApiError extends Error {
  readonly status: number;
  readonly code: string;
  /**
   * The parsed response body, when the server sent one.
   *
   * Carrying this is load-bearing: the x402 payment-challenge helper recovers
   * the challenge from here. Dropping it (as an earlier version did) silently
   * disabled every x402 retry.
   */
  readonly body?: unknown;

  constructor(status: number, code: string, message: string, body?: unknown) {
    super(message);
    this.name = 'YsaereApiError';
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

export class YsaereConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'YsaereConfigError';
  }
}

/** Thrown when a client-side deadline elapses — distinct from an HTTP response. */
export class YsaereTimeoutError extends Error {
  readonly timeoutMs: number;

  constructor(message: string, timeoutMs: number) {
    super(message);
    this.name = 'YsaereTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}
