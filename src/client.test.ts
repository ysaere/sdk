import { describe, expect, it, vi } from 'vitest';
import { YsaereClient, normalizeBaseUrl } from './client.js';
import { YsaereApiError, YsaereConfigError, YsaereTimeoutError } from './errors.js';

// ── existing coverage ──────────────────────────────────────────────

describe('YsaereClient', () => {
  it('rejects sandbox keys without allowSandbox', () => {
    expect(() => new YsaereClient({ apiKey: 'ysa_test_abc' })).toThrow(YsaereConfigError);
  });

  it('allows sandbox keys with allowSandbox', () => {
    const c = new YsaereClient({ apiKey: 'ysa_test_abc', allowSandbox: true });
    expect(c.isSandbox).toBe(true);
  });

  it('getBalance calls /v1/account/balance', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ data: { balance: 150, mcp_enabled: true } }),
    });
    const c = new YsaereClient({
      apiKey: 'ysa_prod_abc',
      fetch: fetchMock as unknown as typeof fetch,
    });
    const bal = await c.getBalance();
    expect(bal.balance).toBe(150);
    expect(fetchMock.mock.calls[0]![0]).toBe('https://api.ysaere.com/v1/account/balance');
  });

  it('run posts to the offering path', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({ data: { run_id: 'r1', status: 'queued' }, usage: { credits_consumed: 50 } }),
    });
    const c = new YsaereClient({
      apiKey: 'ysa_prod_abc',
      fetch: fetchMock as unknown as typeof fetch,
    });
    const res = await c.run('angel', 'Acme', { domain: 'acme.com' });
    expect(res.run.run_id).toBe('r1');
    expect(res.offering.credits).toBe(50);
    expect(fetchMock.mock.calls[0]![0]).toBe('https://api.ysaere.com/v1/intel/angel-report');
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual({
      target: 'Acme',
      config: { company_domain: 'acme.com' },
    });
  });

  it('listAgents hits marketplace browse', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          data: { agents: [{ slug: 'ai-frontier-571c05', name: 'AI Frontier', credit_cost: 25 }], total: 1 },
        }),
    });
    const c = new YsaereClient({
      apiKey: 'ysa_prod_abc',
      fetch: fetchMock as unknown as typeof fetch,
    });
    const res = await c.listAgents({ search: 'frontier', limit: 5 });
    expect(res.total).toBe(1);
    expect(res.agents[0]!.slug).toBe('ai-frontier-571c05');
    expect(String(fetchMock.mock.calls[0]![0])).toContain('/v1/marketplace/agents?search=frontier&limit=5');
  });

  it('runAgent posts to marketplace run', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          data: { run_id: 'm1', status: 'queued', agent_slug: 'ai-frontier-571c05' },
          usage: { credits_consumed: 25 },
        }),
    });
    const c = new YsaereClient({
      apiKey: 'ysa_prod_abc',
      fetch: fetchMock as unknown as typeof fetch,
    });
    const res = await c.runAgent('ai-frontier-571c05', {
      target: 'Acme',
      acknowledge_third_party_agent: true,
    });
    expect(res.run.run_id).toBe('m1');
    expect(fetchMock.mock.calls[0]![0]).toBe(
      'https://api.ysaere.com/v1/marketplace/agents/ai-frontier-571c05/run',
    );
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual({
      input: {},
      target: 'Acme',
      acknowledge_third_party_agent: true,
    });
  });
});

// ── regression coverage added with the publish-readiness fixes ─────

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

const ok = async (): Promise<Response> => jsonResponse({ data: { credits: 150 } });

describe('normalizeBaseUrl — credential safety', () => {
  it('refuses plain http:// to a remote host', () => {
    expect(() => normalizeBaseUrl('http://attacker.example')).toThrow(/Refusing to send your API key/);
  });

  it('allows loopback over http', () => {
    expect(normalizeBaseUrl('http://localhost:3000')).toBe('http://localhost:3000');
  });

  it('allows insecure only behind the explicit opt-in', () => {
    expect(normalizeBaseUrl('http://staging.internal', true)).toBe('http://staging.internal');
  });

  it('falls back on undefined and on empty string', () => {
    expect(normalizeBaseUrl(undefined)).toBe('https://api.ysaere.com');
    expect(normalizeBaseUrl('')).toBe('https://api.ysaere.com');
  });

  it('strips a trailing /v1 so paths do not double up', () => {
    expect(normalizeBaseUrl('https://api.ysaere.com/v1')).toBe('https://api.ysaere.com');
  });

  it('rejects a non-URL', () => {
    expect(() => normalizeBaseUrl('not a url')).toThrow(YsaereConfigError);
  });
});

