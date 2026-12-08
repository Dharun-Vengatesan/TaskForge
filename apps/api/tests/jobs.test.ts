import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadApiConfig } from "@taskforge/config";
import { connectMongo, disconnectMongo, JobAttemptModel, JobEventModel, JobModel } from "@taskforge/db";
import { buildApp } from "../src/app.js";

const TEST_URI = process.env["MONGODB_URI"] ?? "mongodb://127.0.0.1:27017/taskforge_api_test";

describe("TaskForge Jobs REST API (Express + MongoDB)", () => {
  const config = loadApiConfig({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MONGODB_URI: TEST_URI,
    QUEUE_DRIVER: "mongo",
  });
  const { app } = buildApp({ config });

  beforeAll(async () => {
    await connectMongo(TEST_URI);
    await JobModel.syncIndexes();
  });

  beforeEach(async () => {
    await Promise.all([
      JobModel.deleteMany({}),
      JobAttemptModel.deleteMany({}),
      JobEventModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await Promise.all([
      JobModel.deleteMany({}),
      JobAttemptModel.deleteMany({}),
      JobEventModel.deleteMany({}),
    ]);
    await disconnectMongo();
  });

  it("creates, deduplicates by idempotencyKey, lists, and fetches job details", async () => {
    const idemKey = `idem-${Date.now()}`;
    const createRes = await request(app)
      .post("/api/v1/jobs")
      .send({
        name: "Welcome Email",
        type: "email.send",
        payload: { to: "alice@example.com", subject: "Welcome" },
        idempotencyKey: idemKey,
        priority: 8,
      });

    expect(createRes.statusCode).toBe(201);
    expect(createRes.body.deduplicated).toBe(false);
    expect(createRes.body.job.status).toBe("QUEUED");
    const jobId = createRes.body.job.id as string;

    // Idempotent duplicate request returns existing job with 200
    const dupRes = await request(app)
      .post("/api/v1/jobs")
      .send({
        name: "Welcome Email",
        type: "email.send",
        payload: { to: "alice@example.com", subject: "Welcome" },
        idempotencyKey: idemKey,
      });

    expect(dupRes.statusCode).toBe(200);
    expect(dupRes.body.deduplicated).toBe(true);
    expect(dupRes.body.job.id).toBe(jobId);

    const listRes = await request(app).get("/api/v1/jobs?status=QUEUED&search=Welcome");
    expect(listRes.statusCode).toBe(200);
    expect(listRes.body.items).toHaveLength(1);
    expect(listRes.body.pagination.total).toBe(1);

    const detailRes = await request(app).get(`/api/v1/jobs/${jobId}`);
    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.body.job.id).toBe(jobId);
    expect(detailRes.body.events.length).toBeGreaterThanOrEqual(1);
  });

  it("rejects invalid job input with 400 VALIDATION_ERROR", async () => {
    const res = await request(app)
      .post("/api/v1/jobs")
      .send({ name: "", type: "invalid.type" });

    expect(res.statusCode).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("enforces state transitions on cancel and retry", async () => {
    const createRes = await request(app)
      .post("/api/v1/jobs")
      .send({ name: "Report Job", type: "report.generate" });

    const jobId = createRes.body.job.id as string;

    // Cannot retry a QUEUED job
    const badRetry = await request(app).post(`/api/v1/jobs/${jobId}/retry`);
    expect(badRetry.statusCode).toBe(409);
    expect(badRetry.body.error.code).toBe("INVALID_STATE_TRANSITION");

    // Cancel QUEUED job -> CANCELLED
    const cancelRes = await request(app).post(`/api/v1/jobs/${jobId}/cancel`);
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.body.job.status).toBe("CANCELLED");

    // Cannot cancel again
    const badCancel = await request(app).post(`/api/v1/jobs/${jobId}/cancel`);
    expect(badCancel.statusCode).toBe(409);

    // Simulate a FAILED job and retry it
    const failedJob = await JobModel.create({
      name: "Failed Data Job",
      type: "data.process",
      queue: "taskforge-default",
      status: "FAILED",
      attemptCount: 3,
      maxAttempts: 3,
      correlationId: `corr-${Date.now()}`,
      error: { message: "Simulated transient error" },
    });

    const retryRes = await request(app).post(`/api/v1/jobs/${failedJob._id.toString()}/retry`);
    expect(retryRes.statusCode).toBe(200);
    expect(retryRes.body.job.status).toBe("QUEUED");
    expect(retryRes.body.job.error).toBeNull();
  });

  it("returns live aggregated metrics and queue summaries", async () => {
    await JobModel.create([
      {
        name: "Done Job",
        type: "email.send",
        queue: "taskforge-default",
        status: "COMPLETED",
        durationMs: 120,
        correlationId: "corr-1",
      },
      {
        name: "Err Job",
        type: "report.generate",
        queue: "taskforge-reports",
        status: "FAILED",
        durationMs: 80,
        correlationId: "corr-2",
      },
    ]);

    const metricsRes = await request(app).get("/api/v1/metrics/summary");
    expect(metricsRes.statusCode).toBe(200);
    expect(metricsRes.body).toMatchObject({
      totalJobs: 2,
      completedJobs: 1,
      failedJobs: 1,
      successRate: 50,
      avgDurationMs: 100,
    });

    const queuesRes = await request(app).get("/api/v1/queues");
    expect(queuesRes.statusCode).toBe(200);
    expect(queuesRes.body.items.length).toBeGreaterThanOrEqual(4);
  });
});
