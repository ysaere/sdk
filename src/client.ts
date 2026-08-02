import { YsaereApiError, YsaereConfigError, YsaereTimeoutError } from './errors.js';
import { resolveOffering, type Offering, type OfferingAlias } from './offerings.js';
import type {
  ApiEnvelope,
  Balance,
  ListAgentsOptions,
  ListAgentsResult,
  MarketplaceRunQueued,
  ProvenancePayload,
  ReportPayload,
  RunAgentOptions,
  RunOptions,
  RunQueued,
  Usage,
  WaitOptions,
} from './types.js';

/** Env bag. Deliberately NOT `NodeJS.ProcessEnv` — that type would force every
 *  consumer to install @types/node just to import this package. */
export type EnvBag = Record<string, string | undefined>;

export interface YsaereClientOptions {
  /** Production `ysa_prod_*` or sandbox `ysa_test_*` (when allowSandbox). */
  apiKey: string;
  /** Default https://api.ysaere.com — override for local/staging. */
  baseUrl?: string;
  /**
   * Allow `ysa_test_*` / `zyv_test_*` keys.
   * Sandbox keys hit the live API but return **mock** run payloads and do not
   * debit credits — not a separate sandbox environment.
   */
  allowSandbox?: boolean;
  fetch?: typeof globalThis.fetch;
  /** Per-request timeout in ms. Default 30_000. */
  requestTimeoutMs?: number;
  /** Max retries for transient failures on idempotent requests. Default 3. */
  maxRetries?: number;
  /**
   * Permit a non-HTTPS `baseUrl` to a non-loopback host. Off by default: the
   * API key travels in the Authorization header, so plain HTTP to an arbitrary
   * host leaks a live credential to that host and to the network.
   */
  allowInsecureBaseUrl?: boolean;
}

const DEFAULT_BASE_URL = 'https://api.ysaere.com';
const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
/**
 * Sent on every request so the API can attribute traffic to the SDK + version
 * (server-side visibility only — no client-side telemetry).
 *
 * MUST equal `sdk/<package.json version>`. It is a literal rather than a
 * runtime read because this package is runtime-agnostic — no `node:fs`, so it
 * still works in browsers, Deno and Workers. `version.test.ts` asserts the two
 * agree, so `npm version` cannot silently ship a stale tag again: 0.2.1 and
 * 0.2.2 both went out reporting `sdk/0.2.0`.
 */
export const SDK_CLIENT_TAG = 'sdk/0.3.0';

/** Sync endpoint path -> the dedicated client method that serves it. */
const SYNC_METHOD_FOR_PATH: Record<string, string> = {
  '/v1/intel/classify':      'classify',
  '/v1/intel/quick-brief':   'quickBrief',
  '/v1/intel/sourced-brief': 'sourcedBrief',
  '/v1/intel/vault-search':  'vaultSearch',
};

/**
 * HTTP header names are case-insensitive, so an `idempotency-key` supplied in
 * any casing must enable the safe-retry path. Matching only the exact
 * 'Idempotency-Key' silently disabled retries for correct callers.
 */
export function hasIdempotencyKey(headers?: Record<string, string>): boolean {
  if (!headers) return false;
  return Object.keys(headers).some((k) => k.toLowerCase() === 'idempotency-key');
}

function isSandboxKey(apiKey: string): boolean {
  return apiKey.startsWith('ysa_test_') || apiKey.startsWith('zyv_test_');
}

/**
 * Normalize + validate a base URL. Rejects plain HTTP to non-loopback hosts,
 * and strips a trailing `/v1` so pasting the documented API base does not
 * produce `/v1/v1/...`.
 */
