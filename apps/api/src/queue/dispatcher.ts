import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { buildRedisConnectionOptions, type ApiConfig } from "@taskforge/config";

export interface JobDispatchPayload {
  jobId: string;
  queue: string;
  priority: number;
  maxAttempts: number;
  delayMs: number;
  backoffBaseMs?: number;
  dispatchAttempt?: number;
}

export interface JobDispatcher {
  dispatch: (job: JobDispatchPayload) => Promise<void>;
  cancel?: (jobId: string, queue: string, attemptCount?: number) => Promise<void>;
  ping: () => Promise<"up" | "down" | "disabled">;
  close: () => Promise<void>;
}

/**
 * Compute BullMQ job ID scoped by manual dispatch generation so manual retries
 * never collide with retained failed BullMQ jobs.
 */
export function buildBullMqJobId(jobId: string, dispatchAttempt = 0): string {
  return `${jobId}:d${Math.max(0, dispatchAttempt)}`;
}

/**
 * BullMQ/Redis dispatcher used when QUEUE_DRIVER=bullmq.
 */
export function createBullMQDispatcher(config: ApiConfig): JobDispatcher {
  const connection = new Redis(buildRedisConnectionOptions(config, { lazyConnect: true }));

  const queues = new Map<string, Queue>();

  const getQueue = (name: string): Queue => {
    let q = queues.get(name);
    if (!q) {
      q = new Queue(name, { connection });
      queues.set(name, q);
    }
    return q;
  };

  return {
    dispatch: async (job) => {
      const queue = getQueue(job.queue);
      const bullJobId = buildBullMqJobId(job.jobId, job.dispatchAttempt ?? 0);
      const existing = await queue.getJob(bullJobId);
      if (existing) {
        const state = await existing.getState().catch(() => "unknown");
        if (state === "failed" || state === "completed") {
          await existing.remove().catch(() => undefined);
        }
      }

      await queue.add(
        "execute",
        { jobId: job.jobId },
        {
          jobId: bullJobId,
          priority: 11 - job.priority, // BullMQ lower number = higher priority
          delay: job.delayMs,
          attempts: job.maxAttempts,
          backoff: {
            type: "exponential",
            delay: job.backoffBaseMs ?? 1000,
          },
          removeOnComplete: 500,
          removeOnFail: 1000,
        },
      );
    },
    cancel: async (jobId, queueName, attemptCount = 0) => {
      const queue = getQueue(queueName);
      for (let d = 0; d <= attemptCount + 1; d += 1) {
        const bullJob = await queue.getJob(buildBullMqJobId(jobId, d));
        if (bullJob) {
          await bullJob.remove().catch(() => undefined);
        }
      }
    },
    ping: async () => {
      try {
        if (connection.status === "wait") {
          await connection.connect();
        }
        const pong = await connection.ping();
        return pong === "PONG" ? "up" : "down";
      } catch {
        return "down";
      }
    },
    close: async () => {
      await Promise.all(Array.from(queues.values()).map((q) => q.close()));
      if (connection.status !== "end") {
        await connection.quit().catch(() => connection.disconnect());
      }
    },
  };
}

/**
 * Mongo-backed direct queue dispatcher: jobs are already persisted atomically
 * as QUEUED with nextRunAt in MongoDB, so workers claim them directly via findOneAndUpdate.
 */
export function createMongoDispatcher(): JobDispatcher {
  return {
    dispatch: async () => {
      // No secondary network hop needed; the Job document in MongoDB IS the atomic queue record.
    },
    ping: async () => "disabled",
    close: async () => {},
  };
}
