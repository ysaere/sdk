import { describe, expect, it } from 'vitest';
import { OFFERINGS, resolveOffering } from './offerings.js';

/** Debiting intel tools exposed on the Ysaere MCP server → REST path + credits. */
const MCP_DIRECTORY_INTEL = [
  { tool: 'company_intelligence', path: '/v1/intel/ci-report', credits: 100 },
  { tool: 'competitive_intelligence', path: '/v1/intel/ci-report', credits: 100 },
  { tool: 'market_intelligence', path: '/v1/intel/market-report', credits: 150 },
  { tool: 'angel_intelligence', path: '/v1/intel/angel-report', credits: 50 },
  { tool: 'angel_deep_intelligence', path: '/v1/intel/angel-deep-report', credits: 90 },
  { tool: 'due_diligence', path: '/v1/intel/dd-report', credits: 200 },
  { tool: 'security_assessment', path: '/v1/intel/security-scan', credits: 75 },
] as const;

describe('SDK offerings ↔ classify sync SKU', () => {
  it('resolves classify aliases to /v1/intel/classify at 10cr', () => {
    expect(resolveOffering('classify')?.path).toBe('/v1/intel/classify');
    expect(resolveOffering('classify')?.credits).toBe(10);
    expect(resolveOffering('classify-entities')?.swarmType).toBe('CLASSIFY');
  });

  it('resolves quick-brief aliases to /v1/intel/quick-brief at 20cr', () => {
    expect(resolveOffering('quick-brief')?.path).toBe('/v1/intel/quick-brief');
    expect(resolveOffering('brief')?.credits).toBe(20);
    expect(resolveOffering('nemotron-brief')?.swarmType).toBe('QUICK_BRIEF');
  });
});

describe('SDK offerings ↔ MCP Directory', () => {
  it('covers every default Directory intel tool with matching path + credits', () => {
    for (const row of MCP_DIRECTORY_INTEL) {
      const hit = OFFERINGS.find((o) => o.mcpTool === row.tool);
      expect(hit, `missing mcpTool ${row.tool}`).toBeTruthy();
      expect(hit!.path).toBe(row.path);
      expect(hit!.credits).toBe(row.credits);
    }
  });

  it('resolves MCP kebab aliases', () => {
    expect(resolveOffering('security-assessment')?.path).toBe('/v1/intel/security-scan');
    expect(resolveOffering('competitive-intelligence')?.mcpTool).toBe('competitive_intelligence');
    expect(resolveOffering('angel-deep-intelligence')?.credits).toBe(90);
  });

  it('does not expose gated CRE / Trust Check paths', () => {
    const paths = new Set(OFFERINGS.map((o) => o.path));
    expect(paths.has('/v1/intel/trust-check')).toBe(false);
    expect([...paths].some((p) => p.includes('/cre/'))).toBe(false);
  });

  it('exposes Retail REST paths with the catalog credits', () => {
    expect(resolveOffering('retail')?.credits).toBe(25);
    expect(resolveOffering('retail-deep')?.path).toBe('/v1/intel/retail-insights-deep');
  });

  it('does not resolve the retired Congress / politician aliases', () => {
    expect(resolveOffering('politician')).toBeNull();
    expect(resolveOffering('congress-insider-trades')).toBeNull();
    const paths = new Set(OFFERINGS.map((o) => o.path));
    expect(paths.has('/v1/intel/politician-trades')).toBe(false);
  });
});
