import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger } from "@taskforge/config";
import {
  connectMongo,
  disconnectMongo,
  JobAttemptModel,
  JobEventModel,
  JobModel,
  ScheduleModel,
} from "@taskforge/db";
import { executeClaimedJob } from "../src/executor.js";
import { createDefaultHandlerRegistry } from "../src/handlers/builtInHandlers.js";
import {
  publishPendingOutboxJobsOnce,
  recoverStaleJobsOnce,
  tickSchedulesOnce,
} from "../src/scheduler.js";

const TEST_URI =
  process.env["MONGODB_URI"] ?? "mongodb://127.0.0.1:27017/taskforge_reliability_test";

describe("Reliability Engine & Repeatable Scheduler", () => {
  const logger = createLogger({ service: "worker-reliability-test", level: "silent" });
  const registry = createDefaultHandlerRegistry();

  beforeAll(async () => {
    await connectMongo(TEST_URI);
    await Promise.all([JobModel.syncIndexes(), JobAttemptModel.syncIndexes(), ScheduleModel.syncIndexes()]);
  });

  beforeEach(async () => {
    await Promise.all([
      JobModel.deleteMany({}),
      JobAttemptModel.deleteMany({}),
      JobEventModel.deleteMany({}),
      ScheduleModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await Promise.all([
      JobModel.deleteMany({}),
      JobAttemptModel.deleteMany({}),
      JobEventModel.deleteMany({}),
      ScheduleModel.deleteMany({}),
    ]);
    await disconnectMongo();
  });

  it("enforces job timeoutMs and schedules backoff retry using job backoffBaseMs", async () => {
    const job = await JobModel.create({
      name: "Timeout Test Email",
      type: "email.send",
      queue: "taskforge-default",
      payload: { simulateDelayMs: 5000 },
      status: "RUNNING",
      attemptCount: 1,
      maxAttempts: 2,
      backoffBaseMs: 250,
      backoffMaxMs: 2000,
      timeoutMs: 1000,
      correlationId: `timeout-${Date.now()}`,
    });

    const outcome = await executeClaimedJob({
      job,
      workerId: "worker-rel-1",
      registry,
      logger,
    });

    expect(outcome).toBe("RETRYING");
    const updated = await JobModel.findById(job._id);
    expect(updated?.status).toBe("RETRYING");
    expect(updated?.error?.message).toContain("timed out");
  });

  it("protects against duplicate delivery of the same attemptNumber", async () => {
    const job = await JobModel.create({
      name: "Duplicate Delivery Guard",
      type: "data.process",
      queue: "taskforge-default",
      payload: { items: [5, 10] },
      status: "RUNNING",
      attemptCount: 1,
      maxAttempts: 3,
      correlationId: `dup-${Date.now()}`,
    });

    const first = await executeClaimedJob({
      job,
      workerId: "worker-rel-a",
      registry,
      logger,
    });
    const second = await executeClaimedJob({
      job,
      workerId: "worker-rel-b",
      registry,
      logger,
    });

    expect(first).toBe("COMPLETED");
    expect(second).toBe("SKIPPED_DUPLICATE");
    expect(await JobAttemptModel.countDocuments({ jobId: job._id })).toBe(1);
  });

  it("recovers stale RUNNING job leases after worker crash", async () => {
    const expired = new Date(Date.now() - 10_000);
    const crashedJob = await JobModel.create({
      name: "Crashed Worker Job",
      type: "report.generate",
      queue: "taskforge-reports",
      status: "RUNNING",
      attemptCount: 1,
      maxAttempts: 3,
      backoffBaseMs: 500,
      lockedBy: "dead-worker-99",
      lockedUntil: expired,
      correlationId: `stale-${Date.now()}`,
    });

    const recoveredCount = await recoverStaleJobsOnce("recovery-worker-1", logger);
    expect(recoveredCount).toBe(1);

    const updated = await JobModel.findById(crashedJob._id);
    expect(updated?.status).toBe("RETRYING");
    expect(updated?.lockedBy).toBeNull();
  });

  it("triggers due repeatable schedules idempotently and advances nextRunAt", async () => {
    const dueTime = new Date(Date.now() - 5_000);
    const schedule = await ScheduleModel.create({
      name: "Every Minute Report",
      jobName: "Scheduled Report",
      type: "report.generate",
      queue: "taskforge-reports",
      payload: { format: "csv" },
      intervalMs: 60_000,
      timezone: "UTC",
      isActive: true,
      nextRunAt: dueTime,
    });

    const triggered = await tickSchedulesOnce("scheduler-worker-1", logger);
    expect(triggered).toBe(1);

    const updatedSchedule = await ScheduleModel.findById(schedule._id);
    expect(updatedSchedule?.lastJobId).toBeTruthy();
    expect(updatedSchedule?.nextRunAt.getTime()).toBeGreaterThan(Date.now());

    const spawnedJob = await JobModel.findById(updatedSchedule!.lastJobId);
    expect(spawnedJob?.status).toBe("QUEUED");
    expect(spawnedJob?.idempotencyKey).toBe(
      `schedule:${schedule._id.toString()}:${dueTime.getTime()}`,
    );
  });

  it("publishes aged PENDING outbox jobs in BullMQ mode and marks them PUBLISHED", async () => {
    const staleDate = new Date(Date.now() - 5_000);
    const outboxJob = await JobModel.create({
      name: "Outbox Orphan Job",
      type: "data.process",
      queue: "taskforge-default",
      payload: { items: [1, 2] },
      status: "QUEUED",
      outboxStatus: "PENDING",
      correlationId: `outbox-${Date.now()}`,
      nextRunAt: staleDate,
    });
    await JobModel.collection.updateOne(
      { _id: outboxJob._id },
      { $set: { updatedAt: staleDate, createdAt: staleDate } },
    );

    const dispatched: string[] = [];
    const count = await publishPendingOutboxJobsOnce(logger, async (job) => {
      dispatched.push(job.id);
    });

    expect(count).toBe(1);
    expect(dispatched).toEqual([outboxJob._id.toString()]);

    const refreshed = await JobModel.findById(outboxJob._id);
    expect(refreshed?.outboxStatus).toBe("PUBLISHED");
  });
});
