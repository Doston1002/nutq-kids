/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import mongoose, { Schema, Model } from 'mongoose';

export interface StoredStudentProgressRecord {
  studentId: string;
  progress: Record<string, unknown>;
  updatedAt: string;
}

export interface StoredAssignmentRecord {
  id: string;
  studentId: string;
  teacherId: string;
  title: string;
  description: string;
  type: 'pronunciation' | 'story' | 'diagnostic' | 'exercise';
  targetSound?: string;
  dueDate: string;
  completed: boolean;
  completedDate?: string;
  score?: number;
  notes?: string;
  createdAt: string;
}

export type StudentActivityType =
  | 'exercise'
  | 'pronunciation'
  | 'diagnostic'
  | 'warmup'
  | 'story'
  | 'assignment'
  | 'mastery'
  | 'ai_practice';

export interface StoredStudentActivityRecord {
  id: string;
  studentId: string;
  studentName: string;
  type: StudentActivityType;
  moduleKey?: string;
  title: string;
  detail: string;
  isSuccess?: boolean;
  score?: number;
  starsEarned?: number;
  targetSound?: string;
  level?: number;
  createdAt: string;
}

export const StudentProgressMongooseSchema = new Schema(
  {
    studentId: { type: String, required: true, unique: true, index: true },
    progress: { type: Schema.Types.Mixed, required: true, default: {} },
    updatedAt: { type: String, required: true },
  },
  {
    collection: 'student_progress',
    versionKey: false,
  }
);

export const StudentAssignmentMongooseSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    studentId: { type: String, required: true, index: true },
    teacherId: { type: String, required: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    type: {
      type: String,
      enum: ['pronunciation', 'story', 'diagnostic', 'exercise'],
      default: 'pronunciation',
    },
    targetSound: { type: String, default: '' },
    dueDate: { type: String, default: '' },
    completed: { type: Boolean, default: false },
    completedDate: { type: String, default: '' },
    score: { type: Number },
    notes: { type: String, default: '' },
    createdAt: { type: String, required: true },
  },
  {
    collection: 'student_assignments',
    versionKey: false,
  }
);

export const StudentActivityMongooseSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    studentId: { type: String, required: true, index: true },
    studentName: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: [
        'exercise',
        'pronunciation',
        'diagnostic',
        'warmup',
        'story',
        'assignment',
        'mastery',
        'ai_practice',
      ],
      default: 'exercise',
    },
    moduleKey: { type: String, default: '' },
    title: { type: String, required: true, trim: true },
    detail: { type: String, default: '' },
    isSuccess: { type: Boolean },
    score: { type: Number },
    starsEarned: { type: Number },
    targetSound: { type: String, default: '' },
    level: { type: Number },
    createdAt: { type: String, required: true, index: true },
  },
  {
    collection: 'student_activities',
    versionKey: false,
  }
);

export function getStudentProgressMongooseModel(): Model<any> {
  return (
    mongoose.models.NotiqStudentProgress ||
    mongoose.model('NotiqStudentProgress', StudentProgressMongooseSchema)
  );
}

export function getStudentAssignmentMongooseModel(): Model<any> {
  return (
    mongoose.models.NotiqStudentAssignment ||
    mongoose.model('NotiqStudentAssignment', StudentAssignmentMongooseSchema)
  );
}

export function getStudentActivityMongooseModel(): Model<any> {
  return (
    mongoose.models.NotiqStudentActivity ||
    mongoose.model('NotiqStudentActivity', StudentActivityMongooseSchema)
  );
}
