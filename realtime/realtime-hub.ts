/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { WebSocket } from 'ws';
import { verifyAccessToken } from '../auth/jwt.util.ts';
import type { BackendUserRole } from '../database/user.schema.ts';
import type { DatabaseService } from '../database/database.service.ts';

export interface RealtimeClientMeta {
  ws: WebSocket;
  userId: string;
  role: BackendUserRole;
  name: string;
  isAlive: boolean;
}

export interface RealtimeOutboundEvent {
  type:
    | 'auth:ok'
    | 'auth:error'
    | 'student:activity'
    | 'student:progress_updated'
    | 'student:assignment_updated'
    | 'student:presence'
    | 'pong';
  [key: string]: unknown;
}

class RealtimeHub {
  private readonly clientsByUser = new Map<string, Set<RealtimeClientMeta>>();
  private readonly metaBySocket = new Map<WebSocket, RealtimeClientMeta>();
  private db: DatabaseService | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;

  attachDatabase(db: DatabaseService): void {
    this.db = db;
    this.ensureHeartbeat();
  }

  private ensureHeartbeat(): void {
    if (this.heartbeatTimer) return;
    this.heartbeatTimer = setInterval(() => {
      for (const [ws, meta] of this.metaBySocket.entries()) {
        if (!meta.isAlive) {
          this.removeSocket(ws);
          try {
            ws.terminate();
          } catch {
            // ignore
          }
          continue;
        }
        meta.isAlive = false;
        try {
          ws.ping();
        } catch {
          // ignore
        }
      }
    }, 25_000);
    if (typeof this.heartbeatTimer.unref === 'function') {
      this.heartbeatTimer.unref();
    }
  }

