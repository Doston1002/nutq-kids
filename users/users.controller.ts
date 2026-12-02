/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.ts';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard.ts';
import { RolesGuard } from '../auth/roles.guard.ts';
import { Roles } from '../auth/roles.decorator.ts';
import { UsersService } from './users.service.ts';

@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(@Inject(UsersService) private readonly usersService: UsersService) {}

  @Get('teachers')
  @Roles('superadmin', 'teacher', 'parent')
  async listActiveTeachers() {
    const teachers = await this.usersService.listActiveTeachers();
    return { teachers };
  }

  @Get()
  async findVisible(@Req() req: AuthenticatedRequest) {
    const users = await this.usersService.listVisibleUsers(req.user!);
    return { users };
  }

  @Post()
  @Roles('superadmin', 'teacher', 'parent')
  async create(
    @Req() req: AuthenticatedRequest,
    @Body()
    body: {
      name?: unknown;
      role?: unknown;
      email?: unknown;
      password?: unknown;
      phone?: unknown;
      organization?: unknown;
      linkedStudentId?: unknown;
      linkedParentId?: unknown;
      assignedTeacherId?: unknown;
    }
  ) {
    const user = await this.usersService.createUser(req.user!, body || {});
    return { user };
  }

  @Patch(':id/status')
  @Roles('superadmin')
  async toggleStatus(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string
  ) {
    const user = await this.usersService.toggleStatus(req.user!, id);
    return { user };
  }

  @Patch(':id')
  @Roles('parent')
  async updateChild(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body()
    body: {
      name?: unknown;
      email?: unknown;
      password?: unknown;
      phone?: unknown;
      organization?: unknown;
    }
  ) {
    const user = await this.usersService.updateChild(req.user!, id, body || {});
    return { user };
  }

  @Delete(':id')
  @Roles('superadmin', 'parent')
  async remove(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string
  ) {
    return this.usersService.deleteUser(req.user!, id);
  }

  @Post('link-student-teacher')
  @Roles('superadmin')
  async linkStudentTeacher(
    @Body() body: { studentId?: unknown; teacherId?: unknown }
  ) {
    return this.usersService.linkStudentToTeacher(body || {});
  }
}
