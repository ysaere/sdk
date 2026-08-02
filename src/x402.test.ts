import { describe, it, expect } from 'vitest';
import { YsaereClient } from './client.js';
import { YsaereApiError } from './errors.js';
import {
  parseX402Challenge,
  requestWithX402Pay,
  assertChallengeAcceptable,
  encodePaymentSignatureHeader,
  type X402Challenge,
  type X402Options,
  type X402Signer,
} from './x402.js';

const RESOURCE = '/v1/intel/angel-report';
const PAY_TO = '0xabc';

function challenge(overrides: Partial<X402Challenge> = {}): X402Challenge {
  return {
    scheme: 'exact',
    network: 'base',
    asset: 'USDC',
    pay_to: PAY_TO,
    max_amount_required: '250000',
    resource: RESOURCE,
    resource_hash: 'h',
    facilitator: 'coinbase',
    expires_at: new Date(Date.now() + 600_000).toISOString(),
    ...overrides,
  };
}

function challengeBody(over: Partial<X402Challenge> = {}): unknown {
  return {
    error: {
      code: 'payment_required',
      machine_code: 'x402_payment_required',
      message: 'payment required',
      x402: challenge(over),
    },
  };
}

const signer: X402Signer = { sign: async (c) => ({ signed: c.pay_to }) };

/** The minimum a caller must now supply. Both fields are required by design. */
function opts(over: Partial<X402Options> = {}): X402Options {
  return { signer, maxAmount: 300_000n, expectedPayTo: PAY_TO, ...over };
}

