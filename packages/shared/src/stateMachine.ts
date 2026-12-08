import {
  DEFAULT_BACKOFF_BASE_MS,
  DEFAULT_BACKOFF_MAX_MS,
  type JobStatus,
} from "./constants.js";

/**
 * Documented finite-state transition table for background jobs.
 * Terminal states (COMPLETED, CANCELLED) allow no automatic transitions;
 * FAILED can transition to QUEUED only via explicit manual retry.
 */
export const ALLOWED_JOB_TRANSITIONS: Record<JobStatus, readonly JobStatus[]> = {
  QUEUED: ["RUNNING", "CANCELLED"],
  RUNNING: ["COMPLETED", "RETRYING", "FAILED", "CANCELLED"],
  RETRYING: ["RUNNING", "FAILED", "CANCELLED"],
  FAILED: ["QUEUED"],
  COMPLETED: [],
  CANCELLED: [],
};

/**
 * Returns true if transitioning from `from` to `to` is valid.
 */
export function canTransitionJobStatus(from: JobStatus, to: JobStatus): boolean {
  return ALLOWED_JOB_TRANSITIONS[from].includes(to);
}

/**
 * Throws an explicit error when an invalid job state transition is attempted.
 */
export function assertJobStatusTransition(from: JobStatus, to: JobStatus): void {
  if (!canTransitionJobStatus(from, to)) {
    throw new Error(`Invalid job status transition from ${from} to ${to}`);
  }
}

/**
 * Computes exponential backoff delay (in ms) capped at `maxDelayMs`.
 * Attempt 1 -> baseDelayMs, Attempt 2 -> baseDelayMs * 2, etc.
 */
export function computeBackoffDelayMs(
  attempt: number,
  baseDelayMs: number = DEFAULT_BACKOFF_BASE_MS,
  maxDelayMs: number = DEFAULT_BACKOFF_MAX_MS,
): number {
  if (attempt < 1 || !Number.isInteger(attempt)) {
    throw new Error(`Attempt must be a positive integer, received ${attempt}`);
  }
  const exponential = baseDelayMs * Math.pow(2, attempt - 1);
  return Math.min(exponential, maxDelayMs);
}
