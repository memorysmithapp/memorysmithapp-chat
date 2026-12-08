/**
 * The routes of the API, all under `/api`, the path the distribution sends to
 * this function (ADR-004). Today only `/api/health`, which the smoke of a
 * delivery reads to know what the environment serves.
 */

import { Hono } from 'hono';
import type { Settings } from './settings.js';

/** The header every answer carries, so a client can tell which version answered. */
export const VERSION_HEADER = 'x-memorysmith-chat-version';

export function appOf(settings: Settings): Hono {
  const app = new Hono().basePath('/api');

  app.use('*', async (c, next) => {
    await next();
    c.header(VERSION_HEADER, settings.version);
    c.header('cache-control', 'no-store');
  });

  app.get('/health', (c) =>
    c.json({
      status: 'ok',
      environment: settings.environment,
      version: settings.version,
      commit: settings.commit,
      memorysmith: settings.memorysmith,
    }),
  );

  app.notFound((c) => c.json({ error: 'not_found' }, 404));

  return app;
}
