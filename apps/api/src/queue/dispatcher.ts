import { Queue } from "bullmq";
import { Redis } from "ioredis";
import type { ApiConfig } from "@taskforge/config";

export interface JobDispatchPayload {
  jobId: string;
  queue: string;
  priority: number;
  maxAttempts: number;
  delayMs: number;
}

export interface JobDispatcher {
  dispatch: (job: JobDispatchPayload) => Promise<void>;
  ping: () => Promise<"up" | "down" | "disabled">;
  close: () => Promise<void>;
}

/**
 * BullMQ/Redis dispatcher used when QUEUE_DRIVER=bullmq.
 */
export function createBullMQDispatcher(config: ApiConfig): JobDispatcher {
  const connection = new Redis({
    host: config.REDIS_HOST,
    port: config.REDIS_PORT,
    password: config.REDIS_PASSWORD || undefined,
    maxRetriesPerRequest: null,
    lazyConnect: true,
  });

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
      await queue.add(
        "execute",
        { jobId: job.jobId },
        {
          jobId: job.jobId,
          priority: 11 - job.priority, // BullMQ lower number = higher priority
          delay: job.delayMs,
          attempts: job.maxAttempts,
          backoff: {
            type: "exponential",
            delay: 1000,
          },
          removeOnComplete: 500,
          removeOnFail: 1000,
        },
      );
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
