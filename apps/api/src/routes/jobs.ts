import { randomUUID } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { AuditLogModel, JobAttemptModel, JobEventModel, JobModel } from "@taskforge/db";
import {
  canTransitionJobStatus,
  createJobSchema,
  listJobsQuerySchema,
} from "@taskforge/shared";
import type { AuthenticatedRequest } from "../middleware/auth.js";
import type { JobDispatcher } from "../queue/dispatcher.js";
import { HttpError, isValidObjectId, serializeJob } from "../utils/serializers.js";

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface CreateJobsRouterOptions {
  dispatcher: JobDispatcher;
  queueDriver: "mongo" | "bullmq";
}

export function createJobsRouter(options: CreateJobsRouterOptions): Router {
  const router = Router();

  router.post(
    "/",
    asyncHandler(async (req, res) => {
      const input = createJobSchema.parse(req.body);

      if (input.idempotencyKey) {
        const existing = await JobModel.findOne({ idempotencyKey: input.idempotencyKey });
        if (existing) {
          return res.status(200).json({
            job: serializeJob(existing),
            deduplicated: true,
          });
        }
      }

      const now = Date.now();
      let scheduledDate: Date | null = null;
      let delayMs = input.delayMs ?? 0;

      if (input.scheduledFor) {
        scheduledDate = new Date(input.scheduledFor);
        delayMs = Math.max(0, scheduledDate.getTime() - now);
      } else if (delayMs > 0) {
        scheduledDate = new Date(now + delayMs);
      }

      const nextRunAt = new Date(now + delayMs);
      const authReq = req as AuthenticatedRequest;
      const correlationId =
        typeof req.headers["x-correlation-id"] === "string" &&
        req.headers["x-correlation-id"].trim().length > 0
          ? req.headers["x-correlation-id"].trim()
          : authReq.traceId || randomUUID();

      let created;
      try {
        created = await JobModel.create({
          name: input.name,
          type: input.type,
          queue: input.queue,
          payload: input.payload,
          status: "QUEUED",
          priority: input.priority,
          maxAttempts: input.maxAttempts,
          backoffBaseMs: input.backoffBaseMs,
          backoffMaxMs: input.backoffMaxMs,
          timeoutMs: input.timeoutMs,
          idempotencyKey: input.idempotencyKey,
          correlationId,
          scheduledFor: scheduledDate,
          nextRunAt,
          outboxStatus: options.queueDriver === "bullmq" ? "PENDING" : "DIRECT",
        });
      } catch (err) {
        // Handle concurrent duplicate idempotencyKey race condition safely
        if (
          input.idempotencyKey &&
          typeof err === "object" &&
          err !== null &&
          (err as { code?: number }).code === 11000
        ) {
          const existing = await JobModel.findOne({ idempotencyKey: input.idempotencyKey });
          if (existing) {
            return res.status(200).json({
              job: serializeJob(existing),
              deduplicated: true,
            });
          }
        }
        throw err;
      }

      await JobEventModel.create({
        jobId: created._id,
        eventType: "JOB_QUEUED",
        status: "QUEUED",
        message: `Job "${created.name}" (${created.type}) queued on ${created.queue}`,
        metadata: {
          correlationId,
          queueDriver: options.queueDriver,
          delayMs,
        },
      });

      if (options.queueDriver === "bullmq") {
        await options.dispatcher.dispatch({
          jobId: created._id.toString(),
          queue: created.queue,
          priority: created.priority,
          maxAttempts: created.maxAttempts,
          delayMs,
          backoffBaseMs: created.backoffBaseMs,
          dispatchAttempt: created.attemptCount,
        });
        created.outboxStatus = "PUBLISHED";
        await created.save();
      }

      return res.status(201).json({
        job: serializeJob(created),
        deduplicated: false,
      });
    }),
  );

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const query = listJobsQuerySchema.parse(req.query);
      const filter: Record<string, unknown> = {};

      if (query.status) {
        filter["status"] = query.status;
      }
      if (query.type) {
        filter["type"] = query.type;
      }
      if (query.queue) {
        filter["queue"] = query.queue;
      }
      if (query.search) {
        const regex = new RegExp(escapeRegex(query.search), "i");
        filter["$or"] = [
          { name: regex },
          { type: regex },
          { correlationId: regex },
          { idempotencyKey: regex },
        ];
      }

      const skip = (query.page - 1) * query.limit;
      const [items, total] = await Promise.all([
        JobModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit),
        JobModel.countDocuments(filter),
      ]);

      return res.json({
        items: items.map((item) => serializeJob(item)),
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / query.limit)),
        },
      });
    }),
  );

  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const id = req.params["id"] ?? "";
      if (!isValidObjectId(id)) {
        throw new HttpError(400, "INVALID_JOB_ID", "Invalid job ID format");
      }

      const job = await JobModel.findById(id);
      if (!job) {
        throw new HttpError(404, "JOB_NOT_FOUND", `Job ${id} not found`);
      }

      const [attempts, events] = await Promise.all([
        JobAttemptModel.find({ jobId: job._id }).sort({ attemptNumber: 1 }),
        JobEventModel.find({ jobId: job._id }).sort({ createdAt: 1 }).limit(100),
      ]);

      return res.json({
        job: serializeJob(job, attempts),
        events: events.map((ev) => ({
          id: ev._id.toString(),
          eventType: ev.eventType,
          status: ev.status,
          workerId: ev.workerId,
          message: ev.message,
          metadata: ev.metadata,
          createdAt: ev.createdAt.toISOString(),
        })),
      });
    }),
  );

  router.post(
    "/:id/retry",
    asyncHandler(async (req, res) => {
      const id = req.params["id"] ?? "";
      if (!isValidObjectId(id)) {
        throw new HttpError(400, "INVALID_JOB_ID", "Invalid job ID format");
      }

      const current = await JobModel.findById(id);
      if (!current) {
        throw new HttpError(404, "JOB_NOT_FOUND", `Job ${id} not found`);
      }

      if (!canTransitionJobStatus(current.status, "QUEUED")) {
        throw new HttpError(
          409,
          "INVALID_STATE_TRANSITION",
          `Cannot retry job in status ${current.status}; only FAILED jobs can be retried`,
        );
      }

      const updated = await JobModel.findOneAndUpdate(
        { _id: current._id, status: "FAILED" },
        {
          $set: {
            status: "QUEUED",
            nextRunAt: new Date(),
            startedAt: null,
            completedAt: null,
            durationMs: null,
            error: null,
            lockedBy: null,
            lockedUntil: null,
            outboxStatus: options.queueDriver === "bullmq" ? "PENDING" : "DIRECT",
          },
        },
        { new: true },
      );

      if (!updated) {
        throw new HttpError(409, "INVALID_STATE_TRANSITION", "Job status changed concurrently");
      }

      await JobEventModel.create({
        jobId: updated._id,
        eventType: "JOB_MANUAL_RETRY",
        status: "QUEUED",
        message: `Job "${updated.name}" manually re-queued for execution`,
        metadata: { previousAttemptCount: updated.attemptCount },
      });

      const authReq = req as AuthenticatedRequest;
      await AuditLogModel.create({
        actorUserId: authReq.auth?.userId ?? null,
        actorApiKeyId: authReq.auth?.apiKeyId ?? null,
        action: "JOB_RETRIED",
        resourceType: "Job",
        resourceId: updated._id.toString(),
        requestId: authReq.id,
        metadata: { name: updated.name },
      });

      if (options.queueDriver === "bullmq") {
        await options.dispatcher.dispatch({
          jobId: updated._id.toString(),
          queue: updated.queue,
          priority: updated.priority,
          maxAttempts: updated.maxAttempts,
          delayMs: 0,
          backoffBaseMs: updated.backoffBaseMs,
          dispatchAttempt: updated.attemptCount,
        });
        updated.outboxStatus = "PUBLISHED";
        await updated.save();
      }

      if (options.queueDriver === "bullmq") {
        await options.dispatcher.cancel?.(updated._id.toString(), updated.queue, updated.attemptCount);
      }

      return res.json({ job: serializeJob(updated) });
    }),
  );

  router.post(
    "/:id/cancel",
    asyncHandler(async (req, res) => {
      const id = req.params["id"] ?? "";
      if (!isValidObjectId(id)) {
        throw new HttpError(400, "INVALID_JOB_ID", "Invalid job ID format");
      }

      const current = await JobModel.findById(id);
      if (!current) {
        throw new HttpError(404, "JOB_NOT_FOUND", `Job ${id} not found`);
      }

      if (!canTransitionJobStatus(current.status, "CANCELLED")) {
        throw new HttpError(
          409,
          "INVALID_STATE_TRANSITION",
          `Cannot cancel job in status ${current.status}`,
        );
      }

      const now = new Date();
      const updated = await JobModel.findOneAndUpdate(
        { _id: current._id, status: { $in: ["QUEUED", "RETRYING", "RUNNING"] } },
        {
          $set: {
            status: "CANCELLED",
            completedAt: now,
            lockedBy: null,
            lockedUntil: null,
          },
        },
        { new: true },
      );

      if (!updated) {
        throw new HttpError(409, "INVALID_STATE_TRANSITION", "Job status changed concurrently");
      }

      await JobEventModel.create({
        jobId: updated._id,
        eventType: "JOB_CANCELLED",
        status: "CANCELLED",
        message: `Job "${updated.name}" cancelled`,
        metadata: {},
      });

      const authReq = req as AuthenticatedRequest;
      await AuditLogModel.create({
        actorUserId: authReq.auth?.userId ?? null,
        actorApiKeyId: authReq.auth?.apiKeyId ?? null,
        action: "JOB_CANCELLED",
        resourceType: "Job",
        resourceId: updated._id.toString(),
        requestId: authReq.id,
        metadata: { name: updated.name },
      });

      if (options.queueDriver === "bullmq") {
        await options.dispatcher.cancel?.(updated._id.toString(), updated.queue, updated.attemptCount);
      }

      return res.json({ job: serializeJob(updated) });
    }),
  );

  return router;
}
