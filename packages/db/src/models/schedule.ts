import mongoose, { type Document, type Model, type Types } from "mongoose";
const { Schema, model, models } = mongoose;
import { JOB_TYPES, type JobType } from "@taskforge/shared";

export interface ScheduleDocument extends Document {
  _id: Types.ObjectId;
  name: string;
  jobName: string;
  type: JobType;
  queue: string;
  payload: Record<string, unknown>;
  priority: number;
  maxAttempts: number;
  backoffBaseMs: number;
  backoffMaxMs: number;
  timeoutMs: number;
  cronExpression: string | null;
  intervalMs: number | null;
  timezone: string;
  isActive: boolean;
  nextRunAt: Date;
  lastRunAt: Date | null;
  lastJobId: Types.ObjectId | null;
  lockedBy: string | null;
  lockedUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const scheduleSchema = new Schema<ScheduleDocument>(
  {
    name: { type: String, required: true, unique: true, trim: true, maxlength: 120 },
    jobName: { type: String, required: true, trim: true, maxlength: 120 },
    type: { type: String, required: true, enum: JOB_TYPES },
    queue: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, required: true, default: {} },
    priority: { type: Number, required: true, min: 1, max: 10, default: 5 },
    maxAttempts: { type: Number, required: true, min: 1, max: 10, default: 3 },
    backoffBaseMs: { type: Number, required: true, min: 100, max: 60000, default: 1000 },
    backoffMaxMs: { type: Number, required: true, min: 500, max: 3600000, default: 60000 },
    timeoutMs: { type: Number, required: true, min: 1000, max: 300000, default: 30000 },
    cronExpression: { type: String, default: null },
    intervalMs: { type: Number, default: null },
    timezone: { type: String, required: true, default: "UTC" },
    isActive: { type: Boolean, required: true, default: true, index: true },
    nextRunAt: { type: Date, required: true, index: true },
    lastRunAt: { type: Date, default: null },
    lastJobId: { type: Schema.Types.ObjectId, ref: "Job", default: null },
    lockedBy: { type: String, default: null },
    lockedUntil: { type: Date, default: null },
  },
  { timestamps: true },
);

scheduleSchema.index({ isActive: 1, nextRunAt: 1 });

export const ScheduleModel: Model<ScheduleDocument> =
  (models["Schedule"] as Model<ScheduleDocument> | undefined) ??
  model<ScheduleDocument>("Schedule", scheduleSchema);
