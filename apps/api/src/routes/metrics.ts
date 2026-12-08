import { Router, type NextFunction, type Request, type Response } from "express";
import { JobModel, WorkerModel } from "@taskforge/db";
import { JOB_STATUSES } from "@taskforge/shared";

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };
}

export interface MetricsCounter {
  httpRequestsTotal: number;
}

export function createMetricsRouter(counter: MetricsCounter): Router {
  const router = Router();

  /**
   * GET /metrics — Prometheus text format metrics endpoint.
   */
  router.get(
    "/",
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
      for (const b of statusBuckets) {
        counts[b._id] = b.count;
      }

      const lines: string[] = [
        "# HELP taskforge_jobs_total Number of jobs in MongoDB by status",
        "# TYPE taskforge_jobs_total gauge",
      ];
      for (const status of JOB_STATUSES) {
        lines.push(`taskforge_jobs_total{status="${status}"} ${counts[status] ?? 0}`);
      }

      const avgDuration = Math.round(durationAgg[0]?.avgDuration ?? 0);
      lines.push(
        "# HELP taskforge_workers_active Number of active online workers",
        "# TYPE taskforge_workers_active gauge",
        `taskforge_workers_active ${activeWorkers}`,
        "# HELP taskforge_job_duration_ms_avg Average job execution duration in milliseconds",
        "# TYPE taskforge_job_duration_ms_avg gauge",
        `taskforge_job_duration_ms_avg ${avgDuration}`,
        "# HELP taskforge_http_requests_total Total HTTP requests handled by API process",
        "# TYPE taskforge_http_requests_total counter",
        `taskforge_http_requests_total ${counter.httpRequestsTotal}`,
        "# HELP taskforge_process_uptime_seconds Process uptime in seconds",
        "# TYPE taskforge_process_uptime_seconds gauge",
        `taskforge_process_uptime_seconds ${Math.floor(process.uptime())}`,
      );

      res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
      return res.send(`${lines.join("\n")}\n`);
    }),
  );

  return router;
}
