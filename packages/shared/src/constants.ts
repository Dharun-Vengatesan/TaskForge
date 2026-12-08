export const JOB_STATUSES = [
  "QUEUED",
  "RUNNING",
  "COMPLETED",
  "FAILED",
  "RETRYING",
  "CANCELLED",
] as const;

export type JobStatus = (typeof JOB_STATUSES)[number];

export const JOB_TYPES = [
  "email.send",
  "report.generate",
  "data.process",
  "image.process",
  "notification.schedule",
] as const;

export type JobType = (typeof JOB_TYPES)[number];

export const QUEUE_NAMES = {
  DEFAULT: "taskforge-default",
  NOTIFICATIONS: "taskforge-notifications",
  REPORTS: "taskforge-reports",
  MEDIA: "taskforge-media",
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export const WORKFLOW_STATUSES = [
  "PENDING",
  "RUNNING",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
] as const;

export type WorkflowStatus = (typeof WORKFLOW_STATUSES)[number];

export const DEFAULT_MAX_ATTEMPTS = 3;
export const DEFAULT_BACKOFF_BASE_MS = 1000;
export const DEFAULT_BACKOFF_MAX_MS = 60000;
export const DEFAULT_JOB_TIMEOUT_MS = 30000;
