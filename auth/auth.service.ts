/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import crypto from 'crypto';
import { DatabaseService } from '../database/database.service.ts';
import {
  PublicUserRecord,
  StoredUserRecord,
  getDefaultAvatarForRole,
  sanitizeUser,
} from '../database/user.schema.ts';
import { hashPassword, verifyPassword } from './password.util.ts';
import {
  AuthTokenPayload,
  revokeAccessToken,
  signAccessToken,
} from './jwt.util.ts';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Injectable()
export class AuthService implements OnModuleInit {
  private bootstrapLock = false;

  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  async onModuleInit(): Promise<void> {
    const envEmail = process.env.SUPERADMIN_EMAIL?.trim().toLowerCase();
    const envPassword = process.env.SUPERADMIN_PASSWORD?.trim();

    if (!envEmail || !envPassword) {
      return;
    }

    if (!EMAIL_PATTERN.test(envEmail) || envPassword.length < 6) {
      console.warn(
        '[NestJS Auth] SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD env values are invalid; skipping env seed.'
      );
      return;
    }

    const passwordHash = await hashPassword(envPassword);
    const existing = await this.db.findByEmail(envEmail);

    if (existing) {
      await this.db.updateById(existing.id, {
        role: 'superadmin',
        status: 'active',
        passwordHash,
      });
      console.log('[NestJS Auth] Synced SuperAdmin account from server environment.');
      return;
    }

    const record: StoredUserRecord = {
      id: `user-sa-${crypto.randomBytes(6).toString('hex')}`,
      email: envEmail,
      name: 'SuperAdmin',
      passwordHash,
      role: 'superadmin',
      avatar: getDefaultAvatarForRole('superadmin'),
      status: 'active',
      phone: '',
      organization: 'Notiq-Kids',
      createdAt: new Date().toISOString().slice(0, 10),
      createdBy: 'env',
      parentIds: [],
      childrenIds: [],
      assignedStudentIds: [],
    };

    await this.db.create(record);
    console.log('[NestJS Auth] Seeded SuperAdmin account from server environment.');
  }

  async getAuthStatus(): Promise<{
    needsSuperAdminSetup: boolean;
    dbMode: string;
    hasEnvSuperAdmin: boolean;
  }> {
    const hasEnvSuperAdmin = Boolean(
      process.env.SUPERADMIN_EMAIL?.trim() && process.env.SUPERADMIN_PASSWORD?.trim()
    );
    const superAdminCount = await this.db.countByRole('superadmin');
    return {
      needsSuperAdminSetup: !hasEnvSuperAdmin && superAdminCount === 0,
      dbMode: this.db.getMode(),
      hasEnvSuperAdmin,
    };
  }

  async bootstrapSuperAdmin(input: {
    name?: unknown;
    email?: unknown;
    password?: unknown;
    phone?: unknown;
  }): Promise<{ accessToken: string; user: PublicUserRecord }> {
    const hasEnvSuperAdmin = Boolean(
      process.env.SUPERADMIN_EMAIL?.trim() && process.env.SUPERADMIN_PASSWORD?.trim()
    );
    if (hasEnvSuperAdmin) {
      throw new ForbiddenException(
        'SuperAdmin server sozlamalari orqali belgilangan. Kirish sahifasidan foydalaning.'
      );
    }

    if (this.bootstrapLock) {
      throw new ConflictException('SuperAdmin sozlash jarayoni bajarilmoqda');
    }

    this.bootstrapLock = true;
    try {
      const existingAdmins = await this.db.countByRole('superadmin');
      if (existingAdmins > 0) {
        throw new ForbiddenException(
          'SuperAdmin hisobi allaqachon yaratilgan. Email va parol bilan kiring.'
        );
      }

      const rawName = typeof input?.name === 'string' ? input.name.trim() : '';
      const rawEmail = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
      const rawPassword = typeof input?.password === 'string' ? input.password : '';
      const rawPhone = typeof input?.phone === 'string' ? input.phone.trim().slice(0, 40) : '';

      if (!rawName || rawName.length < 2 || rawName.length > 100) {
        throw new BadRequestException('To‘liq ism kamida 2 ta belgidan iborat bo‘lishi kerak');
      }
      if (!rawEmail || !EMAIL_PATTERN.test(rawEmail) || rawEmail.length > 120) {
        throw new BadRequestException('To‘g‘ri email manzilini kiriting');
      }
      if (!rawPassword || rawPassword.length < 6 || rawPassword.length > 128) {
        throw new BadRequestException('Parol kamida 6 ta belgidan iborat bo‘lishi kerak');
      }

      const duplicate = await this.db.findByEmail(rawEmail);
      if (duplicate) {
        throw new ConflictException('Bu email manzili band');
      }

      const passwordHash = await hashPassword(rawPassword);
      const record: StoredUserRecord = {
        id: `user-sa-${crypto.randomBytes(6).toString('hex')}`,
        email: rawEmail,
        name: rawName,
        passwordHash,
        role: 'superadmin',
        avatar: getDefaultAvatarForRole('superadmin'),
        status: 'active',
        phone: rawPhone,
        organization: 'Notiq-Kids',
        createdAt: new Date().toISOString().slice(0, 10),
        createdBy: 'bootstrap',
        parentIds: [],
        childrenIds: [],
        assignedStudentIds: [],
      };

      const saved = await this.db.create(record);
      const publicUser = sanitizeUser(saved);
      const accessToken = signAccessToken({
        sub: publicUser.id,
        email: publicUser.email,
        role: publicUser.role,
      });

      return { accessToken, user: publicUser };
    } finally {
      this.bootstrapLock = false;
    }
  }

