/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import crypto from 'crypto';
import { DatabaseService } from '../database/database.service.ts';
import { PublicUserRecord, sanitizeUser } from '../database/user.schema.ts';
import {
  StoredAssignmentRecord,
  StoredStudentActivityRecord,
  StudentActivityType,
} from '../database/student-data.schema.ts';
import { realtimeHub } from '../realtime/realtime-hub.ts';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_ASSIGNMENT_TYPES = ['pronunciation', 'story', 'diagnostic', 'exercise'] as const;
const VALID_ACTIVITY_TYPES: StudentActivityType[] = [
  'exercise',
  'pronunciation',
  'diagnostic',
  'warmup',
  'story',
  'assignment',
  'mastery',
  'ai_practice',
];

function sanitizePlainValue(value: unknown, depth: number = 0): unknown {
  if (depth > 8) return null;
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return value.slice(0, 4000);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 200).map((item) => sanitizePlainValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>).slice(0, 120);
    for (const [key, val] of entries) {
      if (FORBIDDEN_KEYS.has(key)) continue;
      out[key] = sanitizePlainValue(val, depth + 1);
    }
    return out;
  }
  return null;
}

export interface ParentChildOverviewItem {
  child: PublicUserRecord;
  teacher: {
    id: string;
    name: string;
    organization?: string;
    phone?: string;
    avatar: string;
  } | null;
  progress: Record<string, unknown> | null;
  progressUpdatedAt: string | null;
  assignments: StoredAssignmentRecord[];
  activities: StoredStudentActivityRecord[];
  isOnline: boolean;
}

export interface TeacherStudentOverviewItem {
  student: PublicUserRecord;
  parents: {
    id: string;
    name: string;
    email: string;
    phone?: string;
  }[];
  progress: Record<string, unknown> | null;
  progressUpdatedAt: string | null;
  assignments: StoredAssignmentRecord[];
  activities: StoredStudentActivityRecord[];
  isOnline: boolean;
}

