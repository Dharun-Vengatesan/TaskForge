import type { JobAttemptDto, JobDetailDto } from "@taskforge/shared";
import { isValidObjectId, type JobAttemptDocument, type JobDocument } from "@taskforge/db";

export { isValidObjectId };

export function serializeAttempt(attempt: JobAttemptDocument): JobAttemptDto {
  return {
    id: attempt._id.toString(),
    attemptNumber: attempt.attemptNumber,
    workerId: attempt.workerId,
    status: attempt.status,
    startedAt: attempt.startedAt.toISOString(),
    completedAt: attempt.completedAt ? attempt.completedAt.toISOString() : null,
    durationMs: attempt.durationMs ?? null,
    output: attempt.output ?? null,
    error: attempt.error ? { message: attempt.error.message, code: attempt.error.code } : null,
  };
}

export function serializeJob(
  job: JobDocument,
  attempts?: JobAttemptDocument[],
): JobDetailDto {
  return {
    id: job._id.toString(),
    name: job.name,
    type: job.type,
    queue: job.queue,
    payload: job.payload ?? {},
    result: job.result ?? null,
    status: job.status,
    priority: job.priority,
    attemptCount: job.attemptCount,
    maxAttempts: job.maxAttempts,
    backoffBaseMs: job.backoffBaseMs ?? 1000,
    backoffMaxMs: job.backoffMaxMs ?? 60000,
    timeoutMs: job.timeoutMs,
    idempotencyKey: job.idempotencyKey ?? null,
    correlationId: job.correlationId,
    scheduledFor: job.scheduledFor ? job.scheduledFor.toISOString() : null,
    startedAt: job.startedAt ? job.startedAt.toISOString() : null,
    completedAt: job.completedAt ? job.completedAt.toISOString() : null,
    durationMs: job.durationMs ?? null,
    error: job.error ? { message: job.error.message, code: job.error.code } : null,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
    ...(attempts ? { attempts: attempts.map(serializeAttempt) } : {}),
  };
}

export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}
