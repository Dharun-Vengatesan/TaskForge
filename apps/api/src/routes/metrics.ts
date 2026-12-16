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
  httpRequests5xx: number;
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
      const [statusBuckets, durationAgg, queueDepthBuckets, retryAgg, onlineWorkers] =
        await Promise.all([
          JobModel.aggregate<{ _id: string; count: number }>([
            { $group: { _id: "$status", count: { $sum: 1 } } },
          ]),
          JobModel.aggregate<{ _id: null; avgDuration: number }>([
            { $match: { durationMs: { $ne: null } } },
            { $group: { _id: null, avgDuration: { $avg: "$durationMs" } } },
          ]),
          JobModel.aggregate<{ _id: string; depth: number }>([
            { $match: { status: { $in: ["QUEUED", "RETRYING"] } } },
            { $group: { _id: "$queue", depth: { $sum: 1 } } },
          ]),
          JobModel.aggregate<{ _id: null; retries: number }>([
            { $match: { attemptCount: { $gt: 1 } } },
            { $group: { _id: null, retries: { $sum: { $subtract: ["$attemptCount", 1] } } } },
          ]),
          WorkerModel.find({
            status: "ONLINE",
            lastHeartbeatAt: { $gte: staleThreshold },
          })
            .select("concurrency activeJobs")
            .lean(),
        ]);

      const counts: Record<string, number> = {};
      for (const b of statusBuckets) {
        counts[b._id] = b.count;
      }

      const completed = counts["COMPLETED"] ?? 0;
      const failed = counts["FAILED"] ?? 0;
      const terminalTotal = completed + failed;
      const failureRate = terminalTotal > 0 ? Number((failed / terminalTotal).toFixed(4)) : 0;
      const totalRetries = retryAgg[0]?.retries ?? 0;
      const activeWorkers = onlineWorkers.length;
      const capacitySlots = onlineWorkers.reduce((sum, w) => sum + (w.concurrency ?? 0), 0);
      const workerActiveJobs = onlineWorkers.reduce((sum, w) => sum + (w.activeJobs ?? 0), 0);

      const lines: string[] = [
        "# HELP taskforge_jobs_total Number of jobs in MongoDB by status",
        "# TYPE taskforge_jobs_total gauge",
      ];
      for (const status of JOB_STATUSES) {
        lines.push(`taskforge_jobs_total{status="${status}"} ${counts[status] ?? 0}`);
      }

      lines.push(
        "# HELP taskforge_queue_depth Number of waiting or retrying jobs by queue",
        "# TYPE taskforge_queue_depth gauge",
      );
      for (const q of queueDepthBuckets) {
        const safeQueue = q._id.replace(/"/g, '\\"');
        lines.push(`taskforge_queue_depth{queue="${safeQueue}"} ${q.depth}`);
      }

      const avgDuration = Math.round(durationAgg[0]?.avgDuration ?? 0);
      lines.push(
        "# HELP taskforge_job_failure_rate Ratio of failed jobs among completed and failed jobs",
        "# TYPE taskforge_job_failure_rate gauge",
        `taskforge_job_failure_rate ${failureRate}`,
        "# HELP taskforge_job_retries_total Total retry attempts recorded across jobs",
        "# TYPE taskforge_job_retries_total counter",
        `taskforge_job_retries_total ${totalRetries}`,
        "# HELP taskforge_workers_active Number of active online workers",
        "# TYPE taskforge_workers_active gauge",
        `taskforge_workers_active ${activeWorkers}`,
        "# HELP taskforge_workers_capacity_slots Total concurrency slots across active workers",
        "# TYPE taskforge_workers_capacity_slots gauge",
        `taskforge_workers_capacity_slots ${capacitySlots}`,
        "# HELP taskforge_workers_active_jobs Currently executing jobs across active workers",
        "# TYPE taskforge_workers_active_jobs gauge",
        `taskforge_workers_active_jobs ${workerActiveJobs}`,
        "# HELP taskforge_job_duration_ms_avg Average job execution duration in milliseconds",
        "# TYPE taskforge_job_duration_ms_avg gauge",
        `taskforge_job_duration_ms_avg ${avgDuration}`,
        "# HELP taskforge_http_requests_total Total HTTP requests handled by API process",
        "# TYPE taskforge_http_requests_total counter",
        `taskforge_http_requests_total ${counter.httpRequestsTotal}`,
        "# HELP taskforge_http_requests_5xx_total Total HTTP 5xx responses emitted by API process",
        "# TYPE taskforge_http_requests_5xx_total counter",
        `taskforge_http_requests_5xx_total ${counter.httpRequests5xx}`,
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
