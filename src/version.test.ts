import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SDK_CLIENT_TAG } from './client.js';

/**
 * The client tag is what the server buckets traffic by. When it drifts from the
 * published version, every call is attributed to the wrong release — which is
 * exactly what happened to 0.2.1 and 0.2.2, both of which reported sdk/0.2.0.
 * `npm version` touches package.json only, so this test is the thing that
 * forces the source constant to follow.
 */
describe('client tag', () => {
  const pkg = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  ) as { version: string };

  it('matches the package version', () => {
    expect(SDK_CLIENT_TAG).toBe(`sdk/${pkg.version}`);
  });

  it('is shaped so the server buckets it under the sdk family', () => {
    expect(SDK_CLIENT_TAG.startsWith('sdk/')).toBe(true);
  });
});
