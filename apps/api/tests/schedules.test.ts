import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadApiConfig } from "@taskforge/config";
import { connectMongo, disconnectMongo, JobModel, ScheduleModel } from "@taskforge/db";
import { buildApp } from "../src/app.js";

const TEST_URI = process.env["MONGODB_URI"] ?? "mongodb://127.0.0.1:27017/taskforge_schedules_test";

describe("TaskForge Scheduling & Reliability API", () => {
  const config = loadApiConfig({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MONGODB_URI: TEST_URI,
    QUEUE_DRIVER: "mongo",
  });
  const { app } = buildApp({ config });

  beforeAll(async () => {
    await connectMongo(TEST_URI);
    await ScheduleModel.syncIndexes();
  });

  beforeEach(async () => {
    await Promise.all([JobModel.deleteMany({}), ScheduleModel.deleteMany({})]);
  });

  afterAll(async () => {
    await Promise.all([JobModel.deleteMany({}), ScheduleModel.deleteMany({})]);
    await disconnectMongo();
  });

  it("persists custom backoff config and delayed/scheduled job timestamps", async () => {
    const scheduledIso = new Date(Date.now() + 60_000).toISOString();
    const res = await request(app)
      .post("/api/v1/jobs")
      .send({
        name: "Scheduled Notification",
        type: "notification.schedule",
        scheduledFor: scheduledIso,
        backoffBaseMs: 250,
        backoffMaxMs: 2000,
      });

    expect(res.statusCode).toBe(201);
    expect(res.body.job.scheduledFor).toBe(scheduledIso);
    expect(res.body.job.backoffBaseMs).toBe(250);
    expect(res.body.job.backoffMaxMs).toBe(2000);
  });

  it("creates, lists, pauses, resumes, and deletes repeatable schedules", async () => {
    const createRes = await request(app)
      .post("/api/v1/schedules")
      .send({
        name: "Daily Digest",
        jobName: "Send Daily Digest",
        type: "email.send",
        cronExpression: "0 9 * * *",
        timezone: "Asia/Kolkata",
      });

    expect(createRes.statusCode).toBe(201);
    expect(createRes.body.schedule.timezone).toBe("Asia/Kolkata");
    expect(createRes.body.schedule.isActive).toBe(true);
    const id = createRes.body.schedule.id as string;

    const listRes = await request(app).get("/api/v1/schedules");
    expect(listRes.statusCode).toBe(200);
    expect(listRes.body.items).toHaveLength(1);

    const pauseRes = await request(app).post(`/api/v1/schedules/${id}/pause`);
    expect(pauseRes.statusCode).toBe(200);
    expect(pauseRes.body.schedule.isActive).toBe(false);

    const resumeRes = await request(app).post(`/api/v1/schedules/${id}/resume`);
    expect(resumeRes.statusCode).toBe(200);
    expect(resumeRes.body.schedule.isActive).toBe(true);

    const delRes = await request(app).delete(`/api/v1/schedules/${id}`);
    expect(delRes.statusCode).toBe(204);
  });

  it("rejects invalid cron expressions or timezones with 400", async () => {
    const res = await request(app)
      .post("/api/v1/schedules")
      .send({
        name: "Broken Cron",
        jobName: "Broken Job",
        type: "data.process",
        cronExpression: "99 * * * *",
        timezone: "Not/ATimezone",
      });

    expect(res.statusCode).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});
