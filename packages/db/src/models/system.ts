import mongoose, { type Document, type Model, type Types } from "mongoose";
const { Schema, model, models } = mongoose;

export interface UserDocument extends Document {
  _id: Types.ObjectId;
  email: string;
  name: string;
  passwordHash: string;
  role: "ADMIN" | "DEVELOPER" | "VIEWER";
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDocument>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, required: true, enum: ["ADMIN", "DEVELOPER", "VIEWER"], default: "DEVELOPER" },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
);

export const UserModel: Model<UserDocument> =
  (models["User"] as Model<UserDocument> | undefined) ?? model<UserDocument>("User", userSchema);

export interface ApiKeyDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  name: string;
  keyPrefix: string;
  keyHash: string;
  scopes: string[];
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const apiKeySchema = new Schema<ApiKeyDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name: { type: String, required: true, trim: true },
    keyPrefix: { type: String, required: true },
    keyHash: { type: String, required: true, unique: true },
    scopes: { type: [String], default: ["jobs:read", "jobs:write"] },
    lastUsedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

export const ApiKeyModel: Model<ApiKeyDocument> =
  (models["ApiKey"] as Model<ApiKeyDocument> | undefined) ??
  model<ApiKeyDocument>("ApiKey", apiKeySchema);

export interface WorkerDocument extends Document {
  _id: Types.ObjectId;
  workerId: string;
  hostname: string;
  pid: number;
  queues: string[];
  concurrency: number;
  status: "ONLINE" | "DRAINING" | "OFFLINE";
  activeJobs: number;
  processedCount: number;
  failedCount: number;
  lastHeartbeatAt: Date;
  startedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const workerSchema = new Schema<WorkerDocument>(
  {
    workerId: { type: String, required: true, unique: true },
    hostname: { type: String, required: true },
    pid: { type: Number, required: true },
    queues: { type: [String], default: [] },
    concurrency: { type: Number, required: true, default: 5 },
    status: { type: String, required: true, enum: ["ONLINE", "DRAINING", "OFFLINE"], default: "ONLINE", index: true },
    activeJobs: { type: Number, required: true, default: 0 },
    processedCount: { type: Number, required: true, default: 0 },
    failedCount: { type: Number, required: true, default: 0 },
    lastHeartbeatAt: { type: Date, required: true, default: () => new Date(), index: true },
    startedAt: { type: Date, required: true, default: () => new Date() },
  },
  { timestamps: true },
);

export const WorkerModel: Model<WorkerDocument> =
  (models["Worker"] as Model<WorkerDocument> | undefined) ??
  model<WorkerDocument>("Worker", workerSchema);

export interface JobEventDocument extends Document {
  _id: Types.ObjectId;
  jobId: Types.ObjectId | null;
  workflowExecutionId: Types.ObjectId | null;
  workerId: string | null;
  eventType: string;
  status: string | null;
  message: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

const jobEventSchema = new Schema<JobEventDocument>(
  {
    jobId: { type: Schema.Types.ObjectId, ref: "Job", default: null, index: true },
    workflowExecutionId: { type: Schema.Types.ObjectId, ref: "WorkflowExecution", default: null, index: true },
    workerId: { type: String, default: null },
    eventType: { type: String, required: true, index: true },
    status: { type: String, default: null },
    message: { type: String, required: true },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export const JOB_EVENT_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
export const AUDIT_LOG_TTL_SECONDS = 90 * 24 * 60 * 60; // 90 days

jobEventSchema.index({ createdAt: -1 });
jobEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: JOB_EVENT_TTL_SECONDS });

export const JobEventModel: Model<JobEventDocument> =
  (models["JobEvent"] as Model<JobEventDocument> | undefined) ??
  model<JobEventDocument>("JobEvent", jobEventSchema);

export interface AuditLogDocument extends Document {
  _id: Types.ObjectId;
  actorUserId: Types.ObjectId | null;
  actorApiKeyId: Types.ObjectId | null;
  action: string;
  resourceType: string;
  resourceId: string;
  requestId: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

const auditLogSchema = new Schema<AuditLogDocument>(
  {
    actorUserId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    actorApiKeyId: { type: Schema.Types.ObjectId, ref: "ApiKey", default: null },
    action: { type: String, required: true, index: true },
    resourceType: { type: String, required: true },
    resourceId: { type: String, required: true },
    requestId: { type: String, default: null },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: AUDIT_LOG_TTL_SECONDS });

export const AuditLogModel: Model<AuditLogDocument> =
  (models["AuditLog"] as Model<AuditLogDocument> | undefined) ??
  model<AuditLogDocument>("AuditLog", auditLogSchema);
