/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'reflect-metadata';
import express from 'express';
import http from 'http';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, NestExpressApplication } from '@nestjs/platform-express';
import { loadBackendEnv } from './env.util.ts';
import { createCorsMiddleware } from './cors.util.ts';
import { AppModule } from './app.module.ts';
import { DatabaseService } from './database/database.service.ts';
import { GeminiService } from './gemini/gemini.service.ts';
import { attachWebSocketBridges } from './gemini/gemini-live.bridge.ts';

loadBackendEnv();

async function bootstrap(): Promise<void> {
  const expressApp = express();
  const httpServer = http.createServer(expressApp);
  const port = Number(process.env.PORT) || 8000;

  expressApp.use(express.json({ limit: '50mb' }));
  expressApp.use(express.urlencoded({ extended: true, limit: '50mb' }));
  expressApp.use('/api', createCorsMiddleware());

  const nestApp = await NestFactory.create<NestExpressApplication>(
    AppModule,
    new ExpressAdapter(expressApp),
    {
      bodyParser: false,
      logger: ['error', 'warn', 'log'],
    }
  );

  nestApp.setGlobalPrefix('api');
  await nestApp.init();

  const databaseService = nestApp.get(DatabaseService);
  const geminiService = nestApp.get(GeminiService);
  attachWebSocketBridges(httpServer, geminiService, databaseService);

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(
      `[Notiq-Kids NestJS Backend] Running on http://localhost:${port} (DB mode: ${databaseService.getMode()})`
    );
  });
}

bootstrap().catch((err) => {
  console.error('[Notiq-Kids NestJS Backend] Failed to start:', err);
  process.exit(1);
});
