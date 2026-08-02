export interface Balance {
  balance: number;
  lifetime_spent?: number;
  mcp_enabled?: boolean;
}

export interface RunQueued {
  run_id: string;
  status: string;
  poll_url?: string;
  message?: string;
}

export interface Usage {
  credits_consumed?: number;
  balance_remaining?: number;
}

export interface ReportSection {
  section_id?: string;
  title?: string;
  narrative?: string;
  content?: string;
  body?: string;
  confidence?: number;
  data_sources?: unknown[];
}

export interface ReportPayload {
  run_id: string;
  status: string;
  swarm_type?: string;
  target?: string;
  created_at?: string;
  completed_at?: string;
  estimated_completion?: string | null;
  quality_score?: number | null;
  report?: {
    schema_version?: string;
    sections?: ReportSection[] | Record<string, unknown>;
  };
}

export interface ProvenancePayload {
  run_id: string;
  provenance_chain?: unknown[];
  [key: string]: unknown;
}

export interface ApiEnvelope<T> {
  data?: T;
  usage?: Usage;
  provenance?: unknown;
  error?: { code?: string; message?: string };
}

export interface RunOptions {
  /** Optional company domain (hostname) for research prefill. */
  domain?: string;
  /** Extra config merged into POST body.config */
  config?: Record<string, unknown>;
}

export interface WaitOptions {
  intervalMs?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  onStatus?: (status: string) => void;
}

/** Published marketplace agent summary (machine discover). */
export interface MarketplaceAgent {
  id?: string;
  slug: string;
  name: string;
  description?: string;
  category?: string;
  credit_cost: number;
  rating?: number;
  run_count?: number;
  developer_display_name?: string;
  invocation_mode?: string;
  [key: string]: unknown;
}

export interface ListAgentsOptions {
  search?: string;
  category?: string;
  limit?: number;
}

export interface ListAgentsResult {
  agents: MarketplaceAgent[];
  total: number;
  status?: string;
}

export interface RunAgentOptions {
  /** Free-form target / company / query when the agent accepts it. */
  target?: string;
  /** Structured input matching the agent's input_schema. */
  input?: Record<string, unknown>;
  /** Required for third-party marketplace agents. */
  acknowledge_third_party_agent?: boolean;
}

export interface MarketplaceRunQueued {
  run_id: string;
  status: string;
  agent_id?: string;
  agent_slug?: string;
  message?: string;
  poll_url?: string;
}
