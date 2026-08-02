/**
 * Machine offerings for the TypeScript SDK — REST /v1/intel paths + credits.
 *
 * `mcpTool` is DOCUMENTATION ONLY — nothing resolves through it at runtime; the
 * SDK calls `path`. It names the equivalent tool on the Ysaere MCP server, or
 * null where that server exposes no equivalent. The MCP catalog is narrower
 * than this one by design; reach the rest over REST.
 *
 * Credits below are a convenience mirror and can drift.
 * `client.getPricing()` is authoritative.
 */

export type OfferingAlias =
  | 'ci'
  | 'company'
  | 'company-intelligence'
  | 'competitive'
  | 'competitive-intelligence'
  | 'market'
  | 'market-intelligence'
  | 'angel'
  | 'angel-intelligence'
  | 'angel-deep'
  | 'angel-deep-intelligence'
  | 'dd'
  | 'deal-analysis'
  | 'due-diligence'
  | 'security'
  | 'security-assessment'
  | 'security-scan'
  | 'retail'
  | 'retail-insights'
  | 'retail-deep'
  | 'retail-insights-deep'
  | 'classify'
  | 'entity-classify'
  | 'classify-entities'
  | 'quick-brief'
  | 'brief'
  | 'nemotron-brief'
  | 'sourced-brief'
  | 'evidence-brief'
  | 'vault-search';

export interface Offering {
  alias: OfferingAlias;
  path: string;
  credits: number;
  label: string;
  swarmType: string;
  /** Primary MCP tool name (may be env-gated on the MCP server). */
  mcpTool: string | null;
  /**
   * Sync micro-SKU: the endpoint returns the payload in ONE response with no
   * `run_id`. `run()` rejects these — call the dedicated method instead.
   * The CLI catalog mirrors this table; a release gate checks the two agree.
   */
  sync?: boolean;
  /** Body field is `query`, not `target` (vault search). */
  vaultQuery?: boolean;
}

