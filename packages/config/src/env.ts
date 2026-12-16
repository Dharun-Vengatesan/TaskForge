import os from "node:os";
import { z } from "zod";

export const DEV_DEFAULT_JWT_SECRET = "dev-only-change-me-32-chars-minimum-secret";
export const DEV_DEFAULT_API_KEY_PEPPER = "dev-only-change-me-pepper";
const LOCALHOST_MONGO_RE = /^mongodb(\+srv)?:\/\/([^@]+@)?(localhost|127\.0\.0\.1|\[::1\])([:/,]|$)/i;

const nodeEnvSchema = z.enum(["development", "test", "production"]).default("development");
const logLevelSchema = z
  .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
  .default("info");
const queueDriverSchema = z.enum(["mongo", "bullmq"]).default("mongo");
const optionalBooleanStringSchema = z
  .enum(["true", "false"])
  .optional();

export const apiEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema,
  LOG_LEVEL: logLevelSchema,
  API_HOST: z.string().min(1).default("0.0.0.0"),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  CORS_ORIGIN: z.string().min(1).default("http://localhost:5173"),
  API_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
  API_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
  AUTH_REQUIRED: optionalBooleanStringSchema,
  ALLOW_PUBLIC_REGISTRATION: optionalBooleanStringSchema,
  METRICS_PUBLIC: optionalBooleanStringSchema,
  JWT_SECRET: z.string().min(16).default(DEV_DEFAULT_JWT_SECRET),
  API_KEY_PEPPER: z.string().min(8).default(DEV_DEFAULT_API_KEY_PEPPER),
  MONGODB_URI: z.string().min(1).default("mongodb://127.0.0.1:27017/taskforge"),
  QUEUE_DRIVER: queueDriverSchema,
  REDIS_URL: z.string().optional().default(""),
  REDIS_TLS: optionalBooleanStringSchema.transform((v) => v === "true"),
  REDIS_HOST: z.string().min(1).default("127.0.0.1"),
  REDIS_PORT: z.coerce.number().int().min(1).max(65535).default(6379),
  REDIS_PASSWORD: z.string().optional().default(""),
}).transform((data) => {
  const isProd = data.NODE_ENV === "production";
  return {
    ...data,
    AUTH_REQUIRED: data.AUTH_REQUIRED ? data.AUTH_REQUIRED === "true" : isProd,
    ALLOW_PUBLIC_REGISTRATION: data.ALLOW_PUBLIC_REGISTRATION
      ? data.ALLOW_PUBLIC_REGISTRATION === "true"
      : !isProd,
    METRICS_PUBLIC: data.METRICS_PUBLIC ? data.METRICS_PUBLIC === "true" : !isProd,
  };
});

export const workerEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema,
  LOG_LEVEL: logLevelSchema,
  WORKER_ID: z.string().min(1).optional(),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(5),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().min(100).max(30000).default(500),
  WORKER_HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(1000).max(60000).default(5000),
  WORKER_SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(15000),
  WORKER_HEALTH_PORT: z.coerce.number().int().min(0).max(65535).default(0),
  MONGODB_URI: z.string().min(1).default("mongodb://127.0.0.1:27017/taskforge"),
  QUEUE_DRIVER: queueDriverSchema,
  REDIS_URL: z.string().optional().default(""),
  REDIS_TLS: optionalBooleanStringSchema.transform((v) => v === "true"),
  REDIS_HOST: z.string().min(1).default("127.0.0.1"),
  REDIS_PORT: z.coerce.number().int().min(1).max(65535).default(6379),
  REDIS_PASSWORD: z.string().optional().default(""),
}).transform((data) => {
  const isProd = data.NODE_ENV === "production";
  return {
    ...data,
    WORKER_ID: data.WORKER_ID ?? (isProd ? `worker-${os.hostname()}-${process.pid}` : "worker-local-1"),
  };
});

export type ApiConfig = z.infer<typeof apiEnvSchema>;
export type WorkerConfig = z.infer<typeof workerEnvSchema>;
export type QueueDriver = z.infer<typeof queueDriverSchema>;

export interface RedisConnectionOptions {
  host: string;
  port: number;
  username?: string;
  password?: string;
  tls?: Record<string, never>;
  maxRetriesPerRequest: null;
  lazyConnect?: boolean;
}

