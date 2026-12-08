import { Router, type NextFunction, type Request, type Response } from "express";
import { JobModel, WorkerModel } from "@taskforge/db";
import { QUEUE_NAMES, type DashboardMetricsDto } from "@taskforge/shared";

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };
}

export function createSystemRouter(): Router {
  const router = Router();

  router.get(
    "/metrics/summary",
    asyncHandler(async (_req, res) => {
      const staleThreshold = new Date(Date.now() - 30_000);

      const [statusBuckets, durationAgg, activeWorkers] = await Promise.all([
        JobModel.aggregate<{ _id: string; count: number }>([
          { $group: { _id: "$status", count: { $sum: 1 } } },
        ]),
        JobModel.aggregate<{ _id: null; avgDuration: number }>([
          { $match: { durationMs: { $ne: null } } },
          { $group: { _id: null, avgDuration: { $avg: "$durationMs" } } },
        ]),
        WorkerModel.countDocuments({
          status: "ONLINE",
          lastHeartbeatAt: { $gte: staleThreshold },
        }),
      ]);

      const counts: Record<string, number> = {};
      for (const bucket of statusBuckets) {
        counts[bucket._id] = bucket.count;
      }

      const queuedJobs = counts["QUEUED"] ?? 0;
      const activeJobs = counts["RUNNING"] ?? 0;
      const retryingJobs = counts["RETRYING"] ?? 0;
      const completedJobs = counts["COMPLETED"] ?? 0;
      const failedJobs = counts["FAILED"] ?? 0;
      const cancelledJobs = counts["CANCELLED"] ?? 0;
      const totalJobs =
        queuedJobs + activeJobs + retryingJobs + completedJobs + failedJobs + cancelledJobs;

      const terminalEvaluated = completedJobs + failedJobs;
      const successRate =
        terminalEvaluated > 0
          ? Number(((completedJobs / terminalEvaluated) * 100).toFixed(1))
          : null;

      const avgRaw = durationAgg[0]?.avgDuration;
      const avgDurationMs = typeof avgRaw === "number" ? Math.round(avgRaw) : null;

      const metrics: DashboardMetricsDto = {
        totalJobs,
        queuedJobs,
        activeJobs,
        retryingJobs,
        completedJobs,
        failedJobs,
        cancelledJobs,
        activeWorkers,
        successRate,
        avgDurationMs,
      };

      return res.json(metrics);
    }),
  );

  router.get(
    "/queues",
    asyncHandler(async (_req, res) => {
      const agg = await JobModel.aggregate<{
        _id: { queue: string; status: string };
        count: number;
      }>([
        {
          $group: {
            _id: { queue: "$queue", status: "$status" },
            count: { $sum: 1 },
          },
        },
      ]);

      const byQueue = new Map<string, Record<string, number>>();
      for (const queueName of Object.values(QUEUE_NAMES)) {
        byQueue.set(queueName, {
          QUEUED: 0,
          RUNNING: 0,
          RETRYING: 0,
          COMPLETED: 0,
          FAILED: 0,
          CANCELLED: 0,
        });
      }

      for (const row of agg) {
        const entry =
          byQueue.get(row._id.queue) ??
          {
            QUEUED: 0,
            RUNNING: 0,
            RETRYING: 0,
            COMPLETED: 0,
            FAILED: 0,
            CANCELLED: 0,
          };
        entry[row._id.status] = row.count;
        byQueue.set(row._id.queue, entry);
      }

      const queues = Array.from(byQueue.entries()).map(([name, counts]) => ({
        name,
        counts,
        total: Object.values(counts).reduce((acc, n) => acc + n, 0),
      }));

      return res.json({ items: queues });
    }),
  );

  router.get(
    "/workers",
    asyncHandler(async (_req, res) => {
      const staleThreshold = new Date(Date.now() - 30_000);
      const workers = await WorkerModel.find().sort({ lastHeartbeatAt: -1 }).limit(50);

      return res.json({
        items: workers.map((w) => {
          const stale = w.status === "ONLINE" && w.lastHeartbeatAt < staleThreshold;
          return {
            id: w._id.toString(),
            workerId: w.workerId,
            hostname: w.hostname,
            pid: w.pid,
            queues: w.queues,
            concurrency: w.concurrency,
            status: stale ? "OFFLINE" : w.status,
            activeJobs: w.activeJobs,
            processedCount: w.processedCount,
            failedCount: w.failedCount,
            lastHeartbeatAt: w.lastHeartbeatAt.toISOString(),
            startedAt: w.startedAt.toISOString(),
          };
        }),
      });
    }),
  );

  return router;
}
