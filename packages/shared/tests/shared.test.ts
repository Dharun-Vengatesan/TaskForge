import { describe, expect, it } from "vitest";
import {
  assertJobStatusTransition,
  canTransitionJobStatus,
  computeBackoffDelayMs,
  computeNextCronDate,
  createJobSchema,
  createScheduleSchema,
  isValidTimeZone,
  parseCronExpression,
} from "../src/index.js";

describe("job state machine", () => {
  it("permits valid lifecycle transitions", () => {
    expect(canTransitionJobStatus("QUEUED", "RUNNING")).toBe(true);
    expect(canTransitionJobStatus("RUNNING", "RETRYING")).toBe(true);
    expect(canTransitionJobStatus("RETRYING", "RUNNING")).toBe(true);
    expect(canTransitionJobStatus("RUNNING", "COMPLETED")).toBe(true);
    expect(canTransitionJobStatus("FAILED", "QUEUED")).toBe(true);
  });

  it("rejects invalid terminal transitions", () => {
    expect(canTransitionJobStatus("COMPLETED", "RUNNING")).toBe(false);
    expect(canTransitionJobStatus("CANCELLED", "QUEUED")).toBe(false);
    expect(() => assertJobStatusTransition("COMPLETED", "FAILED")).toThrowError(
      /Invalid job status transition/,
    );
  });
});

describe("retry backoff calculation", () => {
  it("calculates exponential backoff capped at maxDelayMs", () => {
    expect(computeBackoffDelayMs(1, 1000, 10000)).toBe(1000);
    expect(computeBackoffDelayMs(2, 1000, 10000)).toBe(2000);
    expect(computeBackoffDelayMs(3, 1000, 10000)).toBe(4000);
    expect(computeBackoffDelayMs(5, 1000, 10000)).toBe(10000);
  });

  it("throws on non-positive or non-integer attempt numbers", () => {
    expect(() => computeBackoffDelayMs(0)).toThrowError(/positive integer/);
    expect(() => computeBackoffDelayMs(1.5)).toThrowError(/positive integer/);
  });
});

describe("createJobSchema & scheduling validation", () => {
  it("applies defaults for valid job payloads", () => {
    const parsed = createJobSchema.parse({
      name: "Welcome email",
      type: "email.send",
      payload: { to: "dev@example.com" },
    });

    expect(parsed.queue).toBe("taskforge-default");
    expect(parsed.priority).toBe(5);
    expect(parsed.maxAttempts).toBe(3);
    expect(parsed.backoffBaseMs).toBe(1000);
  });

  it("rejects unknown job types and conflicting scheduling options", () => {
    expect(
      createJobSchema.safeParse({
        name: "Invalid job",
        type: "unknown.job",
      }).success,
    ).toBe(false);

    expect(
      createJobSchema.safeParse({
        name: "Conflicting schedule",
        type: "email.send",
        scheduledFor: "2030-01-01T00:00:00Z",
        delayMs: 5000,
      }).success,
    ).toBe(false);
  });

  it("validates cron expressions, intervals, and IANA timezones", () => {
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Asia/Kolkata")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);

    const parsed = parseCronExpression("*/15 9-17 * * 1-5");
    expect(parsed.minute.has(0)).toBe(true);
    expect(parsed.minute.has(45)).toBe(true);
    expect(parsed.hour.has(9)).toBe(true);

    // 09:00 UTC -> next 30 9 * * * in Asia/Kolkata (+05:30) is 04:00 UTC next day (09:30 IST)
    const from = new Date("2026-06-01T05:00:00.000Z");
    const nextUtc = computeNextCronDate("30 9 * * *", from, "Asia/Kolkata");
    expect(nextUtc.toISOString()).toBe("2026-06-02T04:00:00.000Z");

    expect(
      createScheduleSchema.safeParse({
        name: "Hourly Report",
        jobName: "Generate CSV",
        type: "report.generate",
        cronExpression: "0 * * * *",
        timezone: "UTC",
      }).success,
    ).toBe(true);

    expect(
      createScheduleSchema.safeParse({
        name: "Bad Timezone",
        jobName: "Generate CSV",
        type: "report.generate",
        cronExpression: "0 * * * *",
        timezone: "Invalid/Zone",
      }).success,
    ).toBe(false);
  });
});