/**
 * Parse Redis URL (supporting redis:// and rediss://) or discrete host/port/TLS settings.
 */
export function buildRedisConnectionOptions(
  config: Pick<
    ApiConfig,
    "REDIS_URL" | "REDIS_TLS" | "REDIS_HOST" | "REDIS_PORT" | "REDIS_PASSWORD"
  >,
  extra: { lazyConnect?: boolean } = {},
): RedisConnectionOptions {
  if (config.REDIS_URL && config.REDIS_URL.trim().length > 0) {
    const parsedUrl = new URL(config.REDIS_URL.trim());
    const useTls = parsedUrl.protocol === "rediss:" || config.REDIS_TLS;
    const port = parsedUrl.port ? Number(parsedUrl.port) : 6379;
    return {
      host: parsedUrl.hostname || config.REDIS_HOST,
      port: Number.isFinite(port) ? port : 6379,
      ...(parsedUrl.username ? { username: decodeURIComponent(parsedUrl.username) } : {}),
      ...(parsedUrl.password
        ? { password: decodeURIComponent(parsedUrl.password) }
        : config.REDIS_PASSWORD
          ? { password: config.REDIS_PASSWORD }
          : {}),
      ...(useTls ? { tls: {} } : {}),
      maxRetriesPerRequest: null,
      ...extra,
    };
  }

  return {
    host: config.REDIS_HOST,
    port: config.REDIS_PORT,
    ...(config.REDIS_PASSWORD ? { password: config.REDIS_PASSWORD } : {}),
    ...(config.REDIS_TLS ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
    ...extra,
  };
}

/**
 * Parse single or comma-separated CORS origins for Express CORS middleware.
 */
export function parseCorsOrigins(corsOrigin: string): string | string[] {
  const parts = corsOrigin
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (parts.length <= 1) {
    return parts[0] ?? "http://localhost:5173";
  }
  return parts;
}

function validateProductionMongoUri(mongoUri: string): string | null {
  if (LOCALHOST_MONGO_RE.test(mongoUri)) {
    return "MONGODB_URI must not point to localhost/127.0.0.1 in production";
  }
  return null;
}

/**
 * Parse and validate API environment variables with Zod and production fail-fast checks.
 */
export function loadApiConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const normalizedEnv: NodeJS.ProcessEnv = {
    ...env,
    ...(env["API_PORT"] === undefined && env["PORT"] !== undefined ? { API_PORT: env["PORT"] } : {}),
  };

  const parsed = apiEnvSchema.safeParse(normalizedEnv);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid API configuration: ${details}`);
  }

  const config = parsed.data;
  if (config.NODE_ENV === "production") {
    const errors: string[] = [];
    if (!config.AUTH_REQUIRED) {
      errors.push("AUTH_REQUIRED must be true in production");
    }
    if (config.JWT_SECRET === DEV_DEFAULT_JWT_SECRET || config.JWT_SECRET.length < 32) {
      errors.push("JWT_SECRET must be a strong non-default secret (>= 32 chars) in production");
    }
    if (config.API_KEY_PEPPER === DEV_DEFAULT_API_KEY_PEPPER || config.API_KEY_PEPPER.length < 16) {
      errors.push("API_KEY_PEPPER must be a strong non-default secret (>= 16 chars) in production");
    }
    const mongoErr = validateProductionMongoUri(config.MONGODB_URI);
    if (mongoErr) {
      errors.push(mongoErr);
    }
    if (config.CORS_ORIGIN.trim() === "*") {
      errors.push("CORS_ORIGIN must not be wildcard '*' in production");
    }
    if (errors.length > 0) {
      throw new Error(`Invalid production API configuration: ${errors.join("; ")}`);
    }
  }

  return config;
}

/**
 * Parse and validate Worker environment variables with Zod and production fail-fast checks.
 */
export function loadWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const parsed = workerEnvSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid Worker configuration: ${details}`);
  }

  const config = parsed.data;
  if (config.NODE_ENV === "production") {
    const mongoErr = validateProductionMongoUri(config.MONGODB_URI);
    if (mongoErr) {
      throw new Error(`Invalid production Worker configuration: ${mongoErr}`);
    }
  }

  return config;
}
