/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service.ts';
import { PublicUserRecord, sanitizeUser } from '../database/user.schema.ts';
import { AuthTokenPayload, verifyAccessToken } from './jwt.util.ts';

export interface AuthenticatedRequest {
  headers: Record<string, string | string[] | undefined>;
  user?: PublicUserRecord;
  authPayload?: AuthTokenPayload;
}

function getSessionCookieToken(cookieHeader: string | string[] | undefined): string | null {
  const rawHeader = Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader;
  if (!rawHeader) return null;

  const sessionCookie = rawHeader
    .split(';')
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith('notiq_session='));

  if (!sessionCookie) return null;

  try {
    return decodeURIComponent(sessionCookie.slice('notiq_session='.length)) || null;
  } catch {
    return null;
  }
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const rawHeader = req.headers?.authorization;
    const headerStr = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    const bearerToken =
      typeof headerStr === 'string' && headerStr.startsWith('Bearer ')
        ? headerStr.slice(7).trim()
        : '';
    const token = bearerToken || getSessionCookieToken(req.headers?.cookie);

    if (!token) {
      throw new UnauthorizedException('Tizimga kirish talab qilinadi');
    }

    const payload = verifyAccessToken(token);
    if (!payload) {
      throw new UnauthorizedException('Sessiya muddati tugagan yoki token yaroqsiz');
    }

    const userRecord = await this.db.findById(payload.sub);
    if (!userRecord || userRecord.status !== 'active') {
      throw new UnauthorizedException('Foydalanuvchi topilmadi yoki faol emas');
    }

    req.user = sanitizeUser(userRecord);
    req.authPayload = payload;
    return true;
  }
}
