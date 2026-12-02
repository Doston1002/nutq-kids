/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.ts';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard.ts';
import { RolesGuard } from '../auth/roles.guard.ts';
import { Roles } from '../auth/roles.decorator.ts';
import { StudentsService } from './students.service.ts';

@Controller('students')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StudentsController {
  constructor(
    @Inject(StudentsService) private readonly studentsService: StudentsService
  ) {}

  @Get('me/progress')
  @Roles('student')
  async getMyProgress(@Req() req: AuthenticatedRequest) {
    return this.studentsService.getMyStudentData(req.user!);
  }

  @Put('me/progress')
  @Roles('student')
  async saveMyProgress(
    @Req() req: AuthenticatedRequest,
    @Body() body: { progress?: unknown }
  ) {
    return this.studentsService.saveMyStudentProgress(req.user!, body?.progress);
  }

  @Post('me/activity')
  @Roles('student')
  async recordMyActivity(
    @Req() req: AuthenticatedRequest,
    @Body()
    body: {
      type?: unknown;
      moduleKey?: unknown;
      title?: unknown;
      detail?: unknown;
      isSuccess?: unknown;
      score?: unknown;
      starsEarned?: unknown;
      targetSound?: unknown;
      level?: unknown;
      progress?: unknown;
    }
  ) {
    return this.studentsService.recordMyStudentActivity(req.user!, body || {});
  }

  @Get('parent-overview')
  @Roles('parent')
  async getParentOverview(@Req() req: AuthenticatedRequest) {
    const children = await this.studentsService.getParentChildrenOverview(req.user!);
    return { children };
  }

  @Get('teacher-overview')
  @Roles('teacher', 'superadmin')
  async getTeacherOverview(@Req() req: AuthenticatedRequest) {
    const students = await this.studentsService.getTeacherStudentsOverview(req.user!);
    return { students };
  }

  @Post(':studentId/assignments')
  @Roles('teacher', 'superadmin')
  async createAssignment(
    @Req() req: AuthenticatedRequest,
    @Param('studentId') studentId: string,
    @Body()
    body: {
      title?: unknown;
      description?: unknown;
      type?: unknown;
      targetSound?: unknown;
      dueDate?: unknown;
    }
  ) {
    const assignment = await this.studentsService.createAssignmentForStudent(
      req.user!,
      studentId,
      body || {}
    );
    return { assignment };
  }

  @Patch(':studentId/assignments/:assignmentId/toggle')
  @Roles('student', 'parent', 'teacher', 'superadmin')
  async toggleAssignment(
    @Req() req: AuthenticatedRequest,
    @Param('studentId') studentId: string,
    @Param('assignmentId') assignmentId: string
  ) {
    const assignment = await this.studentsService.toggleAssignment(
      req.user!,
      studentId,
      assignmentId
    );
    return { assignment };
  }
}