export function normalizeBaseUrl(raw: string | undefined, allowInsecure = false): string {
  // `||` not `??` — an exported-but-empty env var is empty string, not undefined,
  // and would otherwise produce relative URLs that fail deep inside fetch.
  const candidate = (raw || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new YsaereConfigError(`Invalid base URL: ${JSON.stringify(candidate)}`);
  }
  if (url.protocol !== 'https:' && !LOOPBACK.has(url.hostname) && !allowInsecure) {
    throw new YsaereConfigError(
      `Refusing to send your API key over ${url.protocol}// to ${url.hostname}. `
      + 'Use https://, or set allowInsecureBaseUrl for a local dev server.',
    );
  }
  return candidate.replace(/\/v1$/, '');
}

function retryAfterMs(headers: Headers): number | null {
  const raw = headers.get('retry-after');
  if (!raw) return null;
  const secs = Number(raw);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : null;
}

export class YsaereClient {
  readonly apiKey: string;
  readonly baseUrl: string;
  readonly isSandbox: boolean;
  readonly requestTimeoutMs: number;
  readonly maxRetries: number;
  private readonly fetchImpl: typeof globalThis.fetch;

  constructor(opts: YsaereClientOptions) {
    const apiKey = opts.apiKey?.trim();
    if (!apiKey) {
      throw new YsaereConfigError('apiKey is required');
    }
    const sandbox = isSandboxKey(apiKey);
    if (sandbox && !opts.allowSandbox) {
      throw new YsaereConfigError(
        'Sandbox/test keys require allowSandbox: true (API returns mock runs; no credits charged)',
      );
    }
    this.apiKey = apiKey;
    this.isSandbox = sandbox;
    this.baseUrl = normalizeBaseUrl(opts.baseUrl, opts.allowInsecureBaseUrl);
    this.requestTimeoutMs = opts.requestTimeoutMs ?? 30_000;
    this.maxRetries = opts.maxRetries ?? 3;
    this.fetchImpl = opts.fetch ?? globalThis.fetch.bind(globalThis);
  }

  /** Build from env: YSAERE_API_KEY, optional YSAERE_API_URL, YSAERE_ALLOW_SANDBOX=1 */
  static fromEnv(env?: EnvBag): YsaereClient {
    const bag: EnvBag =
      env ?? ((globalThis as { process?: { env?: EnvBag } }).process?.env ?? {});
    const apiKey = (bag.YSAERE_API_KEY ?? bag.YSA_API_KEY ?? '').trim();
    if (!apiKey) {
      throw new YsaereConfigError(
        'Missing YSAERE_API_KEY. Create a key at https://app.ysaere.com/developer/keys',
      );
    }
    const allowSandbox = bag.YSAERE_ALLOW_SANDBOX === '1' || bag.YSAERE_ALLOW_SANDBOX === 'true';
    return new YsaereClient({
      apiKey,
      baseUrl: bag.YSAERE_API_URL || bag.YSA_API_URL,
      allowSandbox,
      allowInsecureBaseUrl:
        bag.YSAERE_ALLOW_INSECURE_BASE_URL === '1' || bag.YSAERE_ALLOW_INSECURE_BASE_URL === 'true',
    });
  }

  async getBalance(): Promise<Balance> {
    const json = await this.request<ApiEnvelope<Balance>>('GET', '/v1/account/balance');
    if (!json.data) throw new YsaereApiError(500, 'empty_data', 'No balance payload');
    return json.data;
  }

  /** Public catalog of offerings + credit costs, straight from the API. */
  async getPricing(): Promise<unknown> {
    const json = await this.request<ApiEnvelope<unknown>>('GET', '/v1/pricing');
    return json.data;
  }

