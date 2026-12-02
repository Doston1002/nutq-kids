/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import mongoose, { Model } from 'mongoose';
import fs from 'fs';
import path from 'path';
import {
  BackendUserRole,
  StoredUserRecord,
  getUserMongooseModel,
} from './user.schema.ts';
import {
  StoredAssignmentRecord,
  StoredStudentActivityRecord,
  StoredStudentProgressRecord,
  getStudentActivityMongooseModel,
  getStudentAssignmentMongooseModel,
  getStudentProgressMongooseModel,
} from './student-data.schema.ts';

export type DatabaseMode = 'mongodb' | 'local-fallback';

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private mode: DatabaseMode = 'local-fallback';
  private userModel: Model<any> | null = null;
  private progressModel: Model<any> | null = null;
  private assignmentModel: Model<any> | null = null;
  private activityModel: Model<any> | null = null;

  private localUsers: StoredUserRecord[] = [];
  private localProgressMap: Record<string, StoredStudentProgressRecord> = {};
  private localAssignments: StoredAssignmentRecord[] = [];
  private localActivities: StoredStudentActivityRecord[] = [];

  private readonly dataDir: string;
  private readonly fallbackFilePath: string;
  private readonly progressFallbackFilePath: string;
  private readonly assignmentsFallbackFilePath: string;
  private readonly activitiesFallbackFilePath: string;

  constructor() {
    this.dataDir = path.resolve(process.cwd(), '.data');
    this.fallbackFilePath = path.resolve(this.dataDir, 'notiq-mongodb-fallback.json');
    this.progressFallbackFilePath = path.resolve(this.dataDir, 'notiq-student-progress.json');
    this.assignmentsFallbackFilePath = path.resolve(this.dataDir, 'notiq-student-assignments.json');
    this.activitiesFallbackFilePath = path.resolve(this.dataDir, 'notiq-student-activities.json');
  }

  async onModuleInit(): Promise<void> {
    const mongoUri = process.env.MONGODB_URI?.trim();

    if (mongoUri) {
      try {
        await mongoose.connect(mongoUri, {
          serverSelectionTimeoutMS: 4000,
          connectTimeoutMS: 4000,
        });
        this.userModel = getUserMongooseModel();
        this.progressModel = getStudentProgressMongooseModel();
        this.assignmentModel = getStudentAssignmentMongooseModel();
        this.activityModel = getStudentActivityMongooseModel();
        this.mode = 'mongodb';
        console.log('[NestJS Database] Connected to MongoDB via MONGODB_URI.');
        return;
      } catch (err: any) {
        console.warn(
          '[NestJS Database] Could not connect to MONGODB_URI, switching to automatic local fallback:',
          err?.message || err
        );
      }
    } else {
      console.log(
        '[NestJS Database] MONGODB_URI not configured; using automatic local fallback store.'
      );
    }

    this.mode = 'local-fallback';
    this.loadLocalStore();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.mode === 'mongodb' && mongoose.connection.readyState === 1) {
      await mongoose.disconnect();
    }
  }

  getMode(): DatabaseMode {
    return this.mode;
  }

  private loadLocalStore(): void {
    try {
      if (fs.existsSync(this.fallbackFilePath)) {
        const raw = fs.readFileSync(this.fallbackFilePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.localUsers = parsed.filter(
            (u): u is StoredUserRecord =>
              Boolean(u && typeof u.id === 'string' && typeof u.email === 'string')
          );
        }
      }
    } catch (err) {
      console.warn('[NestJS Database] Failed to load local users store, starting fresh:', err);
      this.localUsers = [];
    }

    try {
      if (fs.existsSync(this.progressFallbackFilePath)) {
        const raw = fs.readFileSync(this.progressFallbackFilePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          this.localProgressMap = parsed as Record<string, StoredStudentProgressRecord>;
        }
      }
    } catch (err) {
      console.warn('[NestJS Database] Failed to load local progress store, starting fresh:', err);
      this.localProgressMap = {};
    }

    try {
      if (fs.existsSync(this.assignmentsFallbackFilePath)) {
        const raw = fs.readFileSync(this.assignmentsFallbackFilePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.localAssignments = parsed.filter(
            (a): a is StoredAssignmentRecord =>
              Boolean(a && typeof a.id === 'string' && typeof a.studentId === 'string')
          );
        }
      }
    } catch (err) {
      console.warn('[NestJS Database] Failed to load local assignments store, starting fresh:', err);
      this.localAssignments = [];
    }

    try {
      if (fs.existsSync(this.activitiesFallbackFilePath)) {
        const raw = fs.readFileSync(this.activitiesFallbackFilePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.localActivities = parsed.filter(
            (a): a is StoredStudentActivityRecord =>
              Boolean(a && typeof a.id === 'string' && typeof a.studentId === 'string')
          );
        }
      }
    } catch (err) {
      console.warn('[NestJS Database] Failed to load local activities store, starting fresh:', err);
      this.localActivities = [];
    }
  }

  private ensureDataDir(): void {
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
  }

  private persistLocalStore(): void {
    try {
      this.ensureDataDir();
      fs.writeFileSync(
        this.fallbackFilePath,
        JSON.stringify(this.localUsers, null, 2),
        'utf8'
      );
    } catch (err) {
      console.warn('[NestJS Database] Failed to persist local users fallback store:', err);
    }
  }

  private persistLocalProgress(): void {
    try {
      this.ensureDataDir();
      fs.writeFileSync(
        this.progressFallbackFilePath,
        JSON.stringify(this.localProgressMap, null, 2),
        'utf8'
      );
    } catch (err) {
      console.warn('[NestJS Database] Failed to persist local progress fallback store:', err);
    }
  }

  private persistLocalAssignments(): void {
    try {
      this.ensureDataDir();
      fs.writeFileSync(
        this.assignmentsFallbackFilePath,
        JSON.stringify(this.localAssignments, null, 2),
        'utf8'
      );
    } catch (err) {
      console.warn('[NestJS Database] Failed to persist local assignments fallback store:', err);
    }
  }

  private persistLocalActivities(): void {
    try {
      this.ensureDataDir();
      fs.writeFileSync(
        this.activitiesFallbackFilePath,
        JSON.stringify(this.localActivities.slice(0, 600), null, 2),
        'utf8'
      );
    } catch (err) {
      console.warn('[NestJS Database] Failed to persist local activities fallback store:', err);
    }
  }

  private normalizeDoc(doc: any): StoredUserRecord {
    const obj = typeof doc?.toObject === 'function' ? doc.toObject() : doc;
    return {
      id: String(obj.id),
      email: String(obj.email).toLowerCase(),
      name: String(obj.name),
      passwordHash: String(obj.passwordHash),
      role: obj.role as BackendUserRole,
      avatar: String(obj.avatar || '👦'),
      status: obj.status === 'inactive' ? 'inactive' : 'active',
      phone: obj.phone ? String(obj.phone) : '',
      organization: obj.organization ? String(obj.organization) : '',
      createdAt: String(obj.createdAt || new Date().toISOString().slice(0, 10)),
      createdBy: obj.createdBy ? String(obj.createdBy) : '',
      studentId: obj.studentId ? String(obj.studentId) : '',
      assignedTeacherId: obj.assignedTeacherId ? String(obj.assignedTeacherId) : '',
      parentIds: Array.isArray(obj.parentIds) ? obj.parentIds.map(String) : [],
      childrenIds: Array.isArray(obj.childrenIds) ? obj.childrenIds.map(String) : [],
      assignedStudentIds: Array.isArray(obj.assignedStudentIds)
        ? obj.assignedStudentIds.map(String)
        : [],
    };
  }

  private normalizeAssignmentDoc(doc: any): StoredAssignmentRecord {
    const obj = typeof doc?.toObject === 'function' ? doc.toObject() : doc;
    return {
      id: String(obj.id),
      studentId: String(obj.studentId),
      teacherId: String(obj.teacherId),
      title: String(obj.title),
      description: obj.description ? String(obj.description) : '',
      type:
        obj.type === 'story' || obj.type === 'diagnostic' || obj.type === 'exercise'
          ? obj.type
          : 'pronunciation',
      targetSound: obj.targetSound ? String(obj.targetSound) : undefined,
      dueDate: obj.dueDate ? String(obj.dueDate) : '',
      completed: Boolean(obj.completed),
      completedDate: obj.completedDate ? String(obj.completedDate) : undefined,
      score: typeof obj.score === 'number' ? obj.score : undefined,
      notes: obj.notes ? String(obj.notes) : undefined,
      createdAt: String(obj.createdAt || new Date().toISOString()),
    };
  }

  private normalizeActivityDoc(doc: any): StoredStudentActivityRecord {
    const obj = typeof doc?.toObject === 'function' ? doc.toObject() : doc;
    return {
      id: String(obj.id),
      studentId: String(obj.studentId),
      studentName: String(obj.studentName || 'O‘quvchi'),
      type: obj.type || 'exercise',
      moduleKey: obj.moduleKey ? String(obj.moduleKey) : undefined,
      title: String(obj.title || ''),
      detail: obj.detail ? String(obj.detail) : '',
      isSuccess: typeof obj.isSuccess === 'boolean' ? obj.isSuccess : undefined,
      score: typeof obj.score === 'number' ? obj.score : undefined,
      starsEarned: typeof obj.starsEarned === 'number' ? obj.starsEarned : undefined,
      targetSound: obj.targetSound ? String(obj.targetSound) : undefined,
      level: typeof obj.level === 'number' ? obj.level : undefined,
      createdAt: String(obj.createdAt || new Date().toISOString()),
    };
  }

  // ==================== USERS ====================

  async countByRole(role: BackendUserRole): Promise<number> {
    if (this.mode === 'mongodb' && this.userModel) {
      return this.userModel.countDocuments({ role: String(role) }).exec();
    }
    return this.localUsers.filter((u) => u.role === role).length;
  }

  async findByEmail(email: string): Promise<StoredUserRecord | null> {
    const cleanEmail = String(email).trim().toLowerCase();
    if (!cleanEmail) return null;

    if (this.mode === 'mongodb' && this.userModel) {
      const doc = await this.userModel.findOne({ email: cleanEmail }).lean().exec();
      return doc ? this.normalizeDoc(doc) : null;
    }

    const found = this.localUsers.find((u) => u.email.toLowerCase() === cleanEmail);
    return found ? { ...found } : null;
  }

  async findById(id: string): Promise<StoredUserRecord | null> {
    const cleanId = String(id).trim();
    if (!cleanId) return null;

    if (this.mode === 'mongodb' && this.userModel) {
      const doc = await this.userModel.findOne({ id: cleanId }).lean().exec();
      return doc ? this.normalizeDoc(doc) : null;
    }

    const found = this.localUsers.find((u) => u.id === cleanId);
    return found ? { ...found } : null;
  }

  async findAll(): Promise<StoredUserRecord[]> {
    if (this.mode === 'mongodb' && this.userModel) {
      const docs = await this.userModel.find({}).sort({ createdAt: -1 }).lean().exec();
      return docs.map((d) => this.normalizeDoc(d));
    }
    return [...this.localUsers];
  }

  async findActiveTeachers(): Promise<StoredUserRecord[]> {
    if (this.mode === 'mongodb' && this.userModel) {
      const docs = await this.userModel
        .find({ role: 'teacher', status: 'active' })
        .sort({ name: 1 })
        .lean()
        .exec();
      return docs.map((d) => this.normalizeDoc(d));
    }
    return this.localUsers
      .filter((u) => u.role === 'teacher' && u.status === 'active')
      .map((u) => ({ ...u }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async create(record: StoredUserRecord): Promise<StoredUserRecord> {
    if (this.mode === 'mongodb' && this.userModel) {
      const created = await this.userModel.create(record);
      return this.normalizeDoc(created);
    }
    this.localUsers = [record, ...this.localUsers];
    this.persistLocalStore();
    return { ...record };
  }

  async updateById(
    id: string,
    patch: Partial<StoredUserRecord>
  ): Promise<StoredUserRecord | null> {
    const cleanId = String(id).trim();
    if (!cleanId) return null;

    if (this.mode === 'mongodb' && this.userModel) {
      const updated = await this.userModel
        .findOneAndUpdate({ id: cleanId }, { $set: patch }, { new: true })
        .lean()
        .exec();
      return updated ? this.normalizeDoc(updated) : null;
    }

    const idx = this.localUsers.findIndex((u) => u.id === cleanId);
    if (idx < 0) return null;

    const updated: StoredUserRecord = {
      ...this.localUsers[idx],
      ...patch,
      id: this.localUsers[idx].id,
    };
    this.localUsers[idx] = updated;
    this.persistLocalStore();
    return { ...updated };
  }

  async deleteById(id: string): Promise<boolean> {
    const cleanId = String(id).trim();
    if (!cleanId) return false;

    if (this.mode === 'mongodb' && this.userModel) {
      const result = await this.userModel.deleteOne({ id: cleanId }).exec();
      return (result.deletedCount || 0) > 0;
    }

    const prevLen = this.localUsers.length;
    this.localUsers = this.localUsers.filter((u) => u.id !== cleanId);
    if (this.localUsers.length < prevLen) {
      this.persistLocalStore();
      return true;
    }
    return false;
  }

  // ==================== STUDENT PROGRESS ====================

  async getStudentProgress(studentId: string): Promise<StoredStudentProgressRecord | null> {
    const cleanId = String(studentId).trim();
    if (!cleanId) return null;

    if (this.mode === 'mongodb' && this.progressModel) {
      const doc = await this.progressModel.findOne({ studentId: cleanId }).lean().exec();
      if (!doc) return null;
      return {
        studentId: String((doc as any).studentId),
        progress: ((doc as any).progress || {}) as Record<string, unknown>,
        updatedAt: String((doc as any).updatedAt || new Date().toISOString()),
      };
    }

    const found = this.localProgressMap[cleanId];
    return found ? { ...found, progress: { ...found.progress } } : null;
  }

  async upsertStudentProgress(
    studentId: string,
    progress: Record<string, unknown>
  ): Promise<StoredStudentProgressRecord> {
    const cleanId = String(studentId).trim();
    const updatedAt = new Date().toISOString();
    const record: StoredStudentProgressRecord = {
      studentId: cleanId,
      progress,
      updatedAt,
    };

    if (this.mode === 'mongodb' && this.progressModel) {
      await this.progressModel
        .findOneAndUpdate(
          { studentId: cleanId },
          { $set: { progress, updatedAt } },
          { upsert: true, new: true }
        )
        .lean()
        .exec();
      return record;
    }

    this.localProgressMap[cleanId] = record;
    this.persistLocalProgress();
    return { ...record };
  }

  // ==================== STUDENT ASSIGNMENTS ====================

  async listAssignmentsByStudent(studentId: string): Promise<StoredAssignmentRecord[]> {
    const cleanId = String(studentId).trim();
    if (!cleanId) return [];

    if (this.mode === 'mongodb' && this.assignmentModel) {
      const docs = await this.assignmentModel
        .find({ studentId: cleanId })
        .sort({ createdAt: -1 })
        .lean()
        .exec();
      return docs.map((d) => this.normalizeAssignmentDoc(d));
    }

    return this.localAssignments
      .filter((a) => a.studentId === cleanId)
      .map((a) => ({ ...a }));
  }

  async createAssignment(record: StoredAssignmentRecord): Promise<StoredAssignmentRecord> {
    if (this.mode === 'mongodb' && this.assignmentModel) {
      const created = await this.assignmentModel.create(record);
      return this.normalizeAssignmentDoc(created);
    }

    this.localAssignments = [record, ...this.localAssignments];
    this.persistLocalAssignments();
    return { ...record };
  }

  async toggleAssignmentCompletion(
    studentId: string,
    assignmentId: string
  ): Promise<StoredAssignmentRecord | null> {
    const cleanStudentId = String(studentId).trim();
    const cleanAssignmentId = String(assignmentId).trim();
    if (!cleanStudentId || !cleanAssignmentId) return null;

    if (this.mode === 'mongodb' && this.assignmentModel) {
      const existing = await this.assignmentModel
        .findOne({ id: cleanAssignmentId, studentId: cleanStudentId })
        .lean()
        .exec();
      if (!existing) return null;

      const nextCompleted = !Boolean((existing as any).completed);
      const nextCompletedDate = nextCompleted ? 'Bugun' : '';
      const updated = await this.assignmentModel
        .findOneAndUpdate(
          { id: cleanAssignmentId, studentId: cleanStudentId },
          { $set: { completed: nextCompleted, completedDate: nextCompletedDate } },
          { new: true }
        )
        .lean()
        .exec();
      return updated ? this.normalizeAssignmentDoc(updated) : null;
    }

    const idx = this.localAssignments.findIndex(
      (a) => a.id === cleanAssignmentId && a.studentId === cleanStudentId
    );
    if (idx < 0) return null;

    const current = this.localAssignments[idx];
    const nextCompleted = !current.completed;
    const updated: StoredAssignmentRecord = {
      ...current,
      completed: nextCompleted,
      completedDate: nextCompleted ? 'Bugun' : undefined,
    };
    this.localAssignments[idx] = updated;
    this.persistLocalAssignments();
    return { ...updated };
  }

  // ==================== STUDENT ACTIVITIES (REAL-TIME FEED) ====================

  async addStudentActivity(
    record: StoredStudentActivityRecord
  ): Promise<StoredStudentActivityRecord> {
    if (this.mode === 'mongodb' && this.activityModel) {
      const created = await this.activityModel.create(record);
      return this.normalizeActivityDoc(created);
    }

    // Idempotent guard against duplicate IDs
    if (!this.localActivities.some((item) => item.id === record.id)) {
      this.localActivities = [record, ...this.localActivities].slice(0, 600);
      this.persistLocalActivities();
    }
    return { ...record };
  }

  async listActivitiesByStudent(
    studentId: string,
    limit: number = 40
  ): Promise<StoredStudentActivityRecord[]> {
    const cleanId = String(studentId).trim();
    if (!cleanId) return [];
    const safeLimit = Math.max(1, Math.min(100, limit));

    if (this.mode === 'mongodb' && this.activityModel) {
      const docs = await this.activityModel
        .find({ studentId: cleanId })
        .sort({ createdAt: -1 })
        .limit(safeLimit)
        .lean()
        .exec();
      return docs.map((d) => this.normalizeActivityDoc(d));
    }

    return this.localActivities
      .filter((a) => a.studentId === cleanId)
      .slice(0, safeLimit)
      .map((a) => ({ ...a }));
  }
}
