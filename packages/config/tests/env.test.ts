import { describe, expect, it } from "vitest";
import { loadApiConfig, loadWorkerConfig } from "../src/env.js";

describe("config environment validation", () => {
  it("loads default API configuration when optional env vars are omitted", () => {
    const config = loadApiConfig({});
    expect(config.API_PORT).toBe(3001);
    expect(config.NODE_ENV).toBe("development");
    expect(config.QUEUE_DRIVER).toBe("mongo");
    expect(config.MONGODB_URI).toContain("mongodb://");
  });

  it("rejects out-of-range API_PORT", () => {
    expect(() => loadApiConfig({ API_PORT: "99999" })).toThrowError(
      /Invalid API configuration/,
    );
  });

  it("loads default worker configuration", () => {
    const config = loadWorkerConfig({});
    expect(config.WORKER_ID).toBe("worker-local-1");
    expect(config.WORKER_CONCURRENCY).toBe(5);
    expect(config.QUEUE_DRIVER).toBe("mongo");
  });

  it("rejects invalid QUEUE_DRIVER and non-positive WORKER_CONCURRENCY", () => {
    expect(() => loadWorkerConfig({ WORKER_CONCURRENCY: "0" })).toThrowError(
      /Invalid Worker configuration/,
    );
    expect(() => loadApiConfig({ QUEUE_DRIVER: "kafka" })).toThrowError(
      /Invalid API configuration/,
    );
  });
});