  async run(
    offering: OfferingAlias | string,
    target: string,
    options: RunOptions = {},
  ): Promise<{ run: RunQueued; offering: Offering; usage?: Usage; sandbox: boolean }> {
    const resolved = resolveOffering(offering);
    if (!resolved) {
      throw new YsaereConfigError(`Unknown offering "${offering}"`);
    }
    // Sync micro-SKUs return their payload inline with NO run_id, so the
    // queued-run contract below cannot represent them. Point the caller at the
    // dedicated method rather than failing with a misleading 500.
    if (resolved.sync) {
      throw new YsaereConfigError(
        `"${resolved.alias}" is a synchronous offering and returns its result inline. `
        + `Call client.${SYNC_METHOD_FOR_PATH[resolved.path] ?? 'raw'}() instead of client.run().`,
      );
    }
    if (!target?.trim()) {
      throw new YsaereConfigError('target is required');
    }
    const config: Record<string, unknown> = { ...(options.config ?? {}) };
    if (options.domain) config.company_domain = options.domain;

    const json = await this.request<ApiEnvelope<RunQueued>>('POST', resolved.path, {
      target: target.trim(),
      ...(Object.keys(config).length > 0 ? { config } : {}),
    });
    const run = json.data;
    if (!run?.run_id) {
      throw new YsaereApiError(500, 'empty_data', 'API returned no run_id');
    }
    return {
      run: {
        ...run,
        poll_url: run.poll_url ?? `/v1/reports/${run.run_id}`,
      },
      offering: resolved,
      usage: json.usage,
      sandbox: this.isSandbox,
    };
  }

  /**
   * Sync entity classify (NVIDIA NIM Nano) — 10 credits.
   * Returns labels in one response (not a swarm run_id).
   */
  async classify(
    input:
      | string
      | { target: string; context?: string }
      | { candidates: Array<{ name: string; context?: string }> },
  ): Promise<{ data: unknown; usage?: Usage; sandbox: boolean }> {
    let body: Record<string, unknown>;
    if (typeof input === 'string') {
      if (!input.trim()) throw new YsaereConfigError('classify target is required');
      body = { target: input.trim() };
    } else {
      body = input as Record<string, unknown>;
    }
    const json = await this.request<ApiEnvelope<unknown>>('POST', '/v1/intel/classify', body);
    if (!json.data) throw new YsaereApiError(500, 'empty_data', 'No classify payload');
    return { data: json.data, usage: json.usage, sandbox: this.isSandbox };
  }

  /**
   * Sync Nemotron quick brief (NVIDIA NIM Super) — 20 credits.
   * Returns a short JSON brief in one response (not a swarm run_id).
   */
  async quickBrief(
    input: string | { target: string; focus?: string; context?: string },
  ): Promise<{ data: unknown; usage?: Usage; sandbox: boolean }> {
    let body: Record<string, unknown>;
    if (typeof input === 'string') {
      if (!input.trim()) throw new YsaereConfigError('quickBrief target is required');
      body = { target: input.trim() };
    } else {
      body = input as Record<string, unknown>;
    }
    const json = await this.request<ApiEnvelope<unknown>>('POST', '/v1/intel/quick-brief', body);
    if (!json.data) throw new YsaereApiError(500, 'empty_data', 'No quick-brief payload');
    return { data: json.data, usage: json.usage, sandbox: this.isSandbox };
  }

  /**
   * Sync sourced brief (Exa web ± Vault + NIM Super) — 40 credits.
   */
  async sourcedBrief(
    input:
      | string
      | {
          target: string;
          focus?: string;
          context?: string;
          sources?: Array<'web' | 'vault'>;
          file_ids?: string[];
        },
  ): Promise<{ data: unknown; usage?: Usage; sandbox: boolean }> {
    let body: Record<string, unknown>;
    if (typeof input === 'string') {
      if (!input.trim()) throw new YsaereConfigError('sourcedBrief target is required');
      body = { target: input.trim() };
    } else {
      body = input as Record<string, unknown>;
    }
    const json = await this.request<ApiEnvelope<unknown>>('POST', '/v1/intel/sourced-brief', body);
    if (!json.data) throw new YsaereApiError(500, 'empty_data', 'No sourced-brief payload');
    return { data: json.data, usage: json.usage, sandbox: this.isSandbox };
  }