@Injectable()
export class StudentsService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  async getMyStudentData(actor: PublicUserRecord): Promise<{
    progress: Record<string, unknown> | null;
    updatedAt: string | null;
    assignments: StoredAssignmentRecord[];
    activities: StoredStudentActivityRecord[];
  }> {
    if (actor.role !== 'student') {
      throw new ForbiddenException('Faqat o‘quvchi hisobi o‘z progressini yuklay oladi');
    }

    const [progressRecord, assignments, activities] = await Promise.all([
      this.db.getStudentProgress(actor.id),
      this.db.listAssignmentsByStudent(actor.id),
      this.db.listActivitiesByStudent(actor.id, 30),
    ]);

    return {
      progress: progressRecord?.progress || null,
      updatedAt: progressRecord?.updatedAt || null,
      assignments,
      activities,
    };
  }

  async saveMyStudentProgress(
    actor: PublicUserRecord,
    rawProgress: unknown
  ): Promise<{ updatedAt: string }> {
    if (actor.role !== 'student') {
      throw new ForbiddenException('Faqat o‘quvchi o‘z progressini saqlay oladi');
    }

    if (!rawProgress || typeof rawProgress !== 'object' || Array.isArray(rawProgress)) {
      throw new BadRequestException('Progress ma’lumoti noto‘g‘ri formatda');
    }

    const sanitized = sanitizePlainValue(rawProgress) as Record<string, unknown>;
    const mergedProgress = {
      ...sanitized,
      studentName: actor.name,
      grade:
        typeof sanitized.grade === 'string' && sanitized.grade.trim()
          ? sanitized.grade.trim()
          : actor.organization || '1-sinf',
    };

    const saved = await this.db.upsertStudentProgress(actor.id, mergedProgress);

    // Broadcast real-time progress snapshot to linked parents & assigned teacher
    const recipients = await realtimeHub.resolveStudentStakeholderIds(actor.id);
    realtimeHub.broadcastToUsers(
      recipients.filter((id) => id !== actor.id),
      {
        type: 'student:progress_updated',
        studentId: actor.id,
        studentName: actor.name,
        progress: saved.progress,
        updatedAt: saved.updatedAt,
      }
    );

    return { updatedAt: saved.updatedAt };
  }

  async recordMyStudentActivity(
    actor: PublicUserRecord,
    input: {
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
  ): Promise<{ activity: StoredStudentActivityRecord; progressUpdatedAt: string | null }> {
    if (actor.role !== 'student') {
      throw new ForbiddenException('Faqat o‘quvchi faollik qayd eta oladi');
    }

    const title = typeof input?.title === 'string' ? input.title.trim().slice(0, 140) : '';
    if (!title) {
      throw new BadRequestException('Faollik sarlavhasi ko‘rsatilmadi');
    }

    const rawType = typeof input?.type === 'string' ? input.type.trim() : 'exercise';
    const type: StudentActivityType = VALID_ACTIVITY_TYPES.includes(rawType as StudentActivityType)
      ? (rawType as StudentActivityType)
      : 'exercise';

    const activityRecord: StoredStudentActivityRecord = {
      id: `act-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      studentId: actor.id,
      studentName: actor.name,
      type,
      moduleKey:
        typeof input?.moduleKey === 'string' && input.moduleKey.trim()
          ? input.moduleKey.trim().slice(0, 40)
          : undefined,
      title,
      detail:
        typeof input?.detail === 'string' ? input.detail.trim().slice(0, 320) : '',
      isSuccess: typeof input?.isSuccess === 'boolean' ? input.isSuccess : undefined,
      score:
        typeof input?.score === 'number' && !Number.isNaN(input.score)
          ? Math.max(0, Math.min(100, Math.round(input.score)))
          : undefined,
      starsEarned:
        typeof input?.starsEarned === 'number' && !Number.isNaN(input.starsEarned)
          ? Math.max(0, Math.min(500, Math.round(input.starsEarned)))
          : undefined,
      targetSound:
        typeof input?.targetSound === 'string' && input.targetSound.trim()
          ? input.targetSound.trim().toUpperCase().slice(0, 8)
          : undefined,
      level:
        typeof input?.level === 'number' && !Number.isNaN(input.level)
          ? Math.max(1, Math.min(20, Math.round(input.level)))
          : undefined,
      createdAt: new Date().toISOString(),
    };

    const savedActivity = await this.db.addStudentActivity(activityRecord);

    // If the latest progress snapshot accompanied the activity, persist atomically for zero-lag dashboards
    let savedProgress: Record<string, unknown> | null = null;
    let progressUpdatedAt: string | null = null;
    if (input?.progress && typeof input.progress === 'object' && !Array.isArray(input.progress)) {
      const sanitized = sanitizePlainValue(input.progress) as Record<string, unknown>;
      const mergedProgress = {
        ...sanitized,
        studentName: actor.name,
        grade:
          typeof sanitized.grade === 'string' && sanitized.grade.trim()
            ? sanitized.grade.trim()
            : actor.organization || '1-sinf',
      };
      const upserted = await this.db.upsertStudentProgress(actor.id, mergedProgress);
      savedProgress = upserted.progress;
      progressUpdatedAt = upserted.updatedAt;
    }

    // Immediately broadcast to linked parents, assigned teacher, and superadmins
    const recipients = await realtimeHub.resolveStudentStakeholderIds(actor.id);
    realtimeHub.broadcastToUsers(recipients, {
      type: 'student:activity',
      studentId: actor.id,
      studentName: actor.name,
      activity: savedActivity,
      progress: savedProgress,
      progressUpdatedAt,
    });

    return { activity: savedActivity, progressUpdatedAt };
  }

  async getParentChildrenOverview(
    actor: PublicUserRecord
  ): Promise<ParentChildOverviewItem[]> {
    if (actor.role !== 'parent') {
      throw new ForbiddenException('Faqat ota-ona o‘z farzandlari ma’lumotlarini ko‘ra oladi');
    }

    const allUsers = await this.db.findAll();
    const freshParent = allUsers.find((u) => u.id === actor.id);
    const parentChildIds = new Set([
      ...(actor.childrenIds || []),
      ...(freshParent?.childrenIds || []),
    ]);

    const linkedChildren = allUsers.filter(
      (u) =>
        u.role === 'student' &&
        (parentChildIds.has(u.id) ||
          u.createdBy === actor.id ||
          (Array.isArray(u.parentIds) && u.parentIds.includes(actor.id)))
    );

    const userById = new Map(allUsers.map((u) => [u.id, u]));

    const overview = await Promise.all(
      linkedChildren.map(async (child) => {
        const [progressRec, assignments, activities] = await Promise.all([
          this.db.getStudentProgress(child.id),
          this.db.listAssignmentsByStudent(child.id),
          this.db.listActivitiesByStudent(child.id, 40),
        ]);

        const teacherDoc = child.assignedTeacherId
          ? userById.get(child.assignedTeacherId)
          : undefined;

        return {
          child: sanitizeUser(child),
          teacher:
            teacherDoc && teacherDoc.role === 'teacher'
              ? {
                  id: teacherDoc.id,
                  name: teacherDoc.name,
                  organization: teacherDoc.organization || undefined,
                  phone: teacherDoc.phone || undefined,
                  avatar: teacherDoc.avatar || '👩‍🏫',
                }
              : null,
          progress: progressRec?.progress || null,
          progressUpdatedAt: progressRec?.updatedAt || null,
          assignments,
          activities,
          isOnline: realtimeHub.isUserOnline(child.id),
        };
      })
    );

    return overview;
  }

  async getTeacherStudentsOverview(
    actor: PublicUserRecord
  ): Promise<TeacherStudentOverviewItem[]> {
    if (actor.role !== 'teacher' && actor.role !== 'superadmin') {
      throw new ForbiddenException('Faqat logoped/ustoz yoki SuperAdmin o‘quvchilar monitoringini ko‘ra oladi');
    }

    const allUsers = await this.db.findAll();
    const freshTeacher = allUsers.find((u) => u.id === actor.id);
    const assignedSet = new Set([
      ...(actor.assignedStudentIds || []),
      ...(freshTeacher?.assignedStudentIds || []),
    ]);

    const managedStudents = allUsers.filter((u) => {
      if (u.role !== 'student') return false;
      if (actor.role === 'superadmin') return true;
      return (
        u.assignedTeacherId === actor.id ||
        u.createdBy === actor.id ||
        assignedSet.has(u.id)
      );
    });

    const overview = await Promise.all(
      managedStudents.map(async (student) => {
        const [progressRec, assignments, activities] = await Promise.all([
          this.db.getStudentProgress(student.id),
          this.db.listAssignmentsByStudent(student.id),
          this.db.listActivitiesByStudent(student.id, 40),
        ]);

        const parentIdSet = new Set(student.parentIds || []);
        const parents = allUsers
          .filter(
            (u) =>
              u.role === 'parent' &&
              (parentIdSet.has(u.id) || (u.childrenIds || []).includes(student.id))
          )
          .map((p) => ({
            id: p.id,
            name: p.name,
            email: p.email,
            phone: p.phone || undefined,
          }));

        return {
          student: sanitizeUser(student),
          parents,
          progress: progressRec?.progress || null,
          progressUpdatedAt: progressRec?.updatedAt || null,
          assignments,
          activities,
          isOnline: realtimeHub.isUserOnline(student.id),
        };
      })
    );

    return overview;
  }

  async createAssignmentForStudent(
    actor: PublicUserRecord,
    studentId: string,
    input: {
      title?: unknown;
      description?: unknown;
      type?: unknown;
      targetSound?: unknown;
      dueDate?: unknown;
    }
  ): Promise<StoredAssignmentRecord> {
    if (actor.role !== 'teacher' && actor.role !== 'superadmin') {
      throw new ForbiddenException('Faqat logoped/ustoz yoki SuperAdmin topshiriq bera oladi');
    }

    const cleanStudentId = String(studentId || '').trim();
    const studentDoc = await this.db.findById(cleanStudentId);
    if (!studentDoc || studentDoc.role !== 'student') {
      throw new NotFoundException('O‘quvchi topilmadi');
    }

    if (actor.role === 'teacher') {
      const teacherDoc = await this.db.findById(actor.id);
      const assignedSet = new Set(teacherDoc?.assignedStudentIds || []);
      const managesStudent =
        studentDoc.assignedTeacherId === actor.id ||
        studentDoc.createdBy === actor.id ||
        assignedSet.has(studentDoc.id);
      if (!managesStudent) {
        throw new ForbiddenException('Siz faqat o‘zingizga biriktirilgan o‘quvchiga vazifa bera olasiz');
      }
    }

    const title = typeof input?.title === 'string' ? input.title.trim().slice(0, 140) : '';
    if (!title || title.length < 2) {
      throw new BadRequestException('Topshiriq nomini kiriting');
    }

    const rawType = typeof input?.type === 'string' ? input.type.trim() : 'pronunciation';
    const type = VALID_ASSIGNMENT_TYPES.includes(rawType as any)
      ? (rawType as StoredAssignmentRecord['type'])
      : 'pronunciation';

    const description =
      typeof input?.description === 'string' && input.description.trim()
        ? input.description.trim().slice(0, 500)
        : 'Topshiriqni ilova orqali bajaring.';

    const targetSound =
      typeof input?.targetSound === 'string' ? input.targetSound.trim().slice(0, 12) : undefined;
    const dueDate =
      typeof input?.dueDate === 'string' && input.dueDate.trim()
        ? input.dueDate.trim().slice(0, 60)
        : 'Ertaga, 18:00';

    const record: StoredAssignmentRecord = {
      id: `asg-${crypto.randomBytes(6).toString('hex')}`,
      studentId: studentDoc.id,
      teacherId: actor.id,
      title,
      description,
      type,
      targetSound: type === 'pronunciation' ? targetSound : undefined,
      dueDate,
      completed: false,
      createdAt: new Date().toISOString(),
    };

    const created = await this.db.createAssignment(record);

    const recipients = await realtimeHub.resolveStudentStakeholderIds(studentDoc.id);
    realtimeHub.broadcastToUsers(recipients, {
      type: 'student:assignment_updated',
      action: 'created',
      studentId: studentDoc.id,
      studentName: studentDoc.name,
      assignment: created,
    });

    return created;
  }

  async toggleAssignment(
    actor: PublicUserRecord,
    studentId: string,
    assignmentId: string
  ): Promise<StoredAssignmentRecord> {
    const cleanStudentId = String(studentId || '').trim();
    const cleanAssignmentId = String(assignmentId || '').trim();

    const studentDoc = await this.db.findById(cleanStudentId);
    if (!studentDoc || studentDoc.role !== 'student') {
      throw new NotFoundException('O‘quvchi topilmadi');
    }

    // Strict ownership verification per role
    if (actor.role === 'student') {
      if (actor.id !== studentDoc.id) {
        throw new ForbiddenException('Faqat o‘z topshirig‘ingizni belgilashingiz mumkin');
      }
    } else if (actor.role === 'parent') {
      const parentDoc = await this.db.findById(actor.id);
      const childSet = new Set(parentDoc?.childrenIds || []);
      const isOwnChild =
        childSet.has(studentDoc.id) ||
        studentDoc.createdBy === actor.id ||
        (studentDoc.parentIds || []).includes(actor.id);
      if (!isOwnChild) {
        throw new ForbiddenException('Faqat o‘z farzandingiz topshirig‘ini belgilashingiz mumkin');
      }
    } else if (actor.role === 'teacher') {
      const teacherDoc = await this.db.findById(actor.id);
      const assignedSet = new Set(teacherDoc?.assignedStudentIds || []);
      const managesStudent =
        studentDoc.assignedTeacherId === actor.id || assignedSet.has(studentDoc.id);
      if (!managesStudent) {
        throw new ForbiddenException('Faqat o‘z o‘quvchingiz topshirig‘ini o‘zgartira olasiz');
      }
    }

    const updated = await this.db.toggleAssignmentCompletion(cleanStudentId, cleanAssignmentId);
    if (!updated) {
      throw new NotFoundException('Topshiriq topilmadi');
    }

    const recipients = await realtimeHub.resolveStudentStakeholderIds(studentDoc.id);
    realtimeHub.broadcastToUsers(recipients, {
      type: 'student:assignment_updated',
      action: 'toggled',
      studentId: studentDoc.id,
      studentName: studentDoc.name,
      assignment: updated,
    });

    // If marked completed, also record in live activity feed & broadcast
    if (updated.completed) {
      const actRecord = await this.db.addStudentActivity({
        id: `act-asg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        studentId: studentDoc.id,
        studentName: studentDoc.name,
        type: 'assignment',
        moduleKey: updated.type,
        title: `Uyga vazifa bajarildi: ${updated.title}`,
        detail: updated.targetSound
          ? `«${updated.targetSound}» tovushi bo‘yicha logoped vazifasi yakunlandi.`
          : 'Logoped tomonidan biriktirilgan topshiriq bajarildi deb belgilandi.',
        isSuccess: true,
        targetSound: updated.targetSound,
        createdAt: new Date().toISOString(),
      });

      realtimeHub.broadcastToUsers(recipients, {
        type: 'student:activity',
        studentId: studentDoc.id,
        studentName: studentDoc.name,
        activity: actRecord,
        progress: null,
        progressUpdatedAt: null,
      });
    }

    return updated;
  }
}
