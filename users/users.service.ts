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
  NotFoundException,
} from '@nestjs/common';
import crypto from 'crypto';
import { DatabaseService } from '../database/database.service.ts';
import {
  BackendUserRole,
  PublicUserRecord,
  StoredUserRecord,
  getDefaultAvatarForRole,
  sanitizeUser,
} from '../database/user.schema.ts';
import { hashPassword } from '../auth/password.util.ts';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_ROLES: BackendUserRole[] = ['superadmin', 'teacher', 'parent', 'student'];

const ALLOWED_CREATION_ROLES: Record<BackendUserRole, BackendUserRole[]> = {
  superadmin: ['teacher', 'superadmin'],
  teacher: ['parent'],
  parent: ['student'],
  student: [],
};

export interface TeacherDirectoryRecord {
  id: string;
  name: string;
  email: string;
  avatar: string;
  organization?: string;
  phone?: string;
}

@Injectable()
export class UsersService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  private isParentOfStudent(parent: PublicUserRecord, student: StoredUserRecord): boolean {
    return (
      parent.role === 'parent' &&
      ((parent.childrenIds || []).includes(student.id) ||
        (student.parentIds || []).includes(parent.id))
    );
  }

  async listActiveTeachers(): Promise<TeacherDirectoryRecord[]> {
    const teachers = await this.db.findActiveTeachers();
    return teachers.map((t) => ({
      id: t.id,
      name: t.name,
      email: t.email,
      avatar: t.avatar || '👩‍🏫',
      organization: t.organization || undefined,
      phone: t.phone || undefined,
    }));
  }

  async listVisibleUsers(actor: PublicUserRecord): Promise<PublicUserRecord[]> {
    const all = await this.db.findAll();

    if (actor.role === 'superadmin') {
      return all.map(sanitizeUser);
    }

    if (actor.role === 'teacher') {
      const freshActor = all.find((u) => u.id === actor.id);
      const assignedIds = new Set([
        ...(actor.assignedStudentIds || []),
        ...(freshActor?.assignedStudentIds || []),
      ]);

      // Include all students assigned to this teacher
      const teacherStudentIds = new Set<string>();
      for (const u of all) {
        if (
          u.role === 'student' &&
          (u.assignedTeacherId === actor.id ||
            u.createdBy === actor.id ||
            assignedIds.has(u.id) ||
            (u.studentId ? assignedIds.has(u.studentId) : false))
        ) {
          teacherStudentIds.add(u.id);
        }
      }

      return all
        .filter((u) => {
          if (u.id === actor.id) return true;
          if (u.role === 'student') {
            return teacherStudentIds.has(u.id);
          }
          if (u.role === 'parent') {
            const hasAssignedChild = (u.childrenIds || []).some((cid) =>
              teacherStudentIds.has(cid)
            );
            return (
              u.createdBy === actor.id ||
              u.assignedTeacherId === actor.id ||
              hasAssignedChild
            );
          }
          return false;
        })
        .map(sanitizeUser);
    }

    if (actor.role === 'parent') {
      const freshParent = all.find((u) => u.id === actor.id);
      const childIds = new Set([
        ...(actor.childrenIds || []),
        ...(freshParent?.childrenIds || []),
      ]);
      return all
        .filter((u) => {
          if (u.id === actor.id) return true;
          if (u.role === 'student') {
            return (
              childIds.has(u.id) ||
              u.createdBy === actor.id ||
              (Array.isArray(u.parentIds) && u.parentIds.includes(actor.id))
            );
          }
          return false;
        })
        .map(sanitizeUser);
    }

    // Student sees only their own profile
    return all.filter((u) => u.id === actor.id).map(sanitizeUser);
  }

  async createUser(
    actor: PublicUserRecord,
    input: {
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
  ): Promise<PublicUserRecord> {
    const allowedTargetRoles = ALLOWED_CREATION_ROLES[actor.role] || [];
    if (allowedTargetRoles.length === 0) {
      throw new ForbiddenException('Sizda yangi foydalanuvchi yaratish huquqi yo‘q');
    }

    const rawName = typeof input?.name === 'string' ? input.name.trim() : '';
    const rawRole = typeof input?.role === 'string' ? input.role.trim().toLowerCase() : '';
    const rawEmail = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
    const rawPassword = typeof input?.password === 'string' ? input.password : '';
    const rawPhone = typeof input?.phone === 'string' ? input.phone.trim().slice(0, 40) : '';
    const rawOrg =
      typeof input?.organization === 'string' ? input.organization.trim().slice(0, 120) : '';
    const rawLinkedStudentId =
      typeof input?.linkedStudentId === 'string' ? input.linkedStudentId.trim() : '';
    const rawLinkedParentId =
      typeof input?.linkedParentId === 'string' ? input.linkedParentId.trim() : '';
    const rawAssignedTeacherId =
      typeof input?.assignedTeacherId === 'string' ? input.assignedTeacherId.trim() : '';

    if (!rawName || rawName.length < 2 || rawName.length > 100) {
      throw new BadRequestException('To‘liq ism kamida 2 ta belgidan iborat bo‘lishi kerak');
    }

    if (!VALID_ROLES.includes(rawRole as BackendUserRole)) {
      throw new BadRequestException('Noto‘g‘ri rol tanlandi');
    }

    const targetRole = rawRole as BackendUserRole;
    if (!allowedTargetRoles.includes(targetRole)) {
      throw new ForbiddenException(
        `Sizning rolingiz (${actor.role}) «${targetRole}» rolini yaratish huquqiga ega emas`
      );
    }

    if (!rawEmail || !EMAIL_PATTERN.test(rawEmail) || rawEmail.length > 120) {
      throw new BadRequestException('To‘g‘ri email manzilini kiriting');
    }

    if (!rawPassword || rawPassword.length < 6 || rawPassword.length > 128) {
      throw new BadRequestException('Parol kamida 6 ta belgidan iborat bo‘lishi kerak');
    }

    const existing = await this.db.findByEmail(rawEmail);
    if (existing) {
      throw new ConflictException('Ushbu email manzili bilan foydalanuvchi allaqachon mavjud');
    }

    const parentIds: string[] = [];
    const childrenIds: string[] = [];
    let assignedTeacherId = '';

    // 1) Teacher creates Parent -> link teacher to parent (+ optional existing student)
    if (actor.role === 'teacher' && targetRole === 'parent') {
      assignedTeacherId = actor.id;
      if (rawLinkedStudentId) {
        const studentDoc = await this.db.findById(rawLinkedStudentId);
        if (studentDoc && studentDoc.role === 'student') {
          childrenIds.push(studentDoc.id);
        }
      }
    }

    // 2) Parent creates Child (Student) -> choose an active Logoped/Ustoz
    if (actor.role === 'parent' && targetRole === 'student') {
      parentIds.push(actor.id);
      if (rawAssignedTeacherId) {
        const chosenTeacher = await this.db.findById(rawAssignedTeacherId);
        if (
          !chosenTeacher ||
          chosenTeacher.role !== 'teacher' ||
          chosenTeacher.status !== 'active'
        ) {
          throw new BadRequestException(
            'Tanlangan Logoped / Ustoz faol emas yoki topilmadi'
          );
        }
        assignedTeacherId = chosenTeacher.id;
      } else if (actor.assignedTeacherId) {
        const fallbackTeacher = await this.db.findById(actor.assignedTeacherId);
        if (fallbackTeacher && fallbackTeacher.role === 'teacher' && fallbackTeacher.status === 'active') {
          assignedTeacherId = fallbackTeacher.id;
        }
      }
    }

    const passwordHash = await hashPassword(rawPassword);
    const newId = `user-${targetRole}-${crypto.randomBytes(6).toString('hex')}`;

    const newRecord: StoredUserRecord = {
      id: newId,
      email: rawEmail,
      name: rawName,
      passwordHash,
      role: targetRole,
      avatar: getDefaultAvatarForRole(targetRole),
      status: 'active',
      phone: rawPhone,
      organization: rawOrg || actor.organization || '',
      createdAt: new Date().toISOString().slice(0, 10),
      createdBy: actor.id,
      studentId: targetRole === 'student' ? newId : '',
      assignedTeacherId,
      parentIds,
      childrenIds,
      assignedStudentIds: [],
    };

    const saved = await this.db.create(newRecord);

    // Update reverse relational pointers cleanly
    if (actor.role === 'parent' && targetRole === 'student') {
      const parentDoc = await this.db.findById(actor.id);
      if (parentDoc) {
        const updatedChildren = Array.from(new Set([...(parentDoc.childrenIds || []), saved.id]));
        await this.db.updateById(parentDoc.id, { childrenIds: updatedChildren });
      }
      if (assignedTeacherId) {
        const teacherDoc = await this.db.findById(assignedTeacherId);
        if (teacherDoc && teacherDoc.role === 'teacher') {
          const updatedAssigned = Array.from(
            new Set([...(teacherDoc.assignedStudentIds || []), saved.id])
          );
          await this.db.updateById(teacherDoc.id, { assignedStudentIds: updatedAssigned });
        }
      }
    }

    if (actor.role === 'teacher' && targetRole === 'parent' && childrenIds.length > 0) {
      const linkedChildId = childrenIds[0];
      const studentDoc = await this.db.findById(linkedChildId);
      if (studentDoc && studentDoc.role === 'student') {
        const updatedParents = Array.from(new Set([...(studentDoc.parentIds || []), saved.id]));
        await this.db.updateById(studentDoc.id, { parentIds: updatedParents });
      }
    }

    return sanitizeUser(saved);
  }

  async toggleStatus(actor: PublicUserRecord, targetId: string): Promise<PublicUserRecord> {
    const cleanId = String(targetId || '').trim();
    if (!cleanId) {
      throw new BadRequestException('Foydalanuvchi ID si ko‘rsatilmadi');
    }
    if (cleanId === actor.id) {
      throw new BadRequestException('O‘z SuperAdmin hisobingizni bloklay olmaysiz');
    }

    const existing = await this.db.findById(cleanId);
    if (!existing) {
      throw new NotFoundException('Foydalanuvchi topilmadi');
    }
    if (existing.role === 'student') {
      throw new ForbiddenException('O‘quvchi hisobi holatini ota-ona kabinetidan boshqaring');
    }

    const nextStatus = existing.status === 'active' ? 'inactive' : 'active';
    const updated = await this.db.updateById(cleanId, { status: nextStatus });
    if (!updated) {
      throw new NotFoundException('Foydalanuvchi topilmadi');
    }

    return sanitizeUser(updated);
  }

  async updateChild(
    actor: PublicUserRecord,
    targetId: string,
    input: {
      name?: unknown;
      email?: unknown;
      password?: unknown;
      phone?: unknown;
      organization?: unknown;
    }
  ): Promise<PublicUserRecord> {
    const cleanId = String(targetId || '').trim();
    if (!cleanId) {
      throw new BadRequestException('Farzand ID si ko‘rsatilmadi');
    }

    const existing = await this.db.findById(cleanId);
    if (!existing || existing.role !== 'student') {
      throw new NotFoundException('Farzand hisobi topilmadi');
    }
    if (!this.isParentOfStudent(actor, existing)) {
      throw new ForbiddenException('Faqat farzandning ota-onasi uning hisobini tahrirlay oladi');
    }

    const patch: Partial<StoredUserRecord> = {};

    if (input.name !== undefined) {
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      if (name.length < 2 || name.length > 100) {
        throw new BadRequestException('Farzandning ismi 2–100 belgi bo‘lishi kerak');
      }
      patch.name = name;
    }

    if (input.email !== undefined) {
      const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
      if (!email || !EMAIL_PATTERN.test(email) || email.length > 120) {
        throw new BadRequestException('To‘g‘ri email manzilini kiriting');
      }
      const existingEmail = await this.db.findByEmail(email);
      if (existingEmail && existingEmail.id !== existing.id) {
        throw new ConflictException('Ushbu email manzili bilan foydalanuvchi allaqachon mavjud');
      }
      patch.email = email;
    }

    if (input.password !== undefined) {
      const password = typeof input.password === 'string' ? input.password : '';
      if (password.length < 6 || password.length > 128) {
        throw new BadRequestException('Yangi parol 6–128 belgi bo‘lishi kerak');
      }
      patch.passwordHash = await hashPassword(password);
    }

    if (input.phone !== undefined) {
      patch.phone = typeof input.phone === 'string' ? input.phone.trim().slice(0, 40) : '';
    }

    if (input.organization !== undefined) {
      patch.organization =
        typeof input.organization === 'string' ? input.organization.trim().slice(0, 120) : '';
    }

    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('Tahrirlash uchun kamida bitta maydon yuboring');
    }

    const updated = await this.db.updateById(existing.id, patch);
    if (!updated) {
      throw new NotFoundException('Farzand hisobi topilmadi');
    }
    return sanitizeUser(updated);
  }

  async deleteUser(actor: PublicUserRecord, targetId: string): Promise<{ deleted: boolean; id: string }> {
    const cleanId = String(targetId || '').trim();
    if (!cleanId) {
      throw new BadRequestException('Foydalanuvchi ID si ko‘rsatilmadi');
    }
    if (cleanId === actor.id) {
      throw new BadRequestException('O‘z hisobingizni o‘chira olmaysiz');
    }

    const existing = await this.db.findById(cleanId);
    if (!existing) {
      throw new NotFoundException('Foydalanuvchi topilmadi');
    }

    if (existing.role === 'student') {
      if (!this.isParentOfStudent(actor, existing)) {
        throw new ForbiddenException('Faqat farzandning ota-onasi uning hisobini o‘chira oladi');
      }

      const relatedUsers = await this.db.findAll();
      for (const relatedUser of relatedUsers) {
        if (
          relatedUser.role === 'parent' &&
          (relatedUser.childrenIds || []).includes(existing.id)
        ) {
          await this.db.updateById(relatedUser.id, {
            childrenIds: relatedUser.childrenIds.filter((id) => id !== existing.id),
          });
        }
        if (
          relatedUser.role === 'teacher' &&
          ((relatedUser.assignedStudentIds || []).includes(existing.id) ||
            existing.assignedTeacherId === relatedUser.id)
        ) {
          await this.db.updateById(relatedUser.id, {
            assignedStudentIds: (relatedUser.assignedStudentIds || []).filter(
              (id) => id !== existing.id
            ),
          });
        }
      }
    } else if (actor.role !== 'superadmin') {
      throw new ForbiddenException('Bu foydalanuvchini faqat SuperAdmin o‘chira oladi');
    }

    const deleted = await this.db.deleteById(cleanId);
    if (!deleted) {
      throw new NotFoundException('Foydalanuvchi topilmadi');
    }
    return { deleted: true, id: cleanId };
  }

  async linkStudentToTeacher(input: {
    studentId?: unknown;
    teacherId?: unknown;
  }): Promise<{ student: PublicUserRecord; teacher: PublicUserRecord }> {
    const studentId = typeof input?.studentId === 'string' ? input.studentId.trim() : '';
    const teacherId = typeof input?.teacherId === 'string' ? input.teacherId.trim() : '';

    if (!studentId || !teacherId) {
      throw new BadRequestException('O‘quvchi va logoped tanlanishi shart');
    }

    const student = await this.db.findById(studentId);
    const teacher = await this.db.findById(teacherId);

    if (!student || student.role !== 'student') {
      throw new NotFoundException('O‘quvchi topilmadi');
    }
    if (!teacher || teacher.role !== 'teacher') {
      throw new NotFoundException('Logoped / Ustoz topilmadi');
    }

    const updatedTeacherStudents = Array.from(
      new Set([...(teacher.assignedStudentIds || []), student.id])
    );

    const updatedTeacher = await this.db.updateById(teacher.id, {
      assignedStudentIds: updatedTeacherStudents,
    });
    const updatedStudent = await this.db.updateById(student.id, {
      assignedTeacherId: teacher.id,
    });

    return {
      student: sanitizeUser(updatedStudent || student),
      teacher: sanitizeUser(updatedTeacher || teacher),
    };
  }
}