  /**
   * Sync Vault chunk search (no LLM narrative) — 5 credits.
   */
  async vaultSearch(input: {
    query: string;
    limit?: number;
    min_similarity?: number;
    file_ids?: string[];
  }): Promise<{ data: unknown; usage?: Usage; sandbox: boolean }> {
    if (!input?.query?.trim()) throw new YsaereConfigError('vaultSearch query is required');
    const json = await this.request<ApiEnvelope<unknown>>('POST', '/v1/intel/vault-search', input);
    if (!json.data) throw new YsaereApiError(500, 'empty_data', 'No vault-search payload');
    return { data: json.data, usage: json.usage, sandbox: this.isSandbox };
  }

  async getReport(runId: string): Promise<ReportPayload> {
    const json = await this.request<ApiEnvelope<ReportPayload>>(
      'GET',
      `/v1/reports/${encodeURIComponent(runId)}`,
    );
    if (!json.data) throw new YsaereApiError(500, 'empty_data', 'No report payload');
    return json.data;
  }

  async getProvenance(runId: string): Promise<ProvenancePayload> {
    const json = await this.request<ApiEnvelope<ProvenancePayload>>(
      'GET',
      `/v1/reports/${encodeURIComponent(runId)}/provenance`,
    );
    if (!json.data) throw new YsaereApiError(500, 'empty_data', 'No provenance payload');
    return json.data;
  }

  /**
   * Browse published marketplace agents (discover → pay-per-call).
   * Uses authed `/v1/marketplace/agents` so the same key works end-to-end.
   */
  async listAgents(options: ListAgentsOptions = {}): Promise<ListAgentsResult> {
    const qs = new URLSearchParams();
    if (options.search) qs.set('search', options.search);
    if (options.category) qs.set('category', options.category);
    if (options.limit != null) qs.set('limit', String(options.limit));
    const path = `/v1/marketplace/agents${qs.toString() ? `?${qs}` : ''}`;
    const json = await this.request<ApiEnvelope<ListAgentsResult>>('GET', path);
    if (!json.data) throw new YsaereApiError(500, 'empty_data', 'No agents payload');
    return {
      agents: json.data.agents ?? [],
      total: json.data.total ?? 0,
      status: json.data.status,
    };
  }

  /**
   * Invoke a published marketplace agent by id or slug.
   * Debits the agent's credit_cost from the caller's prepaid balance.
   */
  async runAgent(
    idOrSlug: string,
    options: RunAgentOptions = {},
  ): Promise<{ run: MarketplaceRunQueued; usage?: Usage; sandbox: boolean }> {
    if (!idOrSlug?.trim()) {
      throw new YsaereConfigError('idOrSlug is required');
    }
    const body: Record<string, unknown> = {
      input: options.input ?? {},
      ...(options.target ? { target: options.target } : {}),
      ...(options.acknowledge_third_party_agent
        ? { acknowledge_third_party_agent: true }
        : {}),
    };
    const json = await this.request<ApiEnvelope<MarketplaceRunQueued>>(
      'POST',
      `/v1/marketplace/agents/${encodeURIComponent(idOrSlug.trim())}/run`,
      body,
    );
    const run = json.data;
    if (!run?.run_id) {
      throw new YsaereApiError(500, 'empty_data', 'API returned no run_id');
    }
    return {
      run: {
        ...run,
        poll_url: run.poll_url ?? `/v1/reports/${run.run_id}`,
      },
      usage: json.usage,
      sandbox: this.isSandbox,
    };
  }

