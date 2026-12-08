import { randomUUID } from "node:crypto";
import type { Logger } from "@taskforge/config";
import { JobEventModel, JobModel, ScheduleModel } from "@taskforge/db";
import { computeBackoffDelayMs, computeNextCronDate } from "@taskforge/shared";

/**
 * Recover RUNNING jobs whose worker lease expired (e.g. worker crash/restart).
 * Moves recoverable jobs to RETRYING or permanently FAILED if maxAttempts reached.
 */
export async function recoverStaleJobsOnce(workerId: string, logger: Logger): Promise<number> {
  const now = new Date();
  let recovered = 0;

  while (true) {
    const staleJob = await JobModel.findOneAndUpdate(
      {
        status: "RUNNING",
        lockedUntil: { $lt: now },
      },
      {
        $set: {
          lockedBy: workerId,
          lockedUntil: new Date(now.getTime() + 15_000),
        },
      },
      { new: true },
    );

    if (!staleJob) {
      break;
    }

    const canRetry = staleJob.attemptCount < staleJob.maxAttempts;
    if (canRetry) {
      const backoffMs = computeBackoffDelayMs(
        Math.max(1, staleJob.attemptCount),
        staleJob.backoffBaseMs ?? 1000,
        staleJob.backoffMaxMs ?? 60000,
      );
      const nextRunAt = new Date(now.getTime() + backoffMs);

      await JobModel.findByIdAndUpdate(staleJob._id, {
        $set: {
          status: "RETRYING",
          nextRunAt,
          lockedBy: null,
          lockedUntil: null,
          error: { message: "Worker lease expired before completion; recovered for retry" },
        },
      });

      await JobEventModel.create({
        jobId: staleJob._id,
        workerId,
        eventType: "JOB_LEASE_RECOVERED",
        status: "RETRYING",
        message: `Recovered stale RUNNING job for retry in ${backoffMs}ms`,
        metadata: { attemptCount: staleJob.attemptCount, backoffMs },
      });
    } else {
      await JobModel.findByIdAndUpdate(staleJob._id, {
        $set: {
          status: "FAILED",
          completedAt: now,
          lockedBy: null,
          lockedUntil: null,
          error: { message: "Worker lease expired and maxAttempts reached" },
        },
      });

      await JobEventModel.create({
        jobId: staleJob._id,
        workerId,
        eventType: "JOB_LEASE_EXPIRED_FAILED",
        status: "FAILED",
        message: "Recovered stale RUNNING job; marked FAILED because maxAttempts was reached",
        metadata: { attemptCount: staleJob.attemptCount },
      });
    }

    recovered += 1;
    logger.warn(
      { jobId: staleJob._id.toString(), recoveredBy: workerId, canRetry },
      "Recovered stale RUNNING job lease",
    );
  }

  return recovered;
}

/**
 * Atomically claims due active repeatable schedules, spawns idempotent jobs,
 * and advances each schedule's nextRunAt timestamp.
 */
export async function tickSchedulesOnce(workerId: string, logger: Logger): Promise<number> {
  const now = new Date();
  let triggered = 0;

  while (true) {
    const due = await ScheduleModel.findOneAndUpdate(
      {
        isActive: true,
        nextRunAt: { $lte: now },
        $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }],
      },
      {
        $set: {
          lockedBy: workerId,
          lockedUntil: new Date(now.getTime() + 30_000),
        },
      },
      { sort: { nextRunAt: 1 }, new: true },
    );

    if (!due) {
      break;
    }

    try {
      const idempotencyKey = `schedule:${due._id.toString()}:${due.nextRunAt.getTime()}`;
      let job = await JobModel.findOne({ idempotencyKey });

      if (!job) {
        const correlationId = randomUUID();
        job = await JobModel.create({
          name: due.jobName,
          type: due.type,
          queue: due.queue,
          payload: due.payload ?? {},
          status: "QUEUED",
          priority: due.priority,
          maxAttempts: due.maxAttempts,
          backoffBaseMs: due.backoffBaseMs,
          backoffMaxMs: due.backoffMaxMs,
          timeoutMs: due.timeoutMs,
          idempotencyKey,
          correlationId,
          scheduledFor: due.nextRunAt,
          nextRunAt: now,
          outboxStatus: "DIRECT",
        });

        await JobEventModel.create({
          jobId: job._id,
          workerId,
          eventType: "SCHEDULE_TRIGGERED",
          status: "QUEUED",
          message: `Triggered by repeatable schedule "${due.name}"`,
          metadata: { scheduleId: due._id.toString(), timezone: due.timezone },
        });
      }

      const nextRunAt = due.cronExpression
        ? computeNextCronDate(due.cronExpression, now, due.timezone)
        : new Date(now.getTime() + (due.intervalMs ?? 60_000));

      await ScheduleModel.findByIdAndUpdate(due._id, {
        $set: {
          lastRunAt: now,
          lastJobId: job._id,
          nextRunAt,
          lockedBy: null,
          lockedUntil: null,
        },
      });

      triggered += 1;
      logger.info(
        {
          scheduleId: due._id.toString(),
          scheduleName: due.name,
          jobId: job._id.toString(),
          nextRunAt: nextRunAt.toISOString(),
        },
        "Repeatable schedule triggered job",
      );
    } catch (err) {
      await ScheduleModel.findByIdAndUpdate(due._id, {
        $set: { lockedBy: null, lockedUntil: null },
      });
      logger.error({ err, scheduleId: due._id.toString() }, "Failed to trigger schedule");
      break;
    }
  }

  return triggered;
}
