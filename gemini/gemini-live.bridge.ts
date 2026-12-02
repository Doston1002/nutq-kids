/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type http from 'http';
import { WebSocketServer } from 'ws';
import type { GeminiService } from './gemini.service.ts';
import type { DatabaseService } from '../database/database.service.ts';
import { realtimeHub } from '../realtime/realtime-hub.ts';

/**
 * Attaches both `/ws/live` (Gemini 3.8 Live Voice API) and `/ws/realtime`
 * (real-time multi-role student progress & activity sync) to an HTTP server.
 */
export function attachWebSocketBridges(
  httpServer: http.Server,
  geminiService: GeminiService,
  databaseService: DatabaseService
): void {
  realtimeHub.attachDatabase(databaseService);

  const liveWss = new WebSocketServer({ noServer: true });
  const realtimeWss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    const parsedUrl = new URL(
      request.url || '',
      `http://${request.headers.host || 'localhost'}`
    );

    if (parsedUrl.pathname === '/ws/live') {
      liveWss.handleUpgrade(request, socket, head, (ws) => {
        liveWss.emit('connection', ws, request);
      });
    } else if (parsedUrl.pathname === '/ws/realtime') {
      realtimeWss.handleUpgrade(request, socket, head, (ws) => {
        realtimeWss.emit('connection', ws, request);
      });
    }
  });

  realtimeWss.on('connection', (clientWs) => {
    realtimeHub.handleConnection(clientWs);
  });

  liveWss.on('connection', async (clientWs) => {
    console.log('[NestJS Live API] Client connected to Notiq-Kids Uzbek Live Voice WebSocket');

    try {
      const liveSession = await geminiService.createLiveSession({
        onmessage: (message) => {
          const content = message.serverContent;
          if (content?.inputTranscription?.text) {
            clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
          }
          if (content?.outputTranscription?.text) {
            clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
          }
          for (const part of content?.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) {
              clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
            }
          }
          if (content?.interrupted) {
            clientWs.send(JSON.stringify({ interrupted: true }));
          }
        },
        onerror: (err) => {
          console.error('[NestJS Live API] Session Error:', err);
          clientWs.send(JSON.stringify({ error: err?.message || 'Live session error' }));
        },
        onclose: () => {
          clientWs.send(JSON.stringify({ closed: true }));
        },
      });

      clientWs.on('message', (rawData) => {
        try {
          const payload = JSON.parse(rawData.toString());
          if (payload.audio) {
            liveSession.sendRealtimeInput({
              audio: { data: payload.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          } else if (payload.text) {
            liveSession.sendRealtimeInput({
              text: payload.text,
            });
          }
        } catch (e) {
          console.error('[NestJS Live API] Failed to parse client message:', e);
        }
      });

      clientWs.on('close', () => {
        try {
          liveSession.close();
        } catch {}
      });
    } catch (err: any) {
      console.error('[NestJS Live API] Failed to initialize gemini-3.8-live session:', err);
      clientWs.send(
        JSON.stringify({
          error: err?.message || 'Jonli ovozli sessiyani ishga tushirib bo‘lmadi',
        })
      );
    }
  });
}