export const OFFERINGS: readonly Offering[] = [
  { alias: 'classify', path: '/v1/intel/classify', credits: 10, label: 'Entity Classify (sync)', swarmType: 'CLASSIFY', mcpTool: null, sync: true },
  { alias: 'entity-classify', path: '/v1/intel/classify', credits: 10, label: 'Entity Classify (sync)', swarmType: 'CLASSIFY', mcpTool: null, sync: true },
  { alias: 'classify-entities', path: '/v1/intel/classify', credits: 10, label: 'Entity Classify (sync)', swarmType: 'CLASSIFY', mcpTool: null, sync: true },
  { alias: 'quick-brief', path: '/v1/intel/quick-brief', credits: 20, label: 'Quick Brief (sync)', swarmType: 'QUICK_BRIEF', mcpTool: null, sync: true },
  { alias: 'brief', path: '/v1/intel/quick-brief', credits: 20, label: 'Quick Brief (sync)', swarmType: 'QUICK_BRIEF', mcpTool: null, sync: true },
  { alias: 'nemotron-brief', path: '/v1/intel/quick-brief', credits: 20, label: 'Quick Brief (sync)', swarmType: 'QUICK_BRIEF', mcpTool: null, sync: true },
  { alias: 'sourced-brief', path: '/v1/intel/sourced-brief', credits: 40, label: 'Sourced Brief (sync)', swarmType: 'SOURCED_BRIEF', mcpTool: null, sync: true },
  { alias: 'evidence-brief', path: '/v1/intel/sourced-brief', credits: 40, label: 'Sourced Brief (sync)', swarmType: 'SOURCED_BRIEF', mcpTool: null, sync: true },
  { alias: 'vault-search', path: '/v1/intel/vault-search', credits: 5, label: 'Vault Search (sync)', swarmType: 'VAULT_SEARCH', mcpTool: null, sync: true, vaultQuery: true },
  { alias: 'ci', path: '/v1/intel/ci-report', credits: 100, label: 'Company Intelligence', swarmType: 'CI', mcpTool: 'company_intelligence' },
  { alias: 'company', path: '/v1/intel/ci-report', credits: 100, label: 'Company Intelligence', swarmType: 'CI', mcpTool: 'company_intelligence' },
  { alias: 'company-intelligence', path: '/v1/intel/ci-report', credits: 100, label: 'Company Intelligence', swarmType: 'CI', mcpTool: 'company_intelligence' },
  { alias: 'competitive', path: '/v1/intel/ci-report', credits: 100, label: 'Company Intelligence', swarmType: 'CI', mcpTool: 'competitive_intelligence' },
  { alias: 'competitive-intelligence', path: '/v1/intel/ci-report', credits: 100, label: 'Company Intelligence', swarmType: 'CI', mcpTool: 'competitive_intelligence' },
  { alias: 'market', path: '/v1/intel/market-report', credits: 150, label: 'Market Intelligence', swarmType: 'CI_MARKET', mcpTool: 'market_intelligence' },
  { alias: 'market-intelligence', path: '/v1/intel/market-report', credits: 150, label: 'Market Intelligence', swarmType: 'CI_MARKET', mcpTool: 'market_intelligence' },
  { alias: 'angel', path: '/v1/intel/angel-report', credits: 50, label: 'Angel Intelligence', swarmType: 'CI_ANGEL', mcpTool: 'angel_intelligence' },
  { alias: 'angel-intelligence', path: '/v1/intel/angel-report', credits: 50, label: 'Angel Intelligence', swarmType: 'CI_ANGEL', mcpTool: 'angel_intelligence' },
  { alias: 'angel-deep', path: '/v1/intel/angel-deep-report', credits: 90, label: 'Angel Deep', swarmType: 'CI_ANGEL_DEEP', mcpTool: 'angel_deep_intelligence' },
  { alias: 'angel-deep-intelligence', path: '/v1/intel/angel-deep-report', credits: 90, label: 'Angel Deep', swarmType: 'CI_ANGEL_DEEP', mcpTool: 'angel_deep_intelligence' },
  { alias: 'dd', path: '/v1/intel/dd-report', credits: 200, label: 'Due Diligence', swarmType: 'DD', mcpTool: 'due_diligence' },
  { alias: 'deal-analysis', path: '/v1/intel/dd-report', credits: 200, label: 'Due Diligence', swarmType: 'DD', mcpTool: 'due_diligence' },
  { alias: 'due-diligence', path: '/v1/intel/dd-report', credits: 200, label: 'Due Diligence', swarmType: 'DD', mcpTool: 'due_diligence' },
  { alias: 'security', path: '/v1/intel/security-scan', credits: 75, label: 'Security Assessment', swarmType: 'SECURITY', mcpTool: 'security_assessment' },
  { alias: 'security-assessment', path: '/v1/intel/security-scan', credits: 75, label: 'Security Assessment', swarmType: 'SECURITY', mcpTool: 'security_assessment' },
  { alias: 'security-scan', path: '/v1/intel/security-scan', credits: 75, label: 'Security Assessment', swarmType: 'SECURITY', mcpTool: 'security_assessment' },
  { alias: 'retail', path: '/v1/intel/retail-insights', credits: 25, label: 'Retail Insights', swarmType: 'RETAIL_INSIGHTS', mcpTool: null },
  { alias: 'retail-insights', path: '/v1/intel/retail-insights', credits: 25, label: 'Retail Insights', swarmType: 'RETAIL_INSIGHTS', mcpTool: null },
  { alias: 'retail-deep', path: '/v1/intel/retail-insights-deep', credits: 75, label: 'Retail Insights Deep Dive', swarmType: 'RETAIL_INSIGHTS_DEEP', mcpTool: null },
  { alias: 'retail-insights-deep', path: '/v1/intel/retail-insights-deep', credits: 75, label: 'Retail Insights Deep Dive', swarmType: 'RETAIL_INSIGHTS_DEEP', mcpTool: null },
] as const;

const BY_ALIAS = new Map<string, Offering>(OFFERINGS.map((o) => [o.alias, o]));

export function resolveOffering(alias: string): Offering | null {
  return BY_ALIAS.get(alias.trim().toLowerCase()) ?? null;
}
