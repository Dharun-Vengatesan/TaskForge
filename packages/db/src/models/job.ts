import mongoose, { type Document, type Model, type Types } from "mongoose";
const { Schema, model, models } = mongoose;
import { JOB_STATUSES, JOB_TYPES, type JobStatus, type JobType } from "@taskforge/shared";

export interface JobErrorInfo {
  message: string;
  code?: string;
  stack?: string;
}

export interface JobDocument extends Document {
  _id: Types.ObjectId;
  name: string;
  type: JobType;
  queue: string;
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
  status: JobStatus;
  priority: number;
  attemptCount: number;
  maxAttempts: number;
  backoffBaseMs: number;
  backoffMaxMs: number;
  timeoutMs: number;
  idempotencyKey?: string;
  correlationId: string;
  scheduledFor: Date | null;
  nextRunAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  durationMs: number | null;
  error: JobErrorInfo | null;
  outboxStatus: "PENDING" | "PUBLISHED" | "DIRECT";
  lockedBy: string | null;
  lockedUntil: Date | null;
  workflowExecutionId?: Types.ObjectId | null;
  workflowStepKey?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const jobSchema = new Schema<JobDocument>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    type: { type: String, required: true, enum: JOB_TYPES },
    queue: { type: String, required: true, index: true },
    payload: { type: Schema.Types.Mixed, required: true, default: {} },
    result: { type: Schema.Types.Mixed, default: null },
    status: { type: String, required: true, enum: JOB_STATUSES, default: "QUEUED", index: true },
    priority: { type: Number, required: true, min: 1, max: 10, default: 5 },
    attemptCount: { type: Number, required: true, default: 0 },
    maxAttempts: { type: Number, required: true, min: 1, max: 10, default: 3 },
    backoffBaseMs: { type: Number, required: true, min: 100, max: 60000, default: 1000 },
    backoffMaxMs: { type: Number, required: true, min: 500, max: 3600000, default: 60000 },
    timeoutMs: { type: Number, required: true, min: 1000, max: 300000, default: 30000 },
    idempotencyKey: { type: String, trim: true, maxlength: 128 },
    correlationId: { type: String, required: true, index: true },
    scheduledFor: { type: Date, default: null },
    nextRunAt: { type: Date, required: true, default: () => new Date(), index: true },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    durationMs: { type: Number, default: null },
    error: { type: Schema.Types.Mixed, default: null },
    outboxStatus: {
      type: String,
      enum: ["PENDING", "PUBLISHED", "DIRECT"],
      default: "PENDING",
    },
    lockedBy: { type: String, default: null },
    lockedUntil: { type: Date, default: null },
    workflowExecutionId: { type: Schema.Types.ObjectId, ref: "WorkflowExecution", default: null },
    workflowStepKey: { type: String, default: null },
  },
  { timestamps: true },
);

jobSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });
jobSchema.index({ status: 1, queue: 1, nextRunAt: 1, priority: -1 });
jobSchema.index({ createdAt: -1 });

export const JobModel: Model<JobDocument> =
  (models["Job"] as Model<JobDocument> | undefined) ?? model<JobDocument>("Job", jobSchema);

export interface JobAttemptDocument extends Document {
  _id: Types.ObjectId;
  jobId: Types.ObjectId;
  attemptNumber: number;
  workerId: string;
  status: "RUNNING" | "COMPLETED" | "FAILED";
  startedAt: Date;
  completedAt: Date | null;
  durationMs: number | null;
  output: Record<string, unknown> | null;
  error: JobErrorInfo | null;
  createdAt: Date;
  updatedAt: Date;
}

const jobAttemptSchema = new Schema<JobAttemptDocument>(
  {
    jobId: { type: Schema.Types.ObjectId, ref: "Job", required: true, index: true },
    attemptNumber: { type: Number, required: true, min: 1 },
    workerId: { type: String, required: true, index: true },
    status: { type: String, required: true, enum: ["RUNNING", "COMPLETED", "FAILED"] },
    startedAt: { type: Date, required: true, default: () => new Date() },
    completedAt: { type: Date, default: null },
    durationMs: { type: Number, default: null },
    output: { type: Schema.Types.Mixed, default: null },
    error: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
);

jobAttemptSchema.index({ jobId: 1, attemptNumber: 1 }, { unique: true });

export const JobAttemptModel: Model<JobAttemptDocument> =
  (models["JobAttempt"] as Model<JobAttemptDocument> | undefined) ??
  model<JobAttemptDocument>("JobAttempt", jobAttemptSchema);
