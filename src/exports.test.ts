import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as sdk from './index.js';

/**
 * The package entry point is the contract. `YsaereTimeoutError` was documented
 * in the README and re-exported from nowhere, so the import the docs told people
 * to write did not resolve — shipped that way in 0.2.1 and 0.2.2. These tests
 * make the entry point answerable to the documentation.
 */
describe('public entry point', () => {
  const README = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

  it('exports every runtime symbol the README tells people to import', () => {
    // Pull the named imports out of every ```ts block that imports from the package.
    const documented = new Set<string>();
    for (const m of README.matchAll(/import\s*\{([^}]+)\}\s*from\s*'@ysaere\/sdk'/g)) {
      for (const name of m[1].split(',')) {
        const clean = name.trim().replace(/^type\s+/, '');
        if (clean) documented.add(clean);
      }
    }
    expect(documented.size).toBeGreaterThan(0);
    const missing = [...documented].filter((n) => !(n in sdk));
    expect(missing, `documented but not exported: ${missing.join(', ')}`).toEqual([]);
  });

  it('exports the error classes an integrator must branch on', () => {
    for (const name of ['YsaereApiError', 'YsaereConfigError', 'YsaereTimeoutError']) {
      expect(typeof (sdk as Record<string, unknown>)[name], name).toBe('function');
    }
  });

  it('exports the x402 safety gate, not just the convenience wrapper', () => {
    // A caller doing a bespoke payment flow needs to validate a challenge
    // without going through requestWithX402Pay.
    expect(typeof sdk.assertChallengeAcceptable).toBe('function');
    expect(typeof sdk.parseX402Challenge).toBe('function');
  });
});