  /** Poll until completed / failed / timeout. */
  async waitForReport(runId: string, options: WaitOptions = {}): Promise<ReportPayload> {
    const intervalMs = options.intervalMs ?? 5_000;
    // Measured, not guessed: Company Intelligence ~1,185s and Market
    // Intelligence ~2,119s. The old 900_000 default expired *before* a normal
    // CI run finished, so waitForReport threw on healthy runs.
    const timeoutMs = options.timeoutMs ?? 3_600_000;
    const deadline = Date.now() + timeoutMs;
    let last = '';

    while (Date.now() < deadline) {
      if (options.signal?.aborted) {
        throw new YsaereConfigError('wait aborted');
      }
      const report = await this.getReport(runId);
      const status = report.status ?? 'unknown';
      if (status !== last) {
        options.onStatus?.(status);
        last = status;
      }
      if (status === 'completed') return report;
      if (status === 'failed' || status === 'cancelled' || status === 'error') {
        throw new YsaereApiError(409, 'run_failed', `Run ended with status=${status}`);
      }
      // Never sleep past the deadline.
      await sleep(Math.max(0, Math.min(intervalMs, deadline - Date.now())), options.signal);
    }
    throw new YsaereTimeoutError(
      `Timed out after ${timeoutMs}ms (last=${last || 'unknown'})`,
      timeoutMs,
    );
  }

  /**
   * Escape hatch for callers that must set extra request headers — notably the
   * x402 payment flow, which needs `Accept-Payment` and `Payment-Signature`.
   * Prefer the typed methods above for everything else.
   */
  async raw<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    headers?: Record<string, string>,
  ): Promise<T> {
    return this.request<T>(method, path, body, headers);
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
  ): Promise<T> {
    const url = `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
    // Only replay requests that cannot double-charge. A POST starts a paid run,
    // so it is retried only when the caller supplied an Idempotency-Key.
    const idempotent = method === 'GET' || hasIdempotencyKey(extraHeaders);
    let attempt = 0;

    for (;;) {
      let res: Response;
      try {
        res = await this.fetchImpl(url, {
          method,
          headers: {
            authorization: `Bearer ${this.apiKey}`,
            accept: 'application/json',
            'x-ysaere-client': SDK_CLIENT_TAG,
            ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
            ...(extraHeaders ?? {}),
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(this.requestTimeoutMs),
        });
      } catch (err) {
        const isAbort = (err as { name?: string })?.name === 'TimeoutError'
          || (err as { name?: string })?.name === 'AbortError';
        if (isAbort && !idempotent) {
          throw new YsaereTimeoutError(
            `Request timed out after ${this.requestTimeoutMs}ms`,
            this.requestTimeoutMs,
          );
        }
        if (attempt < this.maxRetries && idempotent) {
          await sleep(backoffMs(attempt));
          attempt++;
          continue;
        }
        if (isAbort) {
          throw new YsaereTimeoutError(
            `Request timed out after ${this.requestTimeoutMs}ms`,
            this.requestTimeoutMs,
          );
        }
        throw err;
      }

      const text = await res.text();
      let json: unknown = null;
      if (text) {
        try {
          json = JSON.parse(text) as unknown;
        } catch {
          if (res.ok) {
            throw new YsaereApiError(res.status, 'invalid_json', `Non-JSON response (${res.status})`);
          }
          // A non-JSON error body is an edge/proxy failure — keep it retryable.
          json = null;
        }
      }

      if (!res.ok) {
        const retryable = res.status === 429 || res.status >= 500;
        if (retryable && idempotent && attempt < this.maxRetries) {
          await sleep(retryAfterMs(res.headers) ?? backoffMs(attempt));
          attempt++;
          continue;
        }
        const err = (json as ApiEnvelope<unknown> | null)?.error;
        throw new YsaereApiError(
          res.status,
          err?.code ?? 'http_error',
          err?.message ?? `HTTP ${res.status}`,
          // Carry the whole body — x402 recovers the payment challenge from it.
          json,
        );
      }

      return json as T;
    }
  }
}

/** Exponential backoff with full jitter, capped at 8s. */
function backoffMs(attempt: number): number {
  return Math.floor(Math.random() * Math.min(8_000, 250 * 2 ** attempt));
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new YsaereConfigError('wait aborted'));
      return;
    }
    // Detach the abort listener on the normal path too — `{ once: true }` only
    // removes it if `abort` actually fires, so a long-lived shared signal would
    // otherwise accumulate one listener per poll.
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new YsaereConfigError('wait aborted'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
