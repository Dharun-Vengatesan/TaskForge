import { Router, type NextFunction, type Request, type Response } from "express";
import { ScheduleModel, type ScheduleDocument } from "@taskforge/db";
import { computeNextCronDate, createScheduleSchema } from "@taskforge/shared";
import { HttpError, isValidObjectId } from "../utils/serializers.js";

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };
}

function serializeSchedule(doc: ScheduleDocument) {
  return {
    id: doc._id.toString(),
    name: doc.name,
    jobName: doc.jobName,
    type: doc.type,
    queue: doc.queue,
    payload: doc.payload ?? {},
    priority: doc.priority,
    maxAttempts: doc.maxAttempts,
    backoffBaseMs: doc.backoffBaseMs,
    backoffMaxMs: doc.backoffMaxMs,
    timeoutMs: doc.timeoutMs,
    cronExpression: doc.cronExpression,
    intervalMs: doc.intervalMs,
    timezone: doc.timezone,
    isActive: doc.isActive,
    nextRunAt: doc.nextRunAt.toISOString(),
    lastRunAt: doc.lastRunAt ? doc.lastRunAt.toISOString() : null,
    lastJobId: doc.lastJobId ? doc.lastJobId.toString() : null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function computeInitialNextRun(input: {
  cronExpression?: string;
  intervalMs?: number;
  timezone: string;
}): Date {
  const now = new Date();
  if (input.cronExpression) {
    return computeNextCronDate(input.cronExpression, now, input.timezone);
  }
  return new Date(now.getTime() + (input.intervalMs ?? 60_000));
}

export function createSchedulesRouter(): Router {
  const router = Router();

  router.post(
    "/",
    asyncHandler(async (req, res) => {
      const input = createScheduleSchema.parse(req.body);
      const nextRunAt = computeInitialNextRun({
        cronExpression: input.cronExpression,
        intervalMs: input.intervalMs,
        timezone: input.timezone,
      });

      try {
        const created = await ScheduleModel.create({
          name: input.name,
          jobName: input.jobName,
          type: input.type,
          queue: input.queue,
          payload: input.payload,
          priority: input.priority,
          maxAttempts: input.maxAttempts,
          backoffBaseMs: input.backoffBaseMs,
          backoffMaxMs: input.backoffMaxMs,
          timeoutMs: input.timeoutMs,
          cronExpression: input.cronExpression ?? null,
          intervalMs: input.intervalMs ?? null,
          timezone: input.timezone,
          isActive: input.isActive,
          nextRunAt,
        });

        return res.status(201).json({ schedule: serializeSchedule(created) });
      } catch (err) {
        if (
          typeof err === "object" &&
          err !== null &&
          (err as { code?: number }).code === 11000
        ) {
          throw new HttpError(409, "DUPLICATE_SCHEDULE", `Schedule "${input.name}" already exists`);
        }
        throw err;
      }
    }),
  );

  router.get(
    "/",
    asyncHandler(async (_req, res) => {
      const schedules = await ScheduleModel.find().sort({ createdAt: -1 }).limit(100);
      return res.json({ items: schedules.map(serializeSchedule) });
    }),
  );

  router.post(
    "/:id/pause",
    asyncHandler(async (req, res) => {
      const id = req.params["id"] ?? "";
      if (!isValidObjectId(id)) {
        throw new HttpError(400, "INVALID_SCHEDULE_ID", "Invalid schedule ID format");
      }

      const updated = await ScheduleModel.findByIdAndUpdate(
        id,
        { $set: { isActive: false, lockedBy: null, lockedUntil: null } },
        { new: true },
      );
      if (!updated) {
        throw new HttpError(404, "SCHEDULE_NOT_FOUND", `Schedule ${id} not found`);
      }

      return res.json({ schedule: serializeSchedule(updated) });
    }),
  );

  router.post(
    "/:id/resume",
    asyncHandler(async (req, res) => {
      const id = req.params["id"] ?? "";
      if (!isValidObjectId(id)) {
        throw new HttpError(400, "INVALID_SCHEDULE_ID", "Invalid schedule ID format");
      }

      const current = await ScheduleModel.findById(id);
      if (!current) {
        throw new HttpError(404, "SCHEDULE_NOT_FOUND", `Schedule ${id} not found`);
      }

      const nextRunAt = computeInitialNextRun({
        cronExpression: current.cronExpression ?? undefined,
        intervalMs: current.intervalMs ?? undefined,
        timezone: current.timezone,
      });

      current.isActive = true;
      current.nextRunAt = nextRunAt;
      current.lockedBy = null;
      current.lockedUntil = null;
      await current.save();

      return res.json({ schedule: serializeSchedule(current) });
    }),
  );

  router.delete(
    "/:id",
    asyncHandler(async (req, res) => {
      const id = req.params["id"] ?? "";
      if (!isValidObjectId(id)) {
        throw new HttpError(400, "INVALID_SCHEDULE_ID", "Invalid schedule ID format");
      }

      const deleted = await ScheduleModel.findByIdAndDelete(id);
      if (!deleted) {
        throw new HttpError(404, "SCHEDULE_NOT_FOUND", `Schedule ${id} not found`);
      }

      return res.status(204).send();
    }),
  );

  return router;
}
