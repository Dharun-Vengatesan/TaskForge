import pino, { type Logger, type LoggerOptions } from "pino";

export type { Logger };

export interface CreateLoggerOptions {
  service: string;
  level?: string;
  nodeEnv?: string;
}

const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers['x-api-key']",
  "password",
  "passwordHash",
  "apiKey",
  "secret",
  "token",
  "*.password",
  "*.apiKey",
  "*.token",
  "*.secret",
];

/**
 * Create a structured Pino logger with sensitive-field redaction.
 */
export function createLogger(options: CreateLoggerOptions): Logger {
  const level = options.level ?? (options.nodeEnv === "test" ? "silent" : "info");
  const loggerOptions: LoggerOptions = {
    level,
    base: { service: options.service },
    redact: {
      paths: REDACT_PATHS,
      censor: "[REDACTED]",
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  };

  return pino(loggerOptions);
}
