import os from "node:os";
import { Worker as BullWorker } from "bullmq";
import { Redis } from "ioredis";
import { createLogger, type Logger, type WorkerConfig } from "@taskforge/config";
import { JobModel, WorkerModel, type JobDocument } from "@taskforge/db";
import { QUEUE_NAMES } from "@taskforge/shared";
import { executeClaimedJob } from "./executor.js";
import { createDefaultHandlerRegistry } from "./handlers/builtInHandlers.js";
import type { HandlerRegistry } from "./handlers/registry.js";
import { recoverStaleJobsOnce, tickSchedulesOnce } from "./scheduler.js";
import { tickWorkflowExecutionsOnce } from "./workflowOrchestrator.js";

export interface WorkerRuntime {
  readonly workerId: string;
  readonly registry: HandlerRegistry;
  start: () => Promise<void>;
  stop: (reason?: string) => Promise<void>;
  isRunning: () => boolean;
  pollOnce: () => Promise<number>;
  tickSchedulesOnce: () => Promise<number>;
  recoverStaleJobsOnce: () => Promise<number>;
  tickWorkflowExecutionsOnce: () => Promise<number>;
}

export interface CreateWorkerRuntimeOptions {
  config: WorkerConfig;
  logger?: Logger;
  registry?: HandlerRegistry;
  queues?: string[];
  enableDbPolling?: boolean;
}

/**
 * Atomically claim the next eligible QUEUED or RETRYING job from MongoDB.
 */
export async function claimNextMongoJob(
  workerId: string,
  queues: string[],
): Promise<JobDocument | null> {
  const now = new Date();
  const leaseDurationMs = 60_000;
  const lockedUntil = new Date(now.getTime() + leaseDurationMs);

  return JobModel.findOneAndUpdate(
    {
      queue: { $in: queues },
      nextRunAt: { $lte: now },
      status: { $in: ["QUEUED", "RETRYING"] },
    },
    {
      $set: {
        status: "RUNNING",
        startedAt: now,
        lockedBy: workerId,
        lockedUntil,
      },
      $inc: { attemptCount: 1 },
    },
    {
      sort: { priority: -1, nextRunAt: 1, createdAt: 1 },
      new: true,
    },
  );
}

/**
 * Creates an independent worker runtime supporting MongoDB atomic queue polling,
 * BullMQ/Redis consumption, repeatable schedule ticks, and stale-lease recovery.
 */
