import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadWorkerConfig } from "@taskforge/config";
import {
  connectMongo,
  disconnectMongo,
  JobAttemptModel,
  JobEventModel,
  JobModel,
  WorkerModel,
} from "@taskforge/db";
import { createDefaultHandlerRegistry } from "../src/handlers/builtInHandlers.js";
import { HandlerRegistry } from "../src/handlers/registry.js";
import { createWorkerRuntime } from "../src/worker.js";

const TEST_URI = process.env["MONGODB_URI"] ?? "mongodb://127.0.0.1:27017/taskforge_worker_test";

describe("worker runtime and real MongoDB execution", () => {
  beforeAll(async () => {
    await connectMongo(TEST_URI);
  });

  beforeEach(async () => {
    await Promise.all([
      JobModel.deleteMany({}),
      JobAttemptModel.deleteMany({}),
      JobEventModel.deleteMany({}),
      WorkerModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await Promise.all([
      JobModel.deleteMany({}),
      JobAttemptModel.deleteMany({}),
      JobEventModel.deleteMany({}),
      WorkerModel.deleteMany({}),
    ]);
    await disconnectMongo();
  });

  it("registers all 5 demonstration handlers without duplicates", () => {
    const registry = createDefaultHandlerRegistry();
    expect(registry.listRegisteredTypes()).toEqual([
      "email.send",
      "report.generate",
      "data.process",
      "image.process",
      "notification.schedule",
    ]);

    const custom = new HandlerRegistry();
    const fn = async () => ({ ok: true });
    custom.register("email.send", fn);
    expect(() => custom.register("email.send", fn)).toThrowError(/Handler already registered/);
  });

  it("claims, executes, and records attempts for queued jobs in MongoDB", async () => {
    const job = await JobModel.create({
      name: "Process Analytics Data",
      type: "data.process",
      queue: "taskforge-default",
      payload: { items: [10, 20, 30] },
      status: "QUEUED",
      correlationId: `worker-test-${Date.now()}`,
    });

    const runtime = createWorkerRuntime({
      config: loadWorkerConfig({
        NODE_ENV: "test",
        LOG_LEVEL: "silent",
        WORKER_ID: "worker-test-1",
        WORKER_POLL_INTERVAL_MS: "200",
        MONGODB_URI: TEST_URI,
      }),
    });

    await runtime.start();
    // Wait briefly for in-flight job execution
    await new Promise((r) => setTimeout(r, 250));
    await runtime.stop("test");

    const updated = await JobModel.findById(job._id);
    expect(updated?.status).toBe("COMPLETED");
    expect(updated?.result).toMatchObject({ sum: 60, average: 20 });

    const attempts = await JobAttemptModel.find({ jobId: job._id });
    expect(attempts).toHaveLength(1);
    expect(attempts[0]?.status).toBe("COMPLETED");
  });

  it("transitions failed jobs to RETRYING then FAILED when attempts exhaust", async () => {
    const job = await JobModel.create({
      name: "Always Fail Email",
      type: "email.send",
      queue: "taskforge-default",
      payload: { simulateError: true, errorMessage: "SMTP connection refused" },
      status: "QUEUED",
      maxAttempts: 2,
      correlationId: `worker-fail-${Date.now()}`,
    });

    const runtime = createWorkerRuntime({
      config: loadWorkerConfig({
        NODE_ENV: "test",
        LOG_LEVEL: "silent",
        WORKER_ID: "worker-test-2",
        WORKER_POLL_INTERVAL_MS: "10000",
        MONGODB_URI: TEST_URI,
      }),
    });

    await runtime.start();
    await new Promise((r) => setTimeout(r, 200));

    const afterAttempt1 = await JobModel.findById(job._id);
    expect(afterAttempt1?.status).toBe("RETRYING");
    expect(afterAttempt1?.attemptCount).toBe(1);

    // Move nextRunAt into the past so attempt 2 runs immediately
    await JobModel.findByIdAndUpdate(job._id, { $set: { nextRunAt: new Date(Date.now() - 100) } });
    await runtime.pollOnce();
    await new Promise((r) => setTimeout(r, 200));
    await runtime.stop("test");

    const afterAttempt2 = await JobModel.findById(job._id);
    expect(afterAttempt2?.status).toBe("FAILED");
    expect(afterAttempt2?.attemptCount).toBe(2);
    expect(afterAttempt2?.error?.message).toContain("SMTP connection refused");
  });
});
