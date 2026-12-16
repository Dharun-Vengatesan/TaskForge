import { afterAll, describe, expect, it } from "vitest";
import {
  AuditLogModel,
  connectMongo,
  disconnectMongo,
  JobEventModel,
  JobModel,
  pingMongo,
} from "../src/index.js";

const TEST_URI = process.env["MONGODB_URI"] ?? "mongodb://127.0.0.1:27017/taskforge_test";

describe("MongoDB persistence (@taskforge/db)", () => {
  afterAll(async () => {
    await JobModel.deleteMany({ correlationId: /^db-test-/ });
    await disconnectMongo();
  });

  it("connects, pings MongoDB, and enforces unique idempotencyKey", async () => {
    await connectMongo(TEST_URI);
    await JobModel.syncIndexes();

    expect(await pingMongo()).toBe(true);

    const idemKey = `db-test-idem-${Date.now()}`;
    const created = await JobModel.create({
      name: "Test DB Job",
      type: "email.send",
      queue: "taskforge-default",
      payload: { to: "dev@taskforge.local" },
      correlationId: `db-test-${Date.now()}`,
      idempotencyKey: idemKey,
    });

    expect(created.status).toBe("QUEUED");

    await expect(
      JobModel.create({
        name: "Duplicate Idempotency Job",
        type: "email.send",
        queue: "taskforge-default",
        payload: {},
        correlationId: `db-test-dup-${Date.now()}`,
        idempotencyKey: idemKey,
      }),
    ).rejects.toThrow(/E11000|duplicate key/i);

    await Promise.all([JobEventModel.syncIndexes(), AuditLogModel.syncIndexes()]);
    const [eventIndexes, auditIndexes] = await Promise.all([
      JobEventModel.collection.indexes(),
      AuditLogModel.collection.indexes(),
    ]);
    expect(eventIndexes.some((idx) => typeof idx["expireAfterSeconds"] === "number")).toBe(true);
    expect(auditIndexes.some((idx) => typeof idx["expireAfterSeconds"] === "number")).toBe(true);
  });
});