function clientWith(fetchImpl: typeof globalThis.fetch): YsaereClient {
  return new YsaereClient({ apiKey: 'ysa_prod_x', fetch: fetchImpl, maxRetries: 0 });
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('parseX402Challenge', () => {
  it('reads a nested error.x402 body', () => {
    const c = parseX402Challenge(challengeBody());
    expect(c?.pay_to).toBe(PAY_TO);
    expect(c?.max_amount_required).toBe('250000');
  });

  it('returns null for anything that is not an x402 challenge', () => {
    expect(parseX402Challenge(null)).toBeNull();
    expect(parseX402Challenge({ error: { code: 'other' } })).toBeNull();
    expect(parseX402Challenge({ error: { machine_code: 'insufficient_credits' } })).toBeNull();
    expect(parseX402Challenge({ error: { machine_code: 'x402_payment_required' } })).toBeNull();
  });
});

describe('the payment challenge survives onto the error', () => {
  // Regression: request() built the error from code+message only and discarded
  // the body, so the retry helper — which recovers the challenge from err.body —
  // always saw null and NEVER fired. x402 was dead end-to-end.
  it('YsaereApiError.body carries the parsed 402 body', async () => {
    const client = clientWith(async () => jsonResponse(challengeBody(), 402));
    const err = await client.raw('POST', RESOURCE, { target: 'Acme' }).catch((e) => e);
    expect(err).toBeInstanceOf(YsaereApiError);
    expect(err.status).toBe(402);
    expect(parseX402Challenge(err.body)).not.toBeNull();
  });
});

describe('requestWithX402Pay', () => {
  it('signs the challenge and retries with a Payment-Signature', async () => {
    let calls = 0;
    const client = clientWith(async (_u, init) => {
      calls++;
      const headers = (init?.headers ?? {}) as Record<string, string>;
      return headers['Payment-Signature']
        ? jsonResponse({ data: { run_id: 'r_paid' } }, 200)
        : jsonResponse(challengeBody(), 402);
    });

    const out = await requestWithX402Pay<{ data: { run_id: string } }>(
      (headers) => client.raw('POST', RESOURCE, { target: 'Acme' }, headers),
      opts({ expectedResource: RESOURCE }),
    );

    expect(out.data.run_id).toBe('r_paid');
    expect(calls).toBe(2);
  });

  it('propagates a non-402 instead of treating it as a payment challenge', async () => {
    const client = clientWith(async () => jsonResponse({ error: { code: 'server_error' } }, 500));
    const err = await requestWithX402Pay((h) => client.raw('POST', RESOURCE, {}, h), opts())
      .catch((e) => e);
    expect(err).toBeInstanceOf(YsaereApiError);
    expect(err.status).toBe(500);
  });

  it('rethrows a 402 that is not an x402 challenge', async () => {
    const client = clientWith(async () =>
      jsonResponse({ error: { code: 'insufficient_credits', balance: 3 } }, 402),
    );
    const err = await requestWithX402Pay((h) => client.raw('POST', RESOURCE, {}, h), opts())
      .catch((e) => e);
    expect(err).toBeInstanceOf(YsaereApiError);
    expect(err.status).toBe(402);
  });

  it('never reaches the signer when a guard rejects the challenge', async () => {
    let signed = 0;
    const countingSigner: X402Signer = { sign: async (c) => { signed++; return { c }; } };
    const client = clientWith(async () => jsonResponse(challengeBody({ pay_to: '0xEVIL' }), 402));
    const err = await requestWithX402Pay(
      (h) => client.raw('POST', RESOURCE, {}, h),
      opts({ signer: countingSigner }),
    ).catch((e) => e);
    expect(String(err)).toMatch(/expected "0xabc"/);
    expect(signed).toBe(0);
  });
});

describe('payment safety limits — every guard fails CLOSED', () => {
  // These guard a signer being driven toward authorizing a real transfer. A
  // field the challenge omits must count as a failed check, never a skipped one:
  // the body arrives from the network on an error path.

  it('accepts a well-formed challenge that satisfies every pin', () => {
    expect(() => assertChallengeAcceptable(challenge(), opts())).not.toThrow();
  });

  // ── recipient ──────────────────────────────────────────────────────────────
  it('refuses a challenge that pays someone else', () => {
    expect(() => assertChallengeAcceptable(challenge({ pay_to: '0xEVIL' }), opts()))
      .toThrow(/expected "0xabc"/);
  });

  it('refuses a challenge with no recipient at all', () => {
    expect(() => assertChallengeAcceptable(challenge({ pay_to: '' }), opts()))
      .toThrow(/expected "0xabc"/);
  });

  it('refuses to sign when the caller pinned no recipient', () => {
    expect(() =>
      assertChallengeAcceptable(challenge(), { signer, maxAmount: 1n } as unknown as X402Options),
    ).toThrow(/expectedPayTo is required/);
  });

  // ── network ────────────────────────────────────────────────────────────────
  it('refuses a challenge on the wrong network', () => {
    expect(() => assertChallengeAcceptable(challenge(), opts({ expectedNetwork: 'ethereum' })))
      .toThrow(/network/);
  });

  it('refuses a challenge with no network when one is pinned', () => {
    expect(() =>
      assertChallengeAcceptable(challenge({ network: '' }), opts({ expectedNetwork: 'base' })),
    ).toThrow(/network/);
  });

  // ── expiry ─────────────────────────────────────────────────────────────────
  it('refuses an expired challenge', () => {
    const expired = challenge({ expires_at: new Date(Date.now() - 1_000).toISOString() });
    expect(() => assertChallengeAcceptable(expired, opts())).toThrow(/expired/);
  });

  it('refuses an undated challenge, which would be replayable forever', () => {
    expect(() => assertChallengeAcceptable(challenge({ expires_at: '' }), opts()))
      .toThrow(/no expires_at/);
  });

  it('accepts an undated challenge only when explicitly allowed', () => {
    expect(() =>
      assertChallengeAcceptable(challenge({ expires_at: '' }), opts({ allowMissingExpiry: true })),
    ).not.toThrow();
  });

  it('refuses an unparseable expiry rather than ignoring it', () => {
    expect(() => assertChallengeAcceptable(challenge({ expires_at: 'soon' }), opts()))
      .toThrow(/not a date/);
  });

  // ── amount ─────────────────────────────────────────────────────────────────
  it('refuses to sign above maxAmount', () => {
    expect(() => assertChallengeAcceptable(challenge(), opts({ maxAmount: 1_000n })))
      .toThrow(/exceeds maxAmount/);
  });

  it('allows an amount exactly at the ceiling', () => {
    expect(() => assertChallengeAcceptable(challenge(), opts({ maxAmount: 250_000n })))
      .not.toThrow();
  });

  it('refuses to sign when the caller set no ceiling', () => {
    expect(() =>
      assertChallengeAcceptable(challenge(), { signer, expectedPayTo: PAY_TO } as unknown as X402Options),
    ).toThrow(/maxAmount is required/);
  });

  it('rejects a non-integer amount rather than coercing it', () => {
    expect(() => assertChallengeAcceptable(challenge({ max_amount_required: 'lots' }), opts()))
      .toThrow(/not an integer/);
  });

  it('rejects a negative amount', () => {
    expect(() => assertChallengeAcceptable(challenge({ max_amount_required: '-5' }), opts()))
      .toThrow(/negative/);
  });

  // ── resource binding ───────────────────────────────────────────────────────
  it('refuses a challenge bound to a different resource', () => {
    expect(() =>
      assertChallengeAcceptable(challenge(), opts({ expectedResource: '/v1/intel/dd-report' })),
    ).toThrow(/bound to/);
  });

  it('refuses a challenge that names NO resource when one is expected', () => {
    // The old guard read `expectedResource && challenge.resource && ...`, so a
    // challenge that simply omitted `resource` skipped the check entirely.
    expect(() =>
      assertChallengeAcceptable(challenge({ resource: '' }), opts({ expectedResource: RESOURCE })),
    ).toThrow(/names no resource/);
  });
});

describe('encodePaymentSignatureHeader', () => {
  // Regression: used Node's Buffer, which broke browsers, Deno and Workers.
  it('base64-encodes without Node globals', () => {
    const encoded = encodePaymentSignatureHeader({ a: 1 });
    expect(encoded).toBe(btoa('{"a":1}'));
    expect(JSON.parse(atob(encoded))).toEqual({ a: 1 });
  });

  it('round-trips non-ASCII', () => {
    const payload = { note: 'café' };
    const decoded = new TextDecoder().decode(
      Uint8Array.from(atob(encodePaymentSignatureHeader(payload)), (c) => c.charCodeAt(0)),
    );
    expect(JSON.parse(decoded)).toEqual(payload);
  });
});
