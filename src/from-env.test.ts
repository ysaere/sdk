import { describe, expect, it } from 'vitest';
import { YsaereClient } from './client.js';
import { YsaereConfigError } from './errors.js';

describe('YsaereClient.fromEnv', () => {
  it('requires key', () => {
    expect(() => YsaereClient.fromEnv({})).toThrow(YsaereConfigError);
  });

  it('loads prod key', () => {
    const c = YsaereClient.fromEnv({ YSAERE_API_KEY: 'ysa_prod_x' });
    expect(c.isSandbox).toBe(false);
    expect(c.baseUrl).toBe('https://api.ysaere.com');
  });

  it('sandbox requires YSAERE_ALLOW_SANDBOX', () => {
    expect(() => YsaereClient.fromEnv({ YSAERE_API_KEY: 'ysa_test_x' })).toThrow(/allowSandbox|Sandbox/i);
    const c = YsaereClient.fromEnv({
      YSAERE_API_KEY: 'ysa_test_x',
      YSAERE_ALLOW_SANDBOX: '1',
    });
    expect(c.isSandbox).toBe(true);
  });
});
