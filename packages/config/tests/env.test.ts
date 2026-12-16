import { describe, expect, it } from "vitest";
import {
  buildRedisConnectionOptions,
  loadApiConfig,
  loadWorkerConfig,
  parseCorsOrigins,
} from "../src/env.js";

describe("config environment validation", () => {
  it("loads default API configuration when optional env vars are omitted", () => {
    const config = loadApiConfig({});
    expect(config.API_PORT).toBe(3001);
    expect(config.NODE_ENV).toBe("development");
    expect(config.QUEUE_DRIVER).toBe("mongo");
    expect(config.AUTH_REQUIRED).toBe(false);
    expect(config.ALLOW_PUBLIC_REGISTRATION).toBe(true);
    expect(config.METRICS_PUBLIC).toBe(true);
    expect(config.MONGODB_URI).toContain("mongodb://");
  });

  it("supports PORT fallback when API_PORT is omitted", () => {
    const config = loadApiConfig({ PORT: "4000" });
    expect(config.API_PORT).toBe(4000);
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

  it("parses rediss URLs and comma-separated CORS origins", () => {
    const config = loadApiConfig({
      REDIS_URL: "rediss://default:secret@cache.example.internal:6380",
      CORS_ORIGIN: "https://app.example.com, https://admin.example.com",
    });
    const redis = buildRedisConnectionOptions(config);
    expect(redis.host).toBe("cache.example.internal");
    expect(redis.port).toBe(6380);
    expect(redis.password).toBe("secret");
    expect(redis.tls).toEqual({});
    expect(parseCorsOrigins(config.CORS_ORIGIN)).toEqual([
      "https://app.example.com",
      "https://admin.example.com",
    ]);
  });

  it("enforces production fail-fast checks on secrets, auth, and Mongo URI", () => {
    expect(() =>
      loadApiConfig({
        NODE_ENV: "production",
        MONGODB_URI: "mongodb+srv://cluster.mongodb.net/taskforge",
      }),
    ).toThrowError(/Invalid production API configuration/);

    expect(() =>
      loadApiConfig({
        NODE_ENV: "production",
        AUTH_REQUIRED: "false",
        JWT_SECRET: "a-very-long-production-jwt-secret-value-12345",
        API_KEY_PEPPER: "prod-pepper-12345678",
        MONGODB_URI: "mongodb+srv://cluster.mongodb.net/taskforge",
      }),
    ).toThrowError(/AUTH_REQUIRED must be true/);

    const validProd = loadApiConfig({
      NODE_ENV: "production",
      JWT_SECRET: "a-very-long-production-jwt-secret-value-12345",
      API_KEY_PEPPER: "prod-pepper-12345678",
      MONGODB_URI: "mongodb+srv://cluster.mongodb.net/taskforge",
      CORS_ORIGIN: "https://dashboard.example.com",
    });
    expect(validProd.AUTH_REQUIRED).toBe(true);
    expect(validProd.ALLOW_PUBLIC_REGISTRATION).toBe(false);
    expect(validProd.METRICS_PUBLIC).toBe(false);

    const validProdWorker = loadWorkerConfig({
      NODE_ENV: "production",
      MONGODB_URI: "mongodb+srv://cluster.mongodb.net/taskforge",
    });
    expect(validProdWorker.WORKER_ID).toMatch(/^worker-/);
    expect(validProdWorker.WORKER_ID).not.toBe("worker-local-1");
  });
});
