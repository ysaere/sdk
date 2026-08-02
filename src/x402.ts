/**
 * Parse x402 PAYMENT_REQUIRED bodies and retry helpers.
 * Agents supply their own payment signer — we never custody keys.
 *
 * Safety: this module drives a signer toward authorizing a real transfer, so it
 * refuses to sign a challenge that is expired, over the caller's ceiling, or
 * bound to a resource other than the one being requested.
 */
import { YsaereApiError, YsaereConfigError } from './errors.js';

export type X402Challenge = {
  scheme: string;
  network: string;
  asset: string;
  pay_to: string;
  max_amount_required: string;
  resource: string;
  resource_hash: string;
  facilitator: string;
  expires_at: string;
  credits_required?: number;
};

export type X402PaymentRequiredError = {
  code: string;
  machine_code: 'x402_payment_required';
  message: string;
  x402: X402Challenge;
  credits_alternative?: {
    required: number;
    balance: number;
    topup_url: string;
  };
};

export function parseX402Challenge(errorBody: unknown): X402Challenge | null {
  if (!errorBody || typeof errorBody !== 'object') return null;
  const root = errorBody as Record<string, unknown>;
  const err = (root.error && typeof root.error === 'object'
    ? root.error
    : root) as Record<string, unknown>;
  if (err.machine_code !== 'x402_payment_required') return null;
  const x402 = err.x402;
  if (!x402 || typeof x402 !== 'object') return null;
  const c = x402 as Record<string, unknown>;
  if (typeof c.pay_to !== 'string' || typeof c.max_amount_required !== 'string') {
    return null;
  }
  return {
    scheme: String(c.scheme ?? 'exact'),
    network: String(c.network ?? ''),
    asset: String(c.asset ?? 'USDC'),
    pay_to: c.pay_to,
    max_amount_required: c.max_amount_required,
    resource: String(c.resource ?? ''),
    resource_hash: String(c.resource_hash ?? ''),
    facilitator: String(c.facilitator ?? 'coinbase'),
    expires_at: String(c.expires_at ?? ''),
    credits_required:
      typeof c.credits_required === 'number' ? c.credits_required : undefined,
  };
}

/**
 * Encode a payment payload for the Payment-Signature header (JSON → base64).
 * Runtime-agnostic: no Node `Buffer`, so this works in browsers, Deno, Workers.
 */
