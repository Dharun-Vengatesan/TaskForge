import type { Logger } from "@taskforge/config";
import { JobAttemptModel, JobEventModel, JobModel, WorkerModel, type JobDocument } from "@taskforge/db";
import { computeBackoffDelayMs } from "@taskforge/shared";
import type { HandlerRegistry } from "./handlers/registry.js";

export interface ExecuteJobOptions {
  job: JobDocument;
  workerId: string;
  registry: HandlerRegistry;
  logger: Logger;
}

export type ExecutionOutcome = "COMPLETED" | "RETRYING" | "FAILED" | "SKIPPED_DUPLICATE";

/**
 * Executes a single claimed job with duplicate-delivery protection, timeout guards,
 * attempt history, configurable exponential backoff retries, and MongoDB state updates.
 */
export async function executeClaimedJob(options: ExecuteJobOptions): Promise<ExecutionOutcome> {
  const { job, workerId, registry, logger } = options;
  const attemptNumber = job.attemptCount;
  const startedAt = new Date();

  let attemptDoc;
  try {
    attemptDoc = await JobAttemptModel.create({
      jobId: job._id,
      attemptNumber,
      workerId,
      status: "RUNNING",
      startedAt,
    });
  } catch (err) {
    // Unique index (jobId, attemptNumber) prevents duplicate delivery from running twice
    if (
      typeof err === "object" &&
      err !== null &&
      (err as { code?: number }).code === 11000
    ) {
      logger.warn(
        { jobId: job._id.toString(), attemptNumber, workerId },
        "Duplicate delivery detected for attempt; skipping execution",
      );
      return "SKIPPED_DUPLICATE";
    }
    throw err;
  }

  await JobEventModel.create({
    jobId: job._id,
    workerId,
    eventType: "JOB_STARTED",
    status: "RUNNING",
    message: `Attempt ${attemptNumber}/${job.maxAttempts} started by ${workerId}`,
    metadata: { attemptNumber, correlationId: job.correlationId },
  });

  const handler = registry.get(job.type);
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => {
    controller.abort(new Error(`Job timed out after ${job.timeoutMs}ms`));
  }, job.timeoutMs);

  try {
    if (!handler) {
      throw new Error(`No handler registered for job type: ${job.type}`);
    }

    const result = await Promise.race([
      handler(job.payload ?? {}, {
        jobId: job._id.toString(),
        attempt: attemptNumber,
        signal: controller.signal,
      }),
      new Promise<never>((_resolve, reject) => {
        controller.signal.addEventListener(
          "abort",
          () => {
            reject(
              controller.signal.reason instanceof Error
                ? controller.signal.reason
                : new Error("Job execution aborted due to timeout"),
            );
          },
          { once: true },
        );
      }),
    ]);

    const completedAt = new Date();
    const durationMs = completedAt.getTime() - startedAt.getTime();

    await JobAttemptModel.findByIdAndUpdate(attemptDoc._id, {
      $set: {
        status: "COMPLETED",
        completedAt,
        durationMs,
        output: result,
      },
    });

    await JobModel.findOneAndUpdate(
      { _id: job._id, status: "RUNNING" },
      {
        $set: {
          status: "COMPLETED",
          result,
          completedAt,
          durationMs,
          error: null,
          lockedBy: null,
          lockedUntil: null,
        },
      },
    );

    await JobEventModel.create({
      jobId: job._id,
      workerId,
      eventType: "JOB_COMPLETED",
      status: "COMPLETED",
      message: `Attempt ${attemptNumber} completed in ${durationMs}ms`,
      metadata: { durationMs, correlationId: job.correlationId },
    });

    await WorkerModel.updateOne({ workerId }, { $inc: { processedCount: 1 } });
    logger.info({ jobId: job._id.toString(), attemptNumber, durationMs }, "Job completed");
    return "COMPLETED";
  } catch (err) {
    const completedAt = new Date();
    const durationMs = completedAt.getTime() - startedAt.getTime();
    const message = err instanceof Error ? err.message : "Unknown execution error";

    await JobAttemptModel.findByIdAndUpdate(attemptDoc._id, {
      $set: {
        status: "FAILED",
        completedAt,
        durationMs,
        error: { message },
      },
    });

    const canRetry = attemptNumber < job.maxAttempts;
    if (canRetry) {
      const backoffMs = computeBackoffDelayMs(
        attemptNumber,
        job.backoffBaseMs ?? 1000,
        job.backoffMaxMs ?? 60000,
      );
      const nextRunAt = new Date(completedAt.getTime() + backoffMs);

      await JobModel.findByIdAndUpdate(job._id, {
        $set: {
          status: "RETRYING",
          nextRunAt,
          durationMs,
          error: { message },
          lockedBy: null,
          lockedUntil: null,
        },
      });

      await JobEventModel.create({
        jobId: job._id,
        workerId,
        eventType: "JOB_RETRY_SCHEDULED",
        status: "RETRYING",
        message: `Attempt ${attemptNumber} failed: ${message}. Retrying in ${backoffMs}ms`,
        metadata: { attemptNumber, backoffMs, nextRunAt: nextRunAt.toISOString() },
      });

      logger.warn(
        { jobId: job._id.toString(), attemptNumber, backoffMs, error: message },
        "Job failed; retry scheduled",
      );
      return "RETRYING";
    }

    await JobModel.findByIdAndUpdate(job._id, {
      $set: {
        status: "FAILED",
        completedAt,
        durationMs,
        error: { message },
        lockedBy: null,
        lockedUntil: null,
      },
    });

    await JobEventModel.create({
      jobId: job._id,
      workerId,
      eventType: "JOB_FAILED",
      status: "FAILED",
      message: `Job failed permanently after ${attemptNumber} attempts: ${message}`,
      metadata: { attemptNumber, correlationId: job.correlationId },
    });

    await WorkerModel.updateOne({ workerId }, { $inc: { failedCount: 1 } });
    logger.error({ jobId: job._id.toString(), attemptNumber, error: message }, "Job failed");
    return "FAILED";
  } finally {
    clearTimeout(timeoutHandle);
  }
}
