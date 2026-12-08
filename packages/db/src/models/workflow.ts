import mongoose, { type Document, type Model, type Types } from "mongoose";
const { Schema, model, models } = mongoose;
import { WORKFLOW_STATUSES, type JobType, type WorkflowStatus } from "@taskforge/shared";

export interface WorkflowDocument extends Document {
  _id: Types.ObjectId;
  name: string;
  description: string;
  version: number;
  isActive: boolean;
  createdBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const workflowSchema = new Schema<WorkflowDocument>(
  {
    name: { type: String, required: true, unique: true, trim: true },
    description: { type: String, default: "" },
    version: { type: Number, required: true, default: 1 },
    isActive: { type: Boolean, required: true, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);

export const WorkflowModel: Model<WorkflowDocument> =
  (models["Workflow"] as Model<WorkflowDocument> | undefined) ??
  model<WorkflowDocument>("Workflow", workflowSchema);

export interface WorkflowStepDocument extends Document {
  _id: Types.ObjectId;
  workflowId: Types.ObjectId;
  stepKey: string;
  name: string;
  jobType: JobType;
  queue: string;
  payloadTemplate: Record<string, unknown>;
  dependsOn: string[];
  maxAttempts: number;
  timeoutMs: number;
  createdAt: Date;
  updatedAt: Date;
}

const workflowStepSchema = new Schema<WorkflowStepDocument>(
  {
    workflowId: { type: Schema.Types.ObjectId, ref: "Workflow", required: true, index: true },
    stepKey: { type: String, required: true },
    name: { type: String, required: true },
    jobType: { type: String, required: true },
    queue: { type: String, required: true },
    payloadTemplate: { type: Schema.Types.Mixed, default: {} },
    dependsOn: { type: [String], default: [] },
    maxAttempts: { type: Number, default: 3 },
    timeoutMs: { type: Number, default: 30000 },
  },
  { timestamps: true },
);

workflowStepSchema.index({ workflowId: 1, stepKey: 1 }, { unique: true });

export const WorkflowStepModel: Model<WorkflowStepDocument> =
  (models["WorkflowStep"] as Model<WorkflowStepDocument> | undefined) ??
  model<WorkflowStepDocument>("WorkflowStep", workflowStepSchema);

export interface WorkflowExecutionDocument extends Document {
  _id: Types.ObjectId;
  workflowId: Types.ObjectId;
  status: WorkflowStatus;
  input: Record<string, unknown>;
  stepStatuses: Record<string, string>;
  stepJobIds: Record<string, string>;
  correlationId: string;
  startedAt: Date | null;
  completedAt: Date | null;
  error: string | null;
  lockedBy: string | null;
  lockedUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const workflowExecutionSchema = new Schema<WorkflowExecutionDocument>(
  {
    workflowId: { type: Schema.Types.ObjectId, ref: "Workflow", required: true, index: true },
    status: { type: String, required: true, enum: WORKFLOW_STATUSES, default: "PENDING", index: true },
    input: { type: Schema.Types.Mixed, default: {} },
    stepStatuses: { type: Schema.Types.Mixed, default: {} },
    stepJobIds: { type: Schema.Types.Mixed, default: {} },
    correlationId: { type: String, required: true, index: true },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    error: { type: String, default: null },
    lockedBy: { type: String, default: null },
    lockedUntil: { type: Date, default: null },
  },
  { timestamps: true },
);

export const WorkflowExecutionModel: Model<WorkflowExecutionDocument> =
  (models["WorkflowExecution"] as Model<WorkflowExecutionDocument> | undefined) ??
  model<WorkflowExecutionDocument>("WorkflowExecution", workflowExecutionSchema);