  handleConnection(ws: WebSocket): void {
    // Require client authentication within 10 seconds
    const authTimeout = setTimeout(() => {
      if (!this.metaBySocket.has(ws)) {
        this.safeSend(ws, { type: 'auth:error', message: 'Autentifikatsiya muddati tugadi' });
        try {
          ws.close(4001, 'Auth timeout');
        } catch {
          // ignore
        }
      }
    }, 10_000);

    ws.on('pong', () => {
      const meta = this.metaBySocket.get(ws);
      if (meta) meta.isAlive = true;
    });

    ws.on('message', async (rawData) => {
      let msg: any;
      try {
        msg = JSON.parse(rawData.toString());
      } catch {
        return;
      }

      if (msg?.type === 'ping') {
        const meta = this.metaBySocket.get(ws);
        if (meta) meta.isAlive = true;
        this.safeSend(ws, { type: 'pong', ts: Date.now() });
        return;
      }

      if (msg?.type === 'auth') {
        clearTimeout(authTimeout);
        const token = typeof msg.token === 'string' ? msg.token.trim() : '';
        const payload = verifyAccessToken(token);
        if (!payload) {
          this.safeSend(ws, { type: 'auth:error', message: 'Token yaroqsiz yoki muddati tugagan' });
          try {
            ws.close(4003, 'Unauthorized');
          } catch {
            // ignore
          }
          return;
        }

        if (!this.db) {
          this.safeSend(ws, { type: 'auth:error', message: 'Server tayyor emas' });
          return;
        }

        const user = await this.db.findById(payload.sub);
        if (!user || user.status !== 'active') {
          this.safeSend(ws, { type: 'auth:error', message: 'Foydalanuvchi faol emas' });
          try {
            ws.close(4003, 'Inactive user');
          } catch {
            // ignore
          }
          return;
        }

        const wasOnline = this.isUserOnline(user.id);

        // Remove any previous registration for this exact socket
        this.removeSocket(ws, false);

        const meta: RealtimeClientMeta = {
          ws,
          userId: user.id,
          role: user.role,
          name: user.name,
          isAlive: true,
        };
        this.metaBySocket.set(ws, meta);
        let socketSet = this.clientsByUser.get(user.id);
        if (!socketSet) {
          socketSet = new Set();
          this.clientsByUser.set(user.id, socketSet);
        }
        socketSet.add(meta);

        this.safeSend(ws, {
          type: 'auth:ok',
          userId: user.id,
          role: user.role,
          connectedAt: new Date().toISOString(),
        });

        // If a student just came online, notify their parents & teacher in real time
        if (user.role === 'student' && !wasOnline) {
          this.broadcastStudentPresence(user.id, user.name, true).catch(() => {});
        }
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      this.removeSocket(ws, true);
    });

    ws.on('error', () => {
      clearTimeout(authTimeout);
      this.removeSocket(ws, true);
    });
  }

  private removeSocket(ws: WebSocket, emitPresenceOnLastDisconnect = true): void {
    const meta = this.metaBySocket.get(ws);
    if (!meta) return;
    this.metaBySocket.delete(ws);

    const set = this.clientsByUser.get(meta.userId);
    if (set) {
      set.delete(meta);
      if (set.size === 0) {
        this.clientsByUser.delete(meta.userId);
        if (emitPresenceOnLastDisconnect && meta.role === 'student') {
          this.broadcastStudentPresence(meta.userId, meta.name, false).catch(() => {});
        }
      }
    }
  }

  isUserOnline(userId: string): boolean {
    const set = this.clientsByUser.get(userId);
    return Boolean(set && set.size > 0);
  }

  async resolveStudentStakeholderIds(studentId: string): Promise<string[]> {
    if (!this.db) return [];
    const allUsers = await this.db.findAll();
    const student = allUsers.find((u) => u.id === studentId && u.role === 'student');
    if (!student) return [];

    const recipients = new Set<string>();
    recipients.add(student.id);

    // Explicit links on student document
    if (student.assignedTeacherId) {
      recipients.add(student.assignedTeacherId);
    }
    if (student.createdBy) {
      recipients.add(student.createdBy);
    }
    for (const pid of student.parentIds || []) {
      if (pid) recipients.add(pid);
    }

    // Reverse links on parents & teachers
    for (const u of allUsers) {
      if (u.status !== 'active') continue;
      if (u.role === 'parent' && (u.childrenIds || []).includes(student.id)) {
        recipients.add(u.id);
      }
      if (u.role === 'teacher' && (u.assignedStudentIds || []).includes(student.id)) {
        recipients.add(u.id);
      }
      if (u.role === 'superadmin') {
        recipients.add(u.id);
      }
    }

    return Array.from(recipients);
  }

  private async broadcastStudentPresence(
    studentId: string,
    studentName: string,
    online: boolean
  ): Promise<void> {
    const recipients = await this.resolveStudentStakeholderIds(studentId);
    this.broadcastToUsers(
      recipients.filter((id) => id !== studentId),
      {
        type: 'student:presence',
        studentId,
        studentName,
        online,
        timestamp: new Date().toISOString(),
      }
    );
  }

  broadcastToUsers(userIds: Iterable<string>, event: RealtimeOutboundEvent): void {
    const payload = JSON.stringify(event);
    const seen = new Set<string>();

    for (const uid of userIds) {
      if (!uid || seen.has(uid)) continue;
      seen.add(uid);

      const sockets = this.clientsByUser.get(uid);
      if (!sockets || sockets.size === 0) continue;

      for (const meta of sockets) {
        if (meta.ws.readyState === meta.ws.OPEN) {
          try {
            meta.ws.send(payload);
          } catch {
            // ignore broken pipe; heartbeat/close handles cleanup
          }
        }
      }
    }
  }

  private safeSend(ws: WebSocket, event: RealtimeOutboundEvent): void {
    if (ws.readyState === ws.OPEN) {
      try {
        ws.send(JSON.stringify(event));
      } catch {
        // ignore
      }
    }
  }
}

export const realtimeHub = new RealtimeHub();
