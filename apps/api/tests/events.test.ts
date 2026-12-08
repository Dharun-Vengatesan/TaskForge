import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadApiConfig } from "@taskforge/config";
import {
  connectMongo,
  disconnectMongo,
  JobEventModel,
  JobModel,
  WorkerModel,
} from "@taskforge/db";
import { buildApp } from "../src/app.js";

const TEST_URI = process.env["MONGODB_URI"] ?? "mongodb://127.0.0.1:27017/taskforge_events_test";

describe("SSE Events, Execution History & Analytics API", () => {
  const config = loadApiConfig({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MONGODB_URI: TEST_URI,
    QUEUE_DRIVER: "mongo",
  });

  beforeAll(async () => {
    await connectMongo(TEST_URI);
  });

  beforeEach(async () => {
    await Promise.all([
      JobModel.deleteMany({}),
      JobEventModel.deleteMany({}),
      WorkerModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await Promise.all([
      JobModel.deleteMany({}),
      JobEventModel.deleteMany({}),
      WorkerModel.deleteMany({}),
    ]);
    await disconnectMongo();
  });

  it("returns paginated execution history with eventType filter", async () => {
    await JobEventModel.create([
      {
        eventType: "JOB_QUEUED",
        status: "QUEUED",
        message: "Queued job 1",
        metadata: {},
      },
      {
        eventType: "JOB_COMPLETED",
        status: "COMPLETED",
        message: "Completed job 1",
        metadata: {},
      },
    ]);

    const { app } = buildApp({ config });
    const allRes = await request(app).get("/api/v1/events/history");
    expect(allRes.statusCode).toBe(200);
    expect(allRes.body.items).toHaveLength(2);

    const filteredRes = await request(app).get("/api/v1/events/history?eventType=JOB_COMPLETED");
    expect(filteredRes.statusCode).toBe(200);
    expect(filteredRes.body.items).toHaveLength(1);
    expect(filteredRes.body.items[0].eventType).toBe("JOB_COMPLETED");
  });

  it("aggregates real analytics timeline, queue throughput, and worker activity", async () => {
    await JobModel.create([
      {
        name: "Analytics Done",
        type: "email.send",
        queue: "taskforge-default",
        status: "COMPLETED",
        durationMs: 140,
        correlationId: "an-1",
      },
      {
        name: "Analytics Failed",
        type: "report.generate",
        queue: "taskforge-reports",
        status: "FAILED",
        durationMs: 260,
        correlationId: "an-2",
      },
    ]);

    await WorkerModel.create({
      workerId: "worker-an-1",
      hostname: "localhost",
      pid: 1234,
      queues: ["taskforge-default"],
      concurrency: 5,
      status: "ONLINE",
      processedCount: 10,
      failedCount: 1,
      lastHeartbeatAt: new Date(),
    });

    const { app } = buildApp({ config });
    const res = await request(app).get("/api/v1/analytics?hours=12");

    expect(res.statusCode).toBe(200);
    expect(res.body.hours).toBe(12);
    expect(res.body.timeline).toHaveLength(12);
    expect(res.body.workerActivity[0]).toMatchObject({
      workerId: "worker-an-1",
      processedCount: 10,
    });
    const reportsQueue = res.body.queueThroughput.find(
      (q: { queue: string }) => q.queue === "reports",
    );
    expect(reportsQueue.failed).toBe(1);
  });

  it("streams SSE events with Last-Event-ID replay, live updates, and heartbeats", async () => {
    const firstEvent = await JobEventModel.create({
      eventType: "JOB_QUEUED",
      status: "QUEUED",
      message: "Initial event before cursor",
      metadata: {},
    });
    const missedEvent = await JobEventModel.create({
      eventType: "JOB_STARTED",
      status: "RUNNING",
      message: "Missed event after cursor",
      metadata: {},
    });

    const { app } = buildApp({
      config,
      eventStreamOptions: { pollIntervalMs: 50, heartbeatIntervalMs: 120 },
    });

    const server = app.listen(0);
    const port = (server.address() as AddressInfo).port;
    const controller = new AbortController();

    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/v1/events`, {
        headers: { "Last-Event-ID": firstEvent._id.toString() },
        signal: controller.signal,
      });

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/event-stream");

      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      // Trigger a brand-new live event while the SSE stream is open
      setTimeout(() => {
        void JobEventModel.create({
          eventType: "JOB_COMPLETED",
          status: "COMPLETED",
          message: "Live streamed completion event",
          metadata: {},
        });
      }, 80);

      const deadline = Date.now() + 3000;
      while (Date.now() < deadline) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        if (
          buffer.includes("event: connected") &&
          buffer.includes(missedEvent._id.toString()) &&
          buffer.includes("Live streamed completion event") &&
          buffer.includes("event: heartbeat")
        ) {
          break;
        }
      }

      expect(buffer).toContain("event: connected");
      expect(buffer).toContain(`id: ${missedEvent._id.toString()}`);
      expect(buffer).not.toContain("Initial event before cursor");
      expect(buffer).toContain("Live streamed completion event");
      expect(buffer).toContain("event: heartbeat");
    } finally {
      controller.abort();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
