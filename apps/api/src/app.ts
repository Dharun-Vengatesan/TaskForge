import { randomUUID } from "node:crypto";
import cors from "cors";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { pinoHttp } from "pino-http";
import { ZodError } from "zod";
import { createLogger, parseCorsOrigins, resolveTraceContext, type ApiConfig, type Logger } from "@taskforge/config";
import { pingMongo } from "@taskforge/db";
import {
  JOB_STATUSES,
  JOB_TYPES,
  QUEUE_NAMES,
  type ApiErrorResponse,
  type HealthResponse,
  type ReadinessResponse,
} from "@taskforge/shared";
import {
  attachAuthMiddleware,
  enforceIfAuthRequired,
  type AuthenticatedRequest,
} from "./middleware/auth.js";
import { createRateLimitMiddleware } from "./middleware/rateLimit.js";
import {
  createBullMQDispatcher,
  createMongoDispatcher,
  type JobDispatcher,
} from "./queue/dispatcher.js";
import { createAnalyticsRouter } from "./routes/analytics.js";
import { createAuthRouter } from "./routes/auth.js";
import { createEventsRouter, type CreateEventsRouterOptions } from "./routes/events.js";
import { createJobsRouter } from "./routes/jobs.js";
import { createMetricsRouter } from "./routes/metrics.js";
import { createSchedulesRouter } from "./routes/schedules.js";
import { createSystemRouter } from "./routes/system.js";
import { createWorkflowsRouter } from "./routes/workflows.js";
import { HttpError } from "./utils/serializers.js";

export type MongoProbeStatus = "up" | "down" | "unconfigured";
export type RedisProbeStatus = "up" | "down" | "unconfigured" | "disabled";

export interface ReadinessProbes {
  checkMongo: () => Promise<MongoProbeStatus>;
  checkRedis: () => Promise<RedisProbeStatus>;
}

export interface BuildAppOptions {
  config: ApiConfig;
  logger?: Logger;
  dispatcher?: JobDispatcher;
  probes?: ReadinessProbes;
  eventStreamOptions?: CreateEventsRouterOptions;
}

export interface BuiltExpressApp {
  app: Express;
  dispatcher: JobDispatcher;
  closeStreams: () => void;
}

/**
 * Build and configure the Express application without binding a network port.
 */
