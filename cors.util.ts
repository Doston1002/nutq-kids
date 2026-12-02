/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Request, Response, NextFunction } from 'express';

function buildAllowedOrigins(): Set<string> {
  const allowed = new Set<string>([
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:8000',
    'http://127.0.0.1:8000',
    'http://localhost:8081',
    'http://127.0.0.1:8081',
    'http://localhost:19006',
    'http://127.0.0.1:19006',
  ]);

  const extraOrigins = [process.env.CORS_ORIGIN, process.env.APP_URL]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .flatMap((v) => v.split(','))
    .map((v) => v.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  for (const origin of extraOrigins) {
    allowed.add(origin);
  }

  return allowed;
}

/**
 * Explicit allowlist CORS middleware for authenticated REST endpoints.
 * Never emits wildcard `*` on authenticated routes.
 */
export function createCorsMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    const allowedOrigins = buildAllowedOrigins();

    if (originHeader) {
      const normalizedOrigin = originHeader.replace(/\/+$/, '');
      const host = req.headers.host || '';
      const sameOriginHttp = host ? `http://${host}` : '';
      const sameOriginHttps = host ? `https://${host}` : '';

      const isAllowed =
        allowedOrigins.has(normalizedOrigin) ||
        normalizedOrigin === sameOriginHttp ||
        normalizedOrigin === sameOriginHttps;

      if (isAllowed) {
        res.header('Access-Control-Allow-Origin', originHeader);
        res.header('Vary', 'Origin');
        res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
        res.header('Access-Control-Allow-Credentials', 'true');
      }
    }

    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }

    next();
  };
}
