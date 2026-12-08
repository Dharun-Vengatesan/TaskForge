import { Router, type NextFunction, type Request, type Response } from "express";
import { JobModel, WorkerModel } from "@taskforge/db";
import { QUEUE_NAMES } from "@taskforge/shared";

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };
}

export function createAnalyticsRouter(): Router {
  const router = Router();

  /**
   * GET /api/v1/analytics?hours=24 — Real MongoDB aggregations for dashboard charts.
   */
  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const hours = Math.min(168, Math.max(1, Number(req.query["hours"]) || 24));
      const now = new Date();
      const since = new Date(now.getTime() - hours * 60 * 60 * 1000);

      const [recentJobs, workers] = await Promise.all([
        JobModel.find({ createdAt: { $gte: since } })
          .select("status durationMs queue createdAt")
          .lean(),
        WorkerModel.find().sort({ processedCount: -1 }).limit(20).lean(),
      ]);

      // Build hourly buckets across the window
      const bucketMap = new Map<
        string,
        {
          label: string;
          completed: number;
          failed: number;
          other: number;
          total: number;
          durationSum: number;
          durationCount: number;
        }
      >();

      for (let h = hours - 1; h >= 0; h -= 1) {
        const d = new Date(now.getTime() - h * 60 * 60 * 1000);
        const key = d.toISOString().slice(0, 13); // YYYY-MM-DDTHH
        const label = `${d.getUTCHours().toString().padStart(2, "0")}:00`;
        bucketMap.set(key, {
          label,
          completed: 0,
          failed: 0,
          other: 0,
          total: 0,
          durationSum: 0,
          durationCount: 0,
        });
      }

      const queueMap = new Map<
        string,
        {
          queue: string;
          completed: number;
          failed: number;
          queued: number;
          running: number;
          durationSum: number;
          durationCount: number;
        }
      >();

      for (const q of Object.values(QUEUE_NAMES)) {
        queueMap.set(q, {
          queue: q,
          completed: 0,
          failed: 0,
          queued: 0,
          running: 0,
          durationSum: 0,
          durationCount: 0,
        });
      }

      for (const job of recentJobs) {
        const key = new Date(job.createdAt).toISOString().slice(0, 13);
        const bucket = bucketMap.get(key);
        if (bucket) {
          bucket.total += 1;
          if (job.status === "COMPLETED") bucket.completed += 1;
          else if (job.status === "FAILED") bucket.failed += 1;
          else bucket.other += 1;

          if (typeof job.durationMs === "number") {
            bucket.durationSum += job.durationMs;
            bucket.durationCount += 1;
          }
        }

        const qEntry = queueMap.get(job.queue) ?? {
          queue: job.queue,
          completed: 0,
          failed: 0,
          queued: 0,
          running: 0,
          durationSum: 0,
          durationCount: 0,
        };
        if (job.status === "COMPLETED") qEntry.completed += 1;
        else if (job.status === "FAILED") qEntry.failed += 1;
        else if (job.status === "QUEUED" || job.status === "RETRYING") qEntry.queued += 1;
        else if (job.status === "RUNNING") qEntry.running += 1;

        if (typeof job.durationMs === "number") {
          qEntry.durationSum += job.durationMs;
          qEntry.durationCount += 1;
        }
        queueMap.set(job.queue, qEntry);
      }

      const timeline = Array.from(bucketMap.values()).map((b) => ({
        time: b.label,
        completed: b.completed,
        failed: b.failed,
        other: b.other,
        total: b.total,
        avgDurationMs: b.durationCount > 0 ? Math.round(b.durationSum / b.durationCount) : 0,
      }));

      const queueThroughput = Array.from(queueMap.values()).map((q) => ({
        queue: q.queue.replace("taskforge-", ""),
        completed: q.completed,
        failed: q.failed,
        queued: q.queued,
        running: q.running,
        avgDurationMs: q.durationCount > 0 ? Math.round(q.durationSum / q.durationCount) : 0,
      }));

      const staleThreshold = new Date(Date.now() - 30_000);
      const workerActivity = workers.map((w) => ({
        workerId: w.workerId,
        status: w.status === "ONLINE" && w.lastHeartbeatAt < staleThreshold ? "OFFLINE" : w.status,
        processedCount: w.processedCount,
        failedCount: w.failedCount,
        activeJobs: w.activeJobs,
        concurrency: w.concurrency,
      }));

      return res.json({
        hours,
        timeline,
        queueThroughput,
        workerActivity,
      });
    }),
  );

  return router;
}
