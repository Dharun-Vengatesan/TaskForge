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
import { HandlerRegistry } from "../src/handlers/registry.js";
import { createWorkerRuntime } from "../src/worker.js";

const TEST_URI =
  process.env["MONGODB_URI"] ?? "mongodb://127.0.0.1:27017/taskforge_restart_test";

describe("Worker Reliability: Graceful Shutdown & Restart Recovery", () => {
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

  it("drains in-flight jobs during graceful shutdown before marking worker OFFLINE", async () => {
    const registry = new HandlerRegistry();
    registry.register("data.process", async () => {
      await new Promise((r) => setTimeout(r, 200));
      return { drained: true };
    });

    const job = await JobModel.create({
      name: "In-Flight Drain Job",
      type: "data.process",
      queue: "taskforge-default",
      status: "QUEUED",
      correlationId: `drain-${Date.now()}`,
    });

    const runtime = createWorkerRuntime({
      config: loadWorkerConfig({
        NODE_ENV: "test",
        LOG_LEVEL: "silent",
        WORKER_ID: "worker-drain-1",
        WORKER_POLL_INTERVAL_MS: "100",
        MONGODB_URI: TEST_URI,
      }),
      registry,
    });

    await runtime.start();
    await new Promise((r) => setTimeout(r, 80));
    // Stop while job is still running; graceful stop must await completion
    await runtime.stop("SIGTERM");

    const updatedJob = await JobModel.findById(job._id);
    expect(updatedJob?.status).toBe("COMPLETED");
    expect(updatedJob?.result).toEqual({ drained: true });

    const workerDoc = await WorkerModel.findOne({ workerId: "worker-drain-1" });
    expect(workerDoc?.status).toBe("OFFLINE");
  });

  it("recovers orphaned work when a worker restarts after an ungraceful crash", async () => {
    // Simulate a crashed worker leaving a RUNNING job with an expired lease
    const orphanedJob = await JobModel.create({
      name: "Orphaned Job After Crash",
      type: "email.send",
      queue: "taskforge-default",
      payload: { to: "recover@example.com" },
      status: "RUNNING",
      attemptCount: 1,
      maxAttempts: 3,
      backoffBaseMs: 100,
      lockedBy: "crashed-worker-old",
      lockedUntil: new Date(Date.now() - 5000),
      correlationId: `crash-${Date.now()}`,
    });

    const restartedWorker = createWorkerRuntime({
      config: loadWorkerConfig({
        NODE_ENV: "test",
        LOG_LEVEL: "silent",
        WORKER_ID: "worker-restarted-2",
        WORKER_POLL_INTERVAL_MS: "100",
        MONGODB_URI: TEST_URI,
      }),
    });

    await restartedWorker.start();
    const deadline = Date.now() + 4000;
    let finalJob = await JobModel.findById(orphanedJob._id);
    while (Date.now() < deadline && finalJob?.status !== "COMPLETED") {
      await new Promise((r) => setTimeout(r, 120));
      finalJob = await JobModel.findById(orphanedJob._id);
    }
    await restartedWorker.stop("test");

    expect(finalJob?.status).toBe("COMPLETED");
    expect(finalJob?.attemptCount).toBe(2);
  });
});