export function encodePaymentSignatureHeader(paymentPayload: unknown): string {
  const json = JSON.stringify(paymentPayload);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export type X402Signer = {
  /** Build a facilitator-ready payment payload for the given challenge. */
  sign(challenge: X402Challenge): Promise<unknown>;
};

export interface X402Options {
  signer: X402Signer;
  /**
   * Hard ceiling on `max_amount_required`, in the challenge's own base units.
   * REQUIRED. A 402 body is attacker-influenceable input, and without a ceiling
   * a hostile or tampered response can ask your signer to authorize any amount.
   */
  maxAmount: bigint;
  /**
   * REQUIRED. The address the payment must go to. Pin it to a value you control
   * out of band — the recipient is the one field an attacker most wants to
   * change, and a challenge that swaps it is otherwise indistinguishable from
   * a real one.
   */
  expectedPayTo: string;
  /**
   * Chain/network the payment must be on (e.g. 'base'). Pinning it stops a
   * challenge from moving your funds onto a network you did not intend.
   */
  expectedNetwork?: string;
  /**
   * Require the challenge's `resource` to equal this value, binding the payment
   * to the thing actually being bought. When set, a challenge that omits
   * `resource` is REJECTED rather than allowed through.
   */
  expectedResource?: string;
  /**
   * Accept a challenge with no `expires_at`. Off by default: an undated
   * challenge can be replayed forever. Only enable against a facilitator you
   * control.
   */
  allowMissingExpiry?: boolean;
  /** Override how the response body is recovered from a thrown error. */
  getErrorBody?: (err: unknown) => unknown;
}

/**
 * Throws unless the challenge is safe to hand to a signer.
 *
 * Every check here FAILS CLOSED: a field the challenge omits is treated as a
 * failed check, never as a skipped one. The body being validated arrives from
 * the network on an error path, so "absent" is not evidence of "fine".
 */
export function assertChallengeAcceptable(challenge: X402Challenge, opts: X402Options): void {
  // ── recipient ────────────────────────────────────────────────────────────
  if (!opts.expectedPayTo) {
    throw new YsaereConfigError('x402 expectedPayTo is required — refusing to sign an unpinned recipient');
  }
  if (!challenge.pay_to || challenge.pay_to !== opts.expectedPayTo) {
    throw new YsaereConfigError(
      `x402 challenge pays "${challenge.pay_to || '(none)'}", expected "${opts.expectedPayTo}"`,
    );
  }

  // ── network ──────────────────────────────────────────────────────────────
  if (opts.expectedNetwork && challenge.network !== opts.expectedNetwork) {
    throw new YsaereConfigError(
      `x402 challenge is on network "${challenge.network || '(none)'}", expected "${opts.expectedNetwork}"`,
    );
  }

  // ── expiry ───────────────────────────────────────────────────────────────
  if (!challenge.expires_at) {
    if (!opts.allowMissingExpiry) {
      throw new YsaereConfigError(
        'x402 challenge has no expires_at — an undated challenge is replayable. '
        + 'Set allowMissingExpiry to accept it.',
      );
    }
  } else {
    const expiry = Date.parse(challenge.expires_at);
    if (!Number.isFinite(expiry)) {
      throw new YsaereConfigError(`x402 expires_at is not a date: ${challenge.expires_at}`);
    }
    if (expiry <= Date.now()) {
      throw new YsaereConfigError(`x402 challenge expired at ${challenge.expires_at}`);
    }
  }

  // ── amount ───────────────────────────────────────────────────────────────
  if (opts.maxAmount == null) {
    throw new YsaereConfigError('x402 maxAmount is required — refusing to sign without a ceiling');
  }
  let amount: bigint;
  try {
    amount = BigInt(challenge.max_amount_required);
  } catch {
    throw new YsaereConfigError(
      `x402 max_amount_required is not an integer: ${challenge.max_amount_required}`,
    );
  }
  if (amount < 0n) {
    throw new YsaereConfigError(`x402 max_amount_required is negative: ${amount}`);
  }
  if (amount > opts.maxAmount) {
    throw new YsaereConfigError(`x402 amount ${amount} exceeds maxAmount ${opts.maxAmount}`);
  }

  // ── resource binding ─────────────────────────────────────────────────────
  if (opts.expectedResource) {
    if (!challenge.resource) {
      throw new YsaereConfigError(
        `x402 challenge names no resource, expected "${opts.expectedResource}"`,
      );
    }
    if (challenge.resource !== opts.expectedResource) {
      throw new YsaereConfigError(
        `x402 challenge is bound to "${challenge.resource}", expected "${opts.expectedResource}"`,
      );
    }
  }
}

/**
 * Retry a 402 `x402_payment_required` once, after signing.
 *
 * `fn` receives headers to merge into the request — pair it with
 * `client.raw(method, path, body, headers)`:
 *
 * ```ts
 * const report = await requestWithX402Pay(
 *   (headers) => client.raw('POST', '/v1/intel/angel-report', { target: 'Acme' }, headers),
 *   { signer, maxAmount: 250_000n, expectedPayTo: MY_PINNED_RECIPIENT },
 * );
 * ```
 */
export async function requestWithX402Pay<T>(
  fn: (headers?: Record<string, string>) => Promise<T>,
  opts: X402Options,
): Promise<T> {
  try {
    return await fn({ 'Accept-Payment': 'x402' });
  } catch (err) {
    // Only a real 402 is a payment challenge. Anything else propagates.
    if (err instanceof YsaereApiError && err.status !== 402) throw err;

    const body = opts.getErrorBody?.(err) ?? extractBody(err);
    const challenge = parseX402Challenge(body);
    if (!challenge) throw err;

    assertChallengeAcceptable(challenge, opts);

    const payload = await opts.signer.sign(challenge);
    const sig = encodePaymentSignatureHeader(payload);
    return fn({
      'Accept-Payment': 'x402',
      'Payment-Signature': sig,
    });
  }
}

function extractBody(err: unknown): unknown {
  if (err && typeof err === 'object' && 'body' in err) {
    return (err as { body: unknown }).body;
  }
  if (err && typeof err === 'object' && 'response' in err) {
    const r = (err as { response?: { data?: unknown } }).response;
    return r?.data;
  }
  return null;
}