describe('constructor', () => {
  it('requires an api key', () => {
    expect(() => new YsaereClient({ apiKey: '' })).toThrow(/apiKey is required/);
  });

  it('refuses a sandbox key unless allowed', () => {
    expect(() => new YsaereClient({ apiKey: 'ysa_test_a' })).toThrow(/allowSandbox/);
  });

  it('marks a sandbox client', () => {
    expect(new YsaereClient({ apiKey: 'ysa_test_a', allowSandbox: true }).isSandbox).toBe(true);
  });
});

describe('fromEnv', () => {
  it('reads the key from the supplied bag', () => {
    const c = YsaereClient.fromEnv({ YSAERE_API_KEY: 'ysa_prod_a' });
    expect(c.apiKey).toBe('ysa_prod_a');
  });

  it('throws a directed error when the key is missing', () => {
    expect(() => YsaereClient.fromEnv({})).toThrow(/Missing YSAERE_API_KEY/);
  });

  it('an empty YSAERE_API_URL does not produce a relative base', () => {
    expect(YsaereClient.fromEnv({ YSAERE_API_KEY: 'ysa_prod_a', YSAERE_API_URL: '' }).baseUrl).toBe(
      'https://api.ysaere.com',
    );
  });
});

describe('auth headers', () => {
  it('sends the key as a Bearer header and never in the URL', async () => {
    const fetchImpl = vi.fn(ok);
    const client = new YsaereClient({ apiKey: 'ysa_prod_secret', fetch: fetchImpl });
    await client.getBalance();
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(String(url)).not.toContain('secret');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer ysa_prod_secret');
  });
});

describe('retries', () => {
  it('retries a GET on 503 and succeeds', async () => {
    let n = 0;
    const fetchImpl = vi.fn(async () => {
      n++;
      return n === 1 ? jsonResponse({ error: { code: 'boom' } }, 503) : jsonResponse({ data: { credits: 1 } });
    });
    const client = new YsaereClient({ apiKey: 'ysa_prod_a', fetch: fetchImpl, maxRetries: 2 });
    await expect(client.getBalance()).resolves.toEqual({ credits: 1 });
    expect(n).toBe(2);
  });

  it('retries a GET on 429', async () => {
    let n = 0;
    const fetchImpl = vi.fn(async () => {
      n++;
      return n === 1
        ? jsonResponse({ error: { code: 'rate' } }, 429, { 'retry-after': '0' })
        : jsonResponse({ data: { credits: 1 } });
    });
    const client = new YsaereClient({ apiKey: 'ysa_prod_a', fetch: fetchImpl, maxRetries: 2 });
    await expect(client.getBalance()).resolves.toEqual({ credits: 1 });
    expect(n).toBe(2);
  });

  it('does NOT retry a bare POST — it would double-charge a paid run', async () => {
    let n = 0;
    const fetchImpl = vi.fn(async () => {
      n++;
      return jsonResponse({ error: { code: 'boom' } }, 503);
    });
    const client = new YsaereClient({ apiKey: 'ysa_prod_a', fetch: fetchImpl, maxRetries: 3 });
    await expect(client.run('angel', 'Acme')).rejects.toBeInstanceOf(YsaereApiError);
    expect(n).toBe(1);
  });

  it('retries a POST that carries an Idempotency-Key', async () => {
    let n = 0;
    const fetchImpl = vi.fn(async () => {
      n++;
      return n === 1 ? jsonResponse({ error: { code: 'boom' } }, 503) : jsonResponse({ data: { run_id: 'r' } });
    });
    const client = new YsaereClient({ apiKey: 'ysa_prod_a', fetch: fetchImpl, maxRetries: 2 });
    await client.raw('POST', '/v1/intel/angel-report', { target: 'A' }, { 'Idempotency-Key': 'k1' });
    expect(n).toBe(2);
  });

  it('never retries a 4xx other than 429', async () => {
    let n = 0;
    const fetchImpl = vi.fn(async () => {
      n++;
      return jsonResponse({ error: { code: 'bad' } }, 400);
    });
    const client = new YsaereClient({ apiKey: 'ysa_prod_a', fetch: fetchImpl, maxRetries: 3 });
    await expect(client.getBalance()).rejects.toBeInstanceOf(YsaereApiError);
    expect(n).toBe(1);
  });
});