export function createWorkerRuntime(options: CreateWorkerRuntimeOptions): WorkerRuntime {
  const logger =
    options.logger ??
    createLogger({
      service: "taskforge-worker",
      level: options.config.LOG_LEVEL,
      nodeEnv: options.config.NODE_ENV,
    });

  const registry = options.registry ?? createDefaultHandlerRegistry();
  const queues = options.queues ?? Object.values(QUEUE_NAMES);
  const enableDbPolling = options.enableDbPolling ?? true;

  let running = false;
  let activeJobs = 0;
  let stoppingPromise: Promise<void> | null = null;
  let pollTimer: NodeJS.Timeout | null = null;
  let heartbeatTimer: NodeJS.Timeout | null = null;
  let redisConnection: Redis | null = null;
  const bullWorkers: BullWorker[] = [];
  const inFlight = new Set<Promise<void>>();

  const registerHeartbeat = async (status: "ONLINE" | "DRAINING" | "OFFLINE") => {
    try {
      await WorkerModel.findOneAndUpdate(
        { workerId: options.config.WORKER_ID },
        {
          $set: {
            hostname: os.hostname(),
            pid: process.pid,
            queues,
            concurrency: options.config.WORKER_CONCURRENCY,
            status,
            activeJobs,
            lastHeartbeatAt: new Date(),
          },
          $setOnInsert: {
            startedAt: new Date(),
            processedCount: 0,
            failedCount: 0,
          },
        },
        { upsert: true },
      );
    } catch (err) {
      logger.warn({ err }, "Failed to update worker heartbeat");
    }
  };

  const runTrackedJob = (job: JobDocument) => {
    activeJobs += 1;
    const task = executeClaimedJob({
      job,
      workerId: options.config.WORKER_ID,
      registry,
      logger,
    })
      .then(() => undefined)
      .catch((err) => {
        logger.error({ err, jobId: job._id.toString() }, "Unexpected job execution failure");
      })
      .finally(() => {
        activeJobs = Math.max(0, activeJobs - 1);
        inFlight.delete(task);
      });

    inFlight.add(task);
  };

  const runMaintenanceAndPoll = async (): Promise<number> => {
    if (!running) {
      return 0;
    }

    await recoverStaleJobsOnce(options.config.WORKER_ID, logger);
    await tickSchedulesOnce(options.config.WORKER_ID, logger);
    await tickWorkflowExecutionsOnce(options.config.WORKER_ID, logger);

    let claimedCount = 0;
    while (running && activeJobs + claimedCount < options.config.WORKER_CONCURRENCY) {
      const claimed = await claimNextMongoJob(options.config.WORKER_ID, queues);
      if (!claimed) {
        break;
      }
      claimedCount += 1;
      runTrackedJob(claimed);
    }
    return claimedCount;
  };

  return {
    workerId: options.config.WORKER_ID,
    registry,
    isRunning: () => running,
    pollOnce: runMaintenanceAndPoll,
    tickSchedulesOnce: () => tickSchedulesOnce(options.config.WORKER_ID, logger),
    recoverStaleJobsOnce: () => recoverStaleJobsOnce(options.config.WORKER_ID, logger),
    tickWorkflowExecutionsOnce: () =>
      tickWorkflowExecutionsOnce(options.config.WORKER_ID, logger),
    start: async () => {
      if (running) {
        return;
      }
      running = true;

      if (enableDbPolling) {
        await registerHeartbeat("ONLINE");
        heartbeatTimer = setInterval(() => {
          void registerHeartbeat("ONLINE");
        }, options.config.WORKER_HEARTBEAT_INTERVAL_MS);
      }

      if (options.config.QUEUE_DRIVER === "bullmq") {
        redisConnection = new Redis({
          host: options.config.REDIS_HOST,
          port: options.config.REDIS_PORT,
          password: options.config.REDIS_PASSWORD || undefined,
          maxRetriesPerRequest: null,
        });

        for (const queueName of queues) {
          const bw = new BullWorker<{ jobId: string }>(
            queueName,
            async (bullJob) => {
              const now = new Date();
              const claimed = await JobModel.findOneAndUpdate(
                { _id: bullJob.data.jobId, status: { $in: ["QUEUED", "RETRYING"] } },
                {
                  $set: {
                    status: "RUNNING",
                    startedAt: now,
                    lockedBy: options.config.WORKER_ID,
                    lockedUntil: new Date(now.getTime() + 60_000),
                  },
                  $inc: { attemptCount: 1 },
                },
                { new: true },
              );
              if (!claimed) {
                return;
              }
              const outcome = await executeClaimedJob({
                job: claimed,
                workerId: options.config.WORKER_ID,
                registry,
                logger,
              });
              if (outcome === "RETRYING") {
                throw new Error("Re-queuing via BullMQ backoff");
              }
            },
            {
              connection: redisConnection,
              concurrency: options.config.WORKER_CONCURRENCY,
            },
          );
          bullWorkers.push(bw);
        }
      } else if (enableDbPolling) {
        await runMaintenanceAndPoll();
        pollTimer = setInterval(() => {
          void runMaintenanceAndPoll();
        }, options.config.WORKER_POLL_INTERVAL_MS);
      }

      logger.info(
        {
          workerId: options.config.WORKER_ID,
          queueDriver: options.config.QUEUE_DRIVER,
          concurrency: options.config.WORKER_CONCURRENCY,
          registeredHandlers: registry.listRegisteredTypes(),
        },
        "TaskForge worker runtime started",
      );
    },
    stop: async (reason = "shutdown") => {
      if (!running) {
        return;
      }
      if (stoppingPromise) {
        return stoppingPromise;
      }

      stoppingPromise = (async () => {
        logger.info({ workerId: options.config.WORKER_ID, reason }, "Stopping worker runtime");
        running = false;

        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }

        if (enableDbPolling) {
          await registerHeartbeat("DRAINING");
        }

        await Promise.all(bullWorkers.map((w) => w.close()));
        bullWorkers.length = 0;

        if (redisConnection) {
          await redisConnection.quit().catch(() => redisConnection?.disconnect());
          redisConnection = null;
        }

        await Promise.allSettled(Array.from(inFlight));

        if (enableDbPolling) {
          await registerHeartbeat("OFFLINE");
        }
        logger.info({ workerId: options.config.WORKER_ID }, "Worker runtime stopped cleanly");
      })();

      try {
        await stoppingPromise;
      } finally {
        stoppingPromise = null;
      }
    },
  };
}
