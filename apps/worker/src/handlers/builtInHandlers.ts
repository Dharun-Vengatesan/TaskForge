import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { HandlerRegistry, type JobExecutionContext } from "./registry.js";

function checkSimulatedFailure(
  payload: Record<string, unknown>,
  context: JobExecutionContext,
): void {
  if (payload["simulateError"] === true) {
    throw new Error(
      typeof payload["errorMessage"] === "string"
        ? payload["errorMessage"]
        : "Simulated handler failure",
    );
  }
  const failUntilAttempt = payload["failUntilAttempt"];
  if (typeof failUntilAttempt === "number" && context.attempt <= failUntilAttempt) {
    throw new Error(
      `Simulated transient failure on attempt ${context.attempt} (recovers after ${failUntilAttempt})`,
    );
  }
}

async function emailSendHandler(
  payload: Record<string, unknown>,
  context: JobExecutionContext,
): Promise<Record<string, unknown>> {
  checkSimulatedFailure(payload, context);
  const customDelay =
    typeof payload["simulateDelayMs"] === "number" && payload["simulateDelayMs"] > 0
      ? payload["simulateDelayMs"]
      : 60;
  const to = typeof payload["to"] === "string" ? payload["to"] : "recipient@example.com";
  const subject = typeof payload["subject"] === "string" ? payload["subject"] : "TaskForge Notification";
  await sleep(customDelay, undefined, { signal: context.signal });

  const messageId = `msg_${createHash("sha256").update(`${context.jobId}:${to}`).digest("hex").slice(0, 12)}`;
  return {
    delivered: true,
    recipient: to,
    subject,
    messageId,
    deliveredAt: new Date().toISOString(),
  };
}

async function reportGenerateHandler(
  payload: Record<string, unknown>,
  context: JobExecutionContext,
): Promise<Record<string, unknown>> {
  checkSimulatedFailure(payload, context);
  const format = typeof payload["format"] === "string" ? payload["format"] : "csv";
  const rowCount = typeof payload["rows"] === "number" && payload["rows"] > 0 ? Math.min(payload["rows"], 50000) : 250;
  await sleep(90, undefined, { signal: context.signal });

  const checksum = createHash("sha256")
    .update(`${context.jobId}:${format}:${rowCount}`)
    .digest("hex")
    .slice(0, 16);

  return {
    reportFormat: format,
    rowsProcessed: rowCount,
    bytesGenerated: rowCount * 64,
    checksum,
    generatedAt: new Date().toISOString(),
  };
}

async function dataProcessHandler(
  payload: Record<string, unknown>,
  context: JobExecutionContext,
): Promise<Record<string, unknown>> {
  checkSimulatedFailure(payload, context);
  const rawItems = Array.isArray(payload["items"]) ? payload["items"] : [10, 20, 30, 40];
  await sleep(50, undefined, { signal: context.signal });

  const numericValues = rawItems.filter((item): item is number => typeof item === "number");
  const sum = numericValues.reduce((acc, val) => acc + val, 0);
  const avg = numericValues.length > 0 ? Number((sum / numericValues.length).toFixed(2)) : 0;

  return {
    totalItems: rawItems.length,
    numericCount: numericValues.length,
    sum,
    average: avg,
    processedAt: new Date().toISOString(),
  };
}

async function imageProcessHandler(
  payload: Record<string, unknown>,
  context: JobExecutionContext,
): Promise<Record<string, unknown>> {
  checkSimulatedFailure(payload, context);
  const source = typeof payload["sourceUrl"] === "string" ? payload["sourceUrl"] : "upload/sample.png";
  const width = typeof payload["width"] === "number" ? payload["width"] : 1280;
  const height = typeof payload["height"] === "number" ? payload["height"] : 720;
  await sleep(80, undefined, { signal: context.signal });

  return {
    source,
    dimensions: { width, height },
    variants: ["thumb-256", "medium-800"],
    format: "webp",
    completedAt: new Date().toISOString(),
  };
}

async function notificationScheduleHandler(
  payload: Record<string, unknown>,
  context: JobExecutionContext,
): Promise<Record<string, unknown>> {
  checkSimulatedFailure(payload, context);
  const channel = typeof payload["channel"] === "string" ? payload["channel"] : "webhook";
  const target = typeof payload["target"] === "string" ? payload["target"] : "default-channel";
  await sleep(45, undefined, { signal: context.signal });

  return {
    dispatched: true,
    channel,
    target,
    dispatchedAt: new Date().toISOString(),
  };
}

/**
 * Create a HandlerRegistry pre-loaded with all 5 TaskForge demonstration handlers.
 */
export function createDefaultHandlerRegistry(): HandlerRegistry {
  const registry = new HandlerRegistry();
  registry.register("email.send", emailSendHandler);
  registry.register("report.generate", reportGenerateHandler);
  registry.register("data.process", dataProcessHandler);
  registry.register("image.process", imageProcessHandler);
  registry.register("notification.schedule", notificationScheduleHandler);
  return registry;
}
