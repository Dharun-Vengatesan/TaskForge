import { z } from "zod";
import {
  DEFAULT_BACKOFF_BASE_MS,
  DEFAULT_BACKOFF_MAX_MS,
  DEFAULT_JOB_TIMEOUT_MS,
  DEFAULT_MAX_ATTEMPTS,
  JOB_STATUSES,
  JOB_TYPES,
  QUEUE_NAMES,
} from "./constants.js";
import { isValidTimeZone, parseCronExpression } from "./cron.js";
import { validateWorkflowDag } from "./dag.js";

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string().optional(),
    details: z.unknown().optional(),
  }),
});

export type ApiErrorResponse = z.infer<typeof apiErrorSchema>;

export const healthResponseSchema = z.object({
  status: z.enum(["ok", "degraded", "error"]),
  service: z.string(),
  version: z.string(),
  timestamp: z.string(),
  uptimeSeconds: z.number(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const readinessCheckSchema = z.object({
  status: z.enum(["ready", "not_ready"]),
  checks: z.object({
    mongodb: z.enum(["up", "down", "unconfigured"]),
    redis: z.enum(["up", "down", "unconfigured", "disabled"]),
  }),
  queueDriver: z.enum(["mongo", "bullmq"]),
  timestamp: z.string(),
});

export type ReadinessResponse = z.infer<typeof readinessCheckSchema>;

const queueEnumSchema = z
  .enum([
    QUEUE_NAMES.DEFAULT,
    QUEUE_NAMES.NOTIFICATIONS,
    QUEUE_NAMES.REPORTS,
    QUEUE_NAMES.MEDIA,
  ])
  .default(QUEUE_NAMES.DEFAULT);

export const createJobSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    type: z.enum(JOB_TYPES),
    queue: queueEnumSchema,
    payload: z.record(z.unknown()).default({}),
    priority: z.number().int().min(1).max(10).default(5),
    maxAttempts: z.number().int().min(1).max(10).default(DEFAULT_MAX_ATTEMPTS),
    backoffBaseMs: z.number().int().min(100).max(60000).default(DEFAULT_BACKOFF_BASE_MS),
    backoffMaxMs: z.number().int().min(500).max(3600000).default(DEFAULT_BACKOFF_MAX_MS),
    timeoutMs: z.number().int().min(1000).max(300000).default(DEFAULT_JOB_TIMEOUT_MS),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
    scheduledFor: z.string().datetime({ offset: true }).optional(),
    delayMs: z.number().int().min(0).max(7 * 24 * 60 * 60 * 1000).optional(),
  })
  .refine((data) => data.backoffMaxMs >= data.backoffBaseMs, {
    message: "backoffMaxMs must be greater than or equal to backoffBaseMs",
    path: ["backoffMaxMs"],
  })
  .refine((data) => !(data.scheduledFor && data.delayMs && data.delayMs > 0), {
    message: "Provide either scheduledFor or delayMs, not both",
    path: ["scheduledFor"],
  });

export type CreateJobInput = z.infer<typeof createJobSchema>;

export const createScheduleSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    jobName: z.string().trim().min(1).max(120),
    type: z.enum(JOB_TYPES),
    queue: queueEnumSchema,
    payload: z.record(z.unknown()).default({}),
    priority: z.number().int().min(1).max(10).default(5),
    maxAttempts: z.number().int().min(1).max(10).default(DEFAULT_MAX_ATTEMPTS),
    backoffBaseMs: z.number().int().min(100).max(60000).default(DEFAULT_BACKOFF_BASE_MS),
    backoffMaxMs: z.number().int().min(500).max(3600000).default(DEFAULT_BACKOFF_MAX_MS),
    timeoutMs: z.number().int().min(1000).max(300000).default(DEFAULT_JOB_TIMEOUT_MS),
    cronExpression: z.string().trim().min(1).optional(),
    intervalMs: z.number().int().min(5000).max(7 * 24 * 60 * 60 * 1000).optional(),
    timezone: z
      .string()
      .trim()
      .min(1)
      .default("UTC")
      .refine((tz) => isValidTimeZone(tz), { message: "Invalid IANA timezone" }),
    isActive: z.boolean().default(true),
  })
  .refine((data) => Boolean(data.cronExpression) !== Boolean(data.intervalMs), {
    message: "Provide exactly one of cronExpression or intervalMs",
    path: ["cronExpression"],
  })
  .superRefine((data, ctx) => {
    if (data.cronExpression) {
      try {
        parseCronExpression(data.cronExpression);
      } catch (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: err instanceof Error ? err.message : "Invalid cron expression",
          path: ["cronExpression"],
        });
      }
    }
  });

