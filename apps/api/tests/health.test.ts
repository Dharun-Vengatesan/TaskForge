import request from "supertest";
import { describe, expect, it } from "vitest";
import { loadApiConfig } from "@taskforge/config";
import { buildApp } from "../src/app.js";

describe("TaskForge Express API foundation", () => {
  it("returns ok on GET /health and propagates x-request-id", async () => {
    const { app } = buildApp({ config: loadApiConfig({ NODE_ENV: "test", LOG_LEVEL: "silent" }) });

    const response = await request(app).get("/health").set("x-request-id", "req-test-123");

    expect(response.statusCode).toBe(200);
    expect(response.headers["x-request-id"]).toBe("req-test-123");
    expect(response.body.status).toBe("ok");
    expect(response.body.service).toBe("taskforge-api");
  });

  it("returns 503 on GET /ready when MongoDB probe reports down", async () => {
    const { app } = buildApp({
      config: loadApiConfig({ NODE_ENV: "test", LOG_LEVEL: "silent", QUEUE_DRIVER: "mongo" }),
      probes: {
        checkMongo: async () => "down",
        checkRedis: async () => "disabled",
      },
    });

    const response = await request(app).get("/ready");

    expect(response.statusCode).toBe(503);
    expect(response.body).toMatchObject({
      status: "not_ready",
      checks: { mongodb: "down", redis: "disabled" },
    });
  });

  it("returns 200 on GET /ready when probes report healthy", async () => {
    const { app } = buildApp({
      config: loadApiConfig({ NODE_ENV: "test", LOG_LEVEL: "silent", QUEUE_DRIVER: "mongo" }),
      probes: {
        checkMongo: async () => "up",
        checkRedis: async () => "disabled",
      },
    });

    const response = await request(app).get("/ready");

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      status: "ready",
      checks: { mongodb: "up", redis: "disabled" },
      queueDriver: "mongo",
    });
  });

  it("returns structured error envelope on 404", async () => {
    const { app } = buildApp({ config: loadApiConfig({ NODE_ENV: "test", LOG_LEVEL: "silent" }) });

    const response = await request(app).get("/api/v1/does-not-exist");

    expect(response.statusCode).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
    expect(response.body.error.requestId).toBeTruthy();
  });

  it("exposes MERN metadata and supported capabilities on GET /api/v1/info", async () => {
    const { app } = buildApp({ config: loadApiConfig({ NODE_ENV: "test", LOG_LEVEL: "silent" }) });

    const response = await request(app).get("/api/v1/info");

    expect(response.statusCode).toBe(200);
    expect(response.body.stack).toContain("MERN");
    expect(response.body.capabilities.jobTypes).toContain("email.send");
    expect(response.body.capabilities.queues).toContain("taskforge-default");
  });
});