  async login(input: {
    email?: unknown;
    password?: unknown;
  }): Promise<{ accessToken: string; user: PublicUserRecord }> {
    const rawEmail = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
    const rawPassword = typeof input?.password === 'string' ? input.password : '';

    if (!rawEmail || !rawPassword || !EMAIL_PATTERN.test(rawEmail)) {
      throw new BadRequestException('Email va parolni to‘g‘ri kiriting');
    }

    const userRecord = await this.db.findByEmail(rawEmail);
    if (!userRecord) {
      throw new UnauthorizedException('Email yoki parol noto‘g‘ri');
    }

    if (userRecord.status !== 'active') {
      throw new ForbiddenException('Ushbu hisob vaqtincha bloklangan');
    }

    const isValid = await verifyPassword(rawPassword, userRecord.passwordHash);
    if (!isValid) {
      throw new UnauthorizedException('Email yoki parol noto‘g‘ri');
    }

    const publicUser = sanitizeUser(userRecord);
    const accessToken = signAccessToken({
      sub: publicUser.id,
      email: publicUser.email,
      role: publicUser.role,
    });

    return { accessToken, user: publicUser };
  }

  async registerParent(input: {
    name?: unknown;
    email?: unknown;
    password?: unknown;
    phone?: unknown;
  }): Promise<{ accessToken: string; user: PublicUserRecord }> {
    const rawName = typeof input?.name === 'string' ? input.name.trim() : '';
    const rawEmail = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
    const rawPassword = typeof input?.password === 'string' ? input.password : '';
    const rawPhone = typeof input?.phone === 'string' ? input.phone.trim().slice(0, 40) : '';

    if (!rawName || rawName.length < 2 || rawName.length > 100) {
      throw new BadRequestException('To‘liq ism kamida 2 ta belgidan iborat bo‘lishi kerak');
    }
    if (!rawEmail || !EMAIL_PATTERN.test(rawEmail) || rawEmail.length > 120) {
      throw new BadRequestException('To‘g‘ri email manzilini kiriting');
    }
    if (!rawPassword || rawPassword.length < 6 || rawPassword.length > 128) {
      throw new BadRequestException('Parol kamida 6 ta belgidan iborat bo‘lishi kerak');
    }
    if (!rawPhone || rawPhone.length < 7) {
      throw new BadRequestException('Telefon raqamini to‘g‘ri kiriting');
    }

    const duplicate = await this.db.findByEmail(rawEmail);
    if (duplicate) {
      throw new ConflictException(
        'Bu email manzili allaqachon ro‘yxatdan o‘tgan. Kirish bo‘limidan foydalaning.'
      );
    }

    const passwordHash = await hashPassword(rawPassword);

    // Role is strictly locked to 'parent' on the server regardless of request payload
    const record: StoredUserRecord = {
      id: `user-par-${crypto.randomBytes(6).toString('hex')}`,
      email: rawEmail,
      name: rawName,
      passwordHash,
      role: 'parent',
      avatar: getDefaultAvatarForRole('parent'),
      status: 'active',
      phone: rawPhone,
      organization: '',
      createdAt: new Date().toISOString().slice(0, 10),
      createdBy: 'self-register',
      parentIds: [],
      childrenIds: [],
      assignedStudentIds: [],
    };

    const saved = await this.db.create(record);
    const publicUser = sanitizeUser(saved);
    const accessToken = signAccessToken({
      sub: publicUser.id,
      email: publicUser.email,
      role: 'parent',
    });

    return { accessToken, user: publicUser };
  }

  logout(payload?: AuthTokenPayload): { success: boolean } {
    if (payload) {
      revokeAccessToken(payload);
    }
    return { success: true };
  }
}
