import { describe, expect, it } from 'vitest';
import { appOf, VERSION_HEADER } from './app.js';
import { settingsOf } from './settings.js';

const settings = {
  environment: 'staging',
  version: '0.1.0',
  commit: 'abc1234',
  memorysmith: 'https://stg.memorysmith.app',
};

describe('the health of the API', () => {
  const app = appOf(settings);

  it('says what the environment serves and the MemorySmith it pairs with', async () => {
    const response = await app.request('/api/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok', ...settings });
    expect(response.headers.get(VERSION_HEADER)).toBe('0.1.0');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('answers 404 outside its routes, still naming the version', async () => {
    const response = await app.request('/api/nothing');
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'not_found' });
    expect(response.headers.get(VERSION_HEADER)).toBe('0.1.0');
  });

  it('serves nothing outside /api', async () => {
    expect((await app.request('/health')).status).toBe(404);
  });
});

describe('the settings of the function', () => {
  const env = {
    CHAT_ENVIRONMENT: 'staging',
    CHAT_VERSION: '0.1.0',
    CHAT_COMMIT: 'abc1234',
    MEMORYSMITH_ORIGIN: 'https://stg.memorysmith.app',
  };

  it('are read from its variables', () => {
    expect(settingsOf(env)).toEqual(settings);
  });

  it.each(Object.keys(env))('refuse to start without %s', (name) => {
    expect(() => settingsOf({ ...env, [name]: ' ' })).toThrow(`The function has no ${name}.`);
  });
});
