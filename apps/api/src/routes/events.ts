import { Router, type NextFunction, type Request, type Response } from "express";
import { JobEventModel, type JobEventDocument } from "@taskforge/db";
import { isValidObjectId } from "../utils/serializers.js";

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };
}

export interface CreateEventsRouterOptions {
  pollIntervalMs?: number;
  heartbeatIntervalMs?: number;
  activeStreams?: Set<Response>;
}

function serializeEvent(doc: JobEventDocument) {
  return {
    id: doc._id.toString(),
    jobId: doc.jobId ? doc.jobId.toString() : null,
    workflowExecutionId: doc.workflowExecutionId ? doc.workflowExecutionId.toString() : null,
    workerId: doc.workerId,
    eventType: doc.eventType,
    status: doc.status,
    message: doc.message,
    metadata: doc.metadata ?? {},
    createdAt: doc.createdAt.toISOString(),
  };
}

function writeSseFrame(res: Response, id: string | null, event: string, data: unknown): void {
  if (res.writableEnded) {
    return;
  }
  if (id) {
    res.write(`id: ${id}\n`);
  }
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

export function createEventsRouter(options: CreateEventsRouterOptions = {}): Router {
  const router = Router();
  const pollIntervalMs = options.pollIntervalMs ?? 1000;
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 15000;

  /**
   * GET /api/v1/events/history — Paginated persisted JobEvent execution feed.
   */
  router.get(
    "/history",
    asyncHandler(async (req, res) => {
      const page = Math.max(1, Number(req.query["page"]) || 1);
      const limit = Math.min(100, Math.max(1, Number(req.query["limit"]) || 30));
      const eventType =
        typeof req.query["eventType"] === "string" && req.query["eventType"].trim()
          ? req.query["eventType"].trim()
          : undefined;
      const jobId =
        typeof req.query["jobId"] === "string" && req.query["jobId"].trim()
          ? req.query["jobId"].trim()
          : undefined;

      const filter: Record<string, unknown> = {};
      if (eventType) {
        filter["eventType"] = eventType;
      }
      if (jobId && isValidObjectId(jobId)) {
        filter["jobId"] = jobId;
      }

      const skip = (page - 1) * limit;
      const [items, total] = await Promise.all([
        JobEventModel.find(filter).sort({ _id: -1 }).skip(skip).limit(limit),
        JobEventModel.countDocuments(filter),
      ]);

      return res.json({
        items: items.map(serializeEvent),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      });
    }),
  );

  /**
   * GET /api/v1/events — Server-Sent Events stream with Last-Event-ID replay and heartbeats.
   */
  router.get("/", async (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    res.write("retry: 3000\n\n");

    const headerLastId = req.headers["last-event-id"];
    const queryLastId = req.query["lastEventId"];
    const rawCursor =
      typeof headerLastId === "string"
        ? headerLastId.trim()
        : typeof queryLastId === "string"
          ? queryLastId.trim()
          : "";

    let lastSeenId: string | null = isValidObjectId(rawCursor) ? rawCursor : null;
    let closed = false;
    let polling = false;
    options.activeStreams?.add(res);

    writeSseFrame(res, null, "connected", {
      status: "connected",
      replayFromId: lastSeenId,
      timestamp: new Date().toISOString(),
    });

    const flushEvents = async () => {
      if (closed || polling || res.writableEnded) {
        return;
      }
      polling = true;
      try {
        let events: JobEventDocument[];
        if (lastSeenId) {
          events = await JobEventModel.find({ _id: { $gt: lastSeenId } })
            .sort({ _id: 1 })
            .limit(100);
        } else {
          // On initial connection without Last-Event-ID, send the latest 15 events chronologically
          const recent = await JobEventModel.find().sort({ _id: -1 }).limit(15);
          events = recent.reverse();
        }

        for (const ev of events) {
          if (closed || res.writableEnded) {
            break;
          }
          const payload = serializeEvent(ev);
          lastSeenId = payload.id;
          writeSseFrame(res, payload.id, "job_event", payload);
        }

        // Ensure subsequent polls only advance beyond latest existing doc even if collection was empty
        if (!lastSeenId) {
          const latest = await JobEventModel.findOne().sort({ _id: -1 }).select("_id");
          if (latest) {
            lastSeenId = latest._id.toString();
          }
        }
      } catch {
        // Keep stream alive across transient poll errors; next tick will retry
      } finally {
        polling = false;
      }
    };

    await flushEvents();

    const pollTimer = setInterval(() => {
      void flushEvents();
    }, pollIntervalMs);

    const heartbeatTimer = setInterval(() => {
      writeSseFrame(res, null, "heartbeat", { timestamp: new Date().toISOString() });
    }, heartbeatIntervalMs);

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(pollTimer);
      clearInterval(heartbeatTimer);
      options.activeStreams?.delete(res);
      if (!res.writableEnded) {
        res.end();
      }
    };

    req.on("close", cleanup);
    res.on("close", cleanup);
  });

  return router;
}
