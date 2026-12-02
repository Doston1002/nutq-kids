/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Body,
  Controller,
  Get,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { AuthService } from './auth.service.ts';
import { JwtAuthGuard } from './jwt-auth.guard.ts';
import type { AuthenticatedRequest } from './jwt-auth.guard.ts';

const SESSION_COOKIE_NAME = 'notiq_session';
const SESSION_COOKIE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

function setSessionCookie(response: Response, accessToken: string): void {
  response.cookie(SESSION_COOKIE_NAME, accessToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_COOKIE_MAX_AGE_MS,
  });
}

function clearSessionCookie(response: Response): void {
  response.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  });
}

@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Get('status')
  async getStatus() {
    return this.authService.getAuthStatus();
  }

  @Post('bootstrap-superadmin')
  async bootstrapSuperAdmin(
    @Body()
    body: {
      name?: unknown;
      email?: unknown;
      password?: unknown;
      phone?: unknown;
    },
    @Res({ passthrough: true }) response: Response
  ) {
    const result = await this.authService.bootstrapSuperAdmin(body || {});
    setSessionCookie(response, result.accessToken);
    return result;
  }

  @Post('login')
  async login(
    @Body() body: { email?: unknown; password?: unknown },
    @Res({ passthrough: true }) response: Response
  ) {
    const result = await this.authService.login(body || {});
    setSessionCookie(response, result.accessToken);
    return result;
  }

  @Post('register')
  async registerParent(
    @Body()
    body: {
      name?: unknown;
      email?: unknown;
      password?: unknown;
      phone?: unknown;
    },
    @Res({ passthrough: true }) response: Response
  ) {
    const result = await this.authService.registerParent(body || {});
    setSessionCookie(response, result.accessToken);
    return result;
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  getMe(@Req() req: AuthenticatedRequest) {
    return { user: req.user };
  }

  @UseGuards(JwtAuthGuard)
  @Post('logout')
  logout(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response
  ) {
    const result = this.authService.logout(req.authPayload);
    clearSessionCookie(response);
    return result;
  }
}
