import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadApiConfig } from "@taskforge/config";
import {
  ApiKeyModel,
  AuditLogModel,
  connectMongo,
  disconnectMongo,
  JobModel,
  UserModel,
} from "@taskforge/db";
import { buildApp } from "../src/app.js";
import { buildBullMqJobId } from "../src/queue/dispatcher.js";

const TEST_URI =
  process.env["MONGODB_URI"] ?? "mongodb://127.0.0.1:27017/taskforge_security_test";

describe("Security, RBAC, API Keys, Rate Limiting, Tracing & Prometheus Metrics", () => {
  beforeAll(async () => {
    await connectMongo(TEST_URI);
    await Promise.all([UserModel.syncIndexes(), ApiKeyModel.syncIndexes()]);
  });

  beforeEach(async () => {
    await Promise.all([
      UserModel.deleteMany({}),
      ApiKeyModel.deleteMany({}),
      AuditLogModel.deleteMany({}),
      JobModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await Promise.all([
      UserModel.deleteMany({}),
      ApiKeyModel.deleteMany({}),
      AuditLogModel.deleteMany({}),
      JobModel.deleteMany({}),
    ]);
    await disconnectMongo();
  });

  it("enforces JWT registration, login, RBAC roles, API key auth, and audit logs", async () => {
    const config = loadApiConfig({
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      MONGODB_URI: TEST_URI,
      QUEUE_DRIVER: "mongo",
      AUTH_REQUIRED: "true",
    });
    const { app } = buildApp({ config });

    // Unauthenticated call to protected jobs route returns 401
    const unauthRes = await request(app).get("/api/v1/jobs");
    expect(unauthRes.statusCode).toBe(401);

    // First user registers as ADMIN
    const adminReg = await request(app).post("/api/v1/auth/register").send({
      email: "admin@taskforge.local",
      name: "Admin User",
      password: "StrongPassword123!",
      role: "ADMIN",
    });
    expect(adminReg.statusCode).toBe(201);
    const adminToken = adminReg.body.token as string;
    expect(adminReg.body.user.role).toBe("ADMIN");

    // Second user registers as VIEWER (and cannot access ADMIN audit-logs or POST schedules)
    const viewerReg = await request(app).post("/api/v1/auth/register").send({
      email: "viewer@taskforge.local",
      name: "Viewer User",
      password: "ViewerPassword123!",
      role: "VIEWER",
    });
    expect(viewerReg.statusCode).toBe(201);
    const viewerToken = viewerReg.body.token as string;

    const viewerForbidden = await request(app)
      .get("/api/v1/audit-logs")
      .set("Authorization", `Bearer ${viewerToken}`);
    expect(viewerForbidden.statusCode).toBe(403);

    // Admin creates an API key and uses it via x-api-key header
    const keyRes = await request(app)
      .post("/api/v1/api-keys")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "CI Automation Key" });
    expect(keyRes.statusCode).toBe(201);
    const rawKey = keyRes.body.plaintextKey as string;
    const keyId = keyRes.body.apiKey.id as string;
    expect(rawKey).toMatch(/^tf_live_/);

    // Use API key to create a job with W3C traceparent correlation
    const incomingTrace = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";
    const jobRes = await request(app)
      .post("/api/v1/jobs")
      .set("x-api-key", rawKey)
      .set("traceparent", incomingTrace)
      .send({ name: "Secured Job", type: "email.send", payload: { to: "sec@example.com" } });

    expect(jobRes.statusCode).toBe(201);
    expect(jobRes.headers["x-trace-id"]).toBe("4bf92f3577b34da6a3ce929d0e0e4736");
    expect(jobRes.body.job.correlationId).toBe("4bf92f3577b34da6a3ce929d0e0e4736");

    // Revoke API key and verify subsequent calls reject with 401
    const revokeRes = await request(app)
      .delete(`/api/v1/api-keys/${keyId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(revokeRes.statusCode).toBe(204);

    const revokedAttempt = await request(app).get("/api/v1/jobs").set("x-api-key", rawKey);
    expect(revokedAttempt.statusCode).toBe(401);

    // Admin inspects AuditLog entries
    const auditRes = await request(app)
      .get("/api/v1/audit-logs")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.items.length).toBeGreaterThanOrEqual(4);
  });

  it("enforces rate limiting and exposes Prometheus metrics on GET /metrics", async () => {
    const config = loadApiConfig({
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      MONGODB_URI: TEST_URI,
      QUEUE_DRIVER: "mongo",
      API_RATE_LIMIT_MAX: "3",
      API_RATE_LIMIT_WINDOW_MS: "60000",
    });
    const { app } = buildApp({ config });

    await JobModel.create({
      name: "Metric Job",
      type: "data.process",
      queue: "taskforge-default",
      status: "COMPLETED",
      durationMs: 95,
      correlationId: "metric-corr-1",
    });

    const r1 = await request(app).get("/api/v1/info");
    const r2 = await request(app).get("/api/v1/info");
    const r3 = await request(app).get("/api/v1/info");
    const r4 = await request(app).get("/api/v1/info");

    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(200);
    expect(r3.statusCode).toBe(200);
    expect(r4.statusCode).toBe(429);
    expect(r4.body.error.code).toBe("RATE_LIMIT_EXCEEDED");

    const metricsRes = await request(app).get("/metrics");
    expect(metricsRes.statusCode).toBe(200);
    expect(metricsRes.headers["content-type"]).toContain("text/plain");
    expect(metricsRes.text).toContain('taskforge_jobs_total{status="COMPLETED"} 1');
    expect(metricsRes.text).toContain("taskforge_job_failure_rate");
    expect(metricsRes.text).toContain("taskforge_job_retries_total");
    expect(metricsRes.text).toContain("taskforge_workers_capacity_slots");
    expect(metricsRes.text).toContain("taskforge_http_requests_total");
    expect(metricsRes.text).toContain("taskforge_http_requests_5xx_total");
  });

  it("gates closed public registration, /metrics when METRICS_PUBLIC=false, VIEWER mutations, and retry BullMQ IDs", async () => {
    const config = loadApiConfig({
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      MONGODB_URI: TEST_URI,
      QUEUE_DRIVER: "mongo",
      AUTH_REQUIRED: "true",
      ALLOW_PUBLIC_REGISTRATION: "false",
      METRICS_PUBLIC: "false",
    });
    const { app } = buildApp({ config });

    // Bootstrap first admin allowed when DB is empty
    const adminReg = await request(app).post("/api/v1/auth/register").send({
      email: "bootstrap@taskforge.local",
      name: "Bootstrap Admin",
      password: "BootstrapPassword123!",
      role: "ADMIN",
    });
    expect(adminReg.statusCode).toBe(201);
    const adminToken = adminReg.body.token as string;

    // Subsequent unauthenticated self-registration is blocked when ALLOW_PUBLIC_REGISTRATION=false
    const closedReg = await request(app).post("/api/v1/auth/register").send({
      email: "outsider@taskforge.local",
      name: "Outsider",
      password: "OutsiderPassword123!",
      role: "DEVELOPER",
    });
    expect(closedReg.statusCode).toBe(403);
    expect(closedReg.body.error.code).toBe("REGISTRATION_DISABLED");

    // Admin can still register a VIEWER
    const viewerReg = await request(app)
      .post("/api/v1/auth/register")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        email: "readonly@taskforge.local",
        name: "Readonly Viewer",
        password: "ViewerPassword123!",
        role: "VIEWER",
      });
    expect(viewerReg.statusCode).toBe(201);
    const viewerToken = viewerReg.body.token as string;

    // VIEWER can read jobs but cannot create jobs
    const viewerGet = await request(app)
      .get("/api/v1/jobs")
      .set("Authorization", `Bearer ${viewerToken}`);
    expect(viewerGet.statusCode).toBe(200);

    const viewerPost = await request(app)
      .post("/api/v1/jobs")
      .set("Authorization", `Bearer ${viewerToken}`)
      .send({ name: "Blocked", type: "email.send", payload: {} });
    expect(viewerPost.statusCode).toBe(403);

    // /metrics requires auth when METRICS_PUBLIC=false
    const unauthMetrics = await request(app).get("/metrics");
    expect(unauthMetrics.statusCode).toBe(401);

    const authedMetrics = await request(app)
      .get("/metrics")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(authedMetrics.statusCode).toBe(200);

    // Manual retries receive distinct BullMQ dispatch IDs
    expect(buildBullMqJobId("job123", 0)).toBe("job123:d0");
    expect(buildBullMqJobId("job123", 2)).toBe("job123:d2");
  });
});