export function buildApp(options: BuildAppOptions): BuiltExpressApp {
  const logger =
    options.logger ??
    createLogger({
      service: "taskforge-api",
      level: options.config.LOG_LEVEL,
      nodeEnv: options.config.NODE_ENV,
    });

  const dispatcher =
    options.dispatcher ??
    (options.config.QUEUE_DRIVER === "bullmq"
      ? createBullMQDispatcher(options.config)
      : createMongoDispatcher());

  const probes: ReadinessProbes = options.probes ?? {
    checkMongo: async () => ((await pingMongo()) ? "up" : "down"),
    checkRedis: async () => dispatcher.ping(),
  };

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  const metricsCounter = { httpRequestsTotal: 0, httpRequests5xx: 0 };
  const activeStreams = new Set<Response>();

  app.use((req: Request, res: Response, next: NextFunction) => {
    metricsCounter.httpRequestsTotal += 1;
    res.on("finish", () => {
      if (res.statusCode >= 500) {
        metricsCounter.httpRequests5xx += 1;
      }
    });
    const incoming = req.headers["x-request-id"];
    const requestId =
      typeof incoming === "string" && incoming.trim().length > 0 ? incoming.trim() : randomUUID();
    const trace = resolveTraceContext(req.headers["traceparent"]);

    const authReq = req as AuthenticatedRequest;
    authReq.id = requestId;
    authReq.traceId = trace.traceId;
    res.setHeader("x-request-id", requestId);
    res.setHeader("x-trace-id", trace.traceId);
    res.setHeader("traceparent", trace.traceparent);
    next();
  });

  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req as unknown as { id?: string }).id ?? randomUUID(),
    }),
  );

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    if (req.secure) {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    next();
  });

  app.use(
    cors({
      origin: parseCorsOrigins(options.config.CORS_ORIGIN),
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "x-api-key", "x-request-id", "x-correlation-id", "traceparent", "last-event-id"],
    }),
  );

  app.use(express.json({ limit: "1mb" }));
  app.use(attachAuthMiddleware(options.config));
  app.use("/api/v1", createRateLimitMiddleware(options.config));

  app.get("/health", (_req, res) => {
    const body: HealthResponse = {
      status: "ok",
      service: "taskforge-api",
      version: "0.2.0",
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    };
    res.json(body);
  });

  app.get("/ready", async (_req, res) => {
    const [mongodb, redis] = await Promise.all([probes.checkMongo(), probes.checkRedis()]);
    const redisOk =
      options.config.QUEUE_DRIVER === "mongo" ? redis === "disabled" || redis === "up" : redis === "up";
    const isReady = mongodb === "up" && redisOk;

    const body: ReadinessResponse = {
      status: isReady ? "ready" : "not_ready",
      checks: { mongodb, redis },
      queueDriver: options.config.QUEUE_DRIVER,
      timestamp: new Date().toISOString(),
    };
    res.status(isReady ? 200 : 503).json(body);
  });

  const infoMiddleware =
    options.config.NODE_ENV === "production"
      ? [enforceIfAuthRequired(options.config, ["ADMIN", "DEVELOPER", "VIEWER"])]
      : [];

  app.get("/api/v1/info", ...infoMiddleware, (_req, res) => {
    res.json({
      name: "TaskForge API",
      version: "0.2.0",
      stack: "MERN (MongoDB, Express, React, Node.js) + TypeScript",
      queueDriver: options.config.QUEUE_DRIVER,
      tagline: "TaskForge — Reliable Background Jobs. Intelligent Workflow Orchestration.",
      capabilities: {
        jobTypes: JOB_TYPES,
        jobStatuses: JOB_STATUSES,
        queues: Object.values(QUEUE_NAMES),
      },
    });
  });

  if (options.config.METRICS_PUBLIC) {
    app.use("/metrics", createMetricsRouter(metricsCounter));
  } else {
    app.use(
      "/metrics",
      enforceIfAuthRequired(options.config, ["ADMIN", "DEVELOPER"]),
      createMetricsRouter(metricsCounter),
    );
  }
  app.use("/api/v1", createAuthRouter(options.config));

  app.use(
    "/api/v1/jobs",
    (req, res, next) => {
      const allowed = req.method === "GET" ? (["ADMIN", "DEVELOPER", "VIEWER"] as const) : (["ADMIN", "DEVELOPER"] as const);
      return enforceIfAuthRequired(options.config, allowed)(req, res, next);
    },
    createJobsRouter({
      dispatcher,
      queueDriver: options.config.QUEUE_DRIVER,
    }),
  );
  app.use(
    "/api/v1/schedules",
    enforceIfAuthRequired(options.config, ["ADMIN", "DEVELOPER"]),
    createSchedulesRouter(),
  );
  app.use(
    "/api/v1/workflows",
    enforceIfAuthRequired(options.config, ["ADMIN", "DEVELOPER"]),
    createWorkflowsRouter({
      dispatcher,
      queueDriver: options.config.QUEUE_DRIVER,
    }),
  );
  app.use(
    "/api/v1/events",
    enforceIfAuthRequired(options.config, ["ADMIN", "DEVELOPER", "VIEWER"]),
    createEventsRouter({
      ...options.eventStreamOptions,
      activeStreams: options.eventStreamOptions?.activeStreams ?? activeStreams,
    }),
  );
  app.use(
    "/api/v1/analytics",
    enforceIfAuthRequired(options.config, ["ADMIN", "DEVELOPER", "VIEWER"]),
    createAnalyticsRouter(),
  );
  app.use(
    "/api/v1",
    enforceIfAuthRequired(options.config, ["ADMIN", "DEVELOPER", "VIEWER"]),
    createSystemRouter(),
  );

  app.use((req, res) => {
    const requestId = (req as Request & { id?: string }).id;
    const body: ApiErrorResponse = {
      error: {
        code: "NOT_FOUND",
        message: `Route ${req.method} ${req.originalUrl} not found`,
        requestId,
      },
    };
    res.status(404).json(body);
  });

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const requestId = (req as Request & { id?: string }).id;

    if (err instanceof ZodError) {
      const body: ApiErrorResponse = {
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed",
          requestId,
          details: err.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
      };
      return res.status(400).json(body);
    }

    if (err instanceof HttpError) {
      const body: ApiErrorResponse = {
        error: {
          code: err.code,
          message: err.message,
          requestId,
        },
      };
      return res.status(err.statusCode).json(body);
    }

    const statusCode =
      typeof (err as { status?: unknown }).status === "number"
        ? (err as { status: number }).status
        : 500;

    if (statusCode >= 500) {
      logger.error({ err, requestId }, "Unhandled Express API error");
    }

    const body: ApiErrorResponse = {
      error: {
        code: statusCode >= 500 ? "INTERNAL_SERVER_ERROR" : "REQUEST_ERROR",
        message:
          statusCode >= 500
            ? "An unexpected internal error occurred"
            : err instanceof Error
              ? err.message
              : "Request failed",
        requestId,
      },
    };
    return res.status(statusCode).json(body);
  });

  return {
    app,
    dispatcher,
    closeStreams: () => {
      for (const stream of activeStreams) {
        if (!stream.writableEnded) {
          stream.end();
        }
      }
      activeStreams.clear();
    },
  };
}