export type CreateScheduleInput = z.infer<typeof createScheduleSchema>;

export const listJobsQuerySchema = z.object({
  status: z.enum(JOB_STATUSES).optional(),
  type: z.enum(JOB_TYPES).optional(),
  queue: z.string().min(1).optional(),
  search: z.string().trim().min(1).max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListJobsQuery = z.infer<typeof listJobsQuerySchema>;

export const jobErrorSchema = z.object({
  message: z.string(),
  code: z.string().optional(),
});

export const jobAttemptSchema = z.object({
  id: z.string(),
  attemptNumber: z.number().int(),
  workerId: z.string(),
  status: z.enum(["RUNNING", "COMPLETED", "FAILED"]),
  startedAt: z.string(),
  completedAt: z.string().nullable(),
  durationMs: z.number().int().nullable(),
  output: z.record(z.unknown()).nullable(),
  error: jobErrorSchema.nullable(),
});

export type JobAttemptDto = z.infer<typeof jobAttemptSchema>;

export const jobDetailSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.enum(JOB_TYPES),
  queue: z.string(),
  payload: z.record(z.unknown()),
  result: z.record(z.unknown()).nullable(),
  status: z.enum(JOB_STATUSES),
  priority: z.number().int(),
  attemptCount: z.number().int(),
  maxAttempts: z.number().int(),
  backoffBaseMs: z.number().int(),
  backoffMaxMs: z.number().int(),
  timeoutMs: z.number().int(),
  idempotencyKey: z.string().nullable(),
  correlationId: z.string(),
  scheduledFor: z.string().nullable(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  durationMs: z.number().int().nullable(),
  error: jobErrorSchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  attempts: z.array(jobAttemptSchema).optional(),
});

export type JobDetailDto = z.infer<typeof jobDetailSchema>;

export interface DashboardMetricsDto {
  totalJobs: number;
  queuedJobs: number;
  activeJobs: number;
  retryingJobs: number;
  completedJobs: number;
  failedJobs: number;
  cancelledJobs: number;
  activeWorkers: number;
  successRate: number | null;
  avgDurationMs: number | null;
}

export const workflowStepInputSchema = z.object({
  stepKey: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9-_]+$/i, "stepKey must be alphanumeric with hyphens or underscores"),
  name: z.string().trim().min(1).max(120),
  jobType: z.enum(JOB_TYPES),
  queue: queueEnumSchema,
  payloadTemplate: z.record(z.unknown()).default({}),
  dependsOn: z.array(z.string().trim().min(1)).default([]),
  maxAttempts: z.number().int().min(1).max(10).default(DEFAULT_MAX_ATTEMPTS),
  timeoutMs: z.number().int().min(1000).max(300000).default(DEFAULT_JOB_TIMEOUT_MS),
});

export type WorkflowStepInput = z.infer<typeof workflowStepInputSchema>;

export const createWorkflowSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(500).default(""),
    steps: z.array(workflowStepInputSchema).min(1).max(30),
  })
  .superRefine((data, ctx) => {
    try {
      validateWorkflowDag(data.steps);
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: err instanceof Error ? err.message : "Invalid workflow DAG",
        path: ["steps"],
      });
    }
  });

export type CreateWorkflowInput = z.infer<typeof createWorkflowSchema>;

export const executeWorkflowSchema = z.object({
  input: z.record(z.unknown()).default({}),
});

export type ExecuteWorkflowInput = z.infer<typeof executeWorkflowSchema>;

export const USER_ROLES = ["ADMIN", "DEVELOPER", "VIEWER"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const registerUserSchema = z.object({
  email: z.string().trim().email(),
  name: z.string().trim().min(1).max(100),
  password: z.string().min(8).max(128),
  role: z.enum(USER_ROLES).default("DEVELOPER"),
});

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(128),
});

export const createApiKeySchema = z.object({
  name: z.string().trim().min(1).max(100),
  scopes: z.array(z.string().trim().min(1)).default(["jobs:read", "jobs:write"]),
});