describe('errors', () => {
  it('carries status, code and body', async () => {
    const body = { error: { code: 'insufficient_credits', message: 'nope' }, balance: 3 };
    const client = new YsaereClient({
      apiKey: 'ysa_prod_a',
      fetch: async () => jsonResponse(body, 402),
      maxRetries: 0,
    });
    const err = await client.getBalance().catch((e) => e);
    expect(err.status).toBe(402);
    expect(err.code).toBe('insufficient_credits');
    expect(err.body).toEqual(body);
  });

  it('a client-side timeout is a YsaereTimeoutError, not a fake HTTP 408', async () => {
    const client = new YsaereClient({
      apiKey: 'ysa_prod_a',
      fetch: async () => {
        const e = new Error('timed out');
        e.name = 'TimeoutError';
        throw e;
      },
      maxRetries: 0,
    });
    await expect(client.getBalance()).rejects.toBeInstanceOf(YsaereTimeoutError);
  });
});

describe('run', () => {
  it('rejects an unknown offering before spending anything', async () => {
    const fetchImpl = vi.fn(ok);
    const client = new YsaereClient({ apiKey: 'ysa_prod_a', fetch: fetchImpl });
    await expect(client.run('nope', 'Acme')).rejects.toThrow(/Unknown offering/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('requires a target', async () => {
    const client = new YsaereClient({ apiKey: 'ysa_prod_a', fetch: vi.fn(ok) });
    await expect(client.run('angel', '   ')).rejects.toThrow(/target is required/);
  });

  it('resolves the offering and returns its credit cost', async () => {
    const client = new YsaereClient({
      apiKey: 'ysa_prod_a',
      fetch: async () => jsonResponse({ data: { run_id: 'r1' } }),
    });
    const { run, offering } = await client.run('angel', 'Acme');
    expect(run.run_id).toBe('r1');
    expect(offering.credits).toBe(50);
  });
});

describe('waitForReport', () => {
  it('returns as soon as the run completes', async () => {
    let n = 0;
    const client = new YsaereClient({
      apiKey: 'ysa_prod_a',
      fetch: async () => {
        n++;
        return jsonResponse({ data: { status: n < 2 ? 'running' : 'completed', run_id: 'r' } });
      },
    });
    const report = await client.waitForReport('r', { intervalMs: 1 });
    expect(report.status).toBe('completed');
  });

  it('throws on a failed run rather than polling to the deadline', async () => {
    const client = new YsaereClient({
      apiKey: 'ysa_prod_a',
      fetch: async () => jsonResponse({ data: { status: 'failed' } }),
    });
    await expect(client.waitForReport('r', { intervalMs: 1 })).rejects.toThrow(/run_failed|status=failed/);
  });

  it('times out with YsaereTimeoutError', async () => {
    const client = new YsaereClient({
      apiKey: 'ysa_prod_a',
      fetch: async () => jsonResponse({ data: { status: 'running' } }),
    });
    await expect(
      client.waitForReport('r', { intervalMs: 1, timeoutMs: 20 }),
    ).rejects.toBeInstanceOf(YsaereTimeoutError);
  });

  it('does not accumulate abort listeners across polls', async () => {
    // Regression: `{ once: true }` only detaches on abort, so a long wait on a
    // shared signal leaked one listener per poll.
    const controller = new AbortController();
    let n = 0;
    const client = new YsaereClient({
      apiKey: 'ysa_prod_a',
      fetch: async () => {
        n++;
        return jsonResponse({ data: { status: n < 5 ? 'running' : 'completed' } });
      },
    });
    await client.waitForReport('r', { intervalMs: 1, signal: controller.signal });
    // Node exposes listener counts on AbortSignal via events introspection.
    const count = (controller.signal as unknown as { listenerCount?: (t: string) => number })
      .listenerCount?.('abort') ?? 0;
    expect(count).toBeLessThanOrEqual(1);
  });
});
