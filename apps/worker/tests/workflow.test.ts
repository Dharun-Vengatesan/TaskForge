import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadWorkerConfig } from "@taskforge/config";
import {
  connectMongo,
  disconnectMongo,
  JobAttemptModel,
  JobEventModel,
  JobModel,
  WorkflowExecutionModel,
  WorkflowModel,
  WorkflowStepModel,
} from "@taskforge/db";
import { createWorkerRuntime } from "../src/worker.js";

const TEST_URI =
  process.env["MONGODB_URI"] ?? "mongodb://127.0.0.1:27017/taskforge_wf_worker_test";

describe("Worker DAG Workflow Orchestrator", () => {
  beforeAll(async () => {
    await connectMongo(TEST_URI);
  });

  beforeEach(async () => {
    await Promise.all([
      WorkflowModel.deleteMany({}),
      WorkflowStepModel.deleteMany({}),
      WorkflowExecutionModel.deleteMany({}),
      JobModel.deleteMany({}),
      JobAttemptModel.deleteMany({}),
      JobEventModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await Promise.all([
      WorkflowModel.deleteMany({}),
      WorkflowStepModel.deleteMany({}),
      WorkflowExecutionModel.deleteMany({}),
      JobModel.deleteMany({}),
      JobAttemptModel.deleteMany({}),
      JobEventModel.deleteMany({}),
    ]);
    await disconnectMongo();
  });

  it("executes Order Processing Workflow sequentially and in parallel until COMPLETED", async () => {
    const workflow = await WorkflowModel.create({
      name: "Order Processing",
      description: "5-step DAG",
    });

    await WorkflowStepModel.insertMany([
      {
        workflowId: workflow._id,
        stepKey: "validate-order",
        name: "Validate Order",
        jobType: "data.process",
        queue: "taskforge-default",
        dependsOn: [],
      },
      {
        workflowId: workflow._id,
        stepKey: "process-payment",
        name: "Process Payment",
        jobType: "data.process",
        queue: "taskforge-default",
        dependsOn: ["validate-order"],
      },
      {
        workflowId: workflow._id,
        stepKey: "generate-invoice",
        name: "Generate Invoice",
        jobType: "report.generate",
        queue: "taskforge-reports",
        dependsOn: ["process-payment"],
      },
      {
        workflowId: workflow._id,
        stepKey: "send-confirmation",
        name: "Send Confirmation",
        jobType: "email.send",
        queue: "taskforge-notifications",
        dependsOn: ["process-payment"],
      },
      {
        workflowId: workflow._id,
        stepKey: "update-order-status",
        name: "Update Order Status",
        jobType: "notification.schedule",
        queue: "taskforge-default",
        dependsOn: ["generate-invoice", "send-confirmation"],
      },
    ]);

    const execution = await WorkflowExecutionModel.create({
      workflowId: workflow._id,
      status: "RUNNING",
      input: { orderId: "ORD-42" },
      stepStatuses: {
        "validate-order": "PENDING",
        "process-payment": "PENDING",
        "generate-invoice": "PENDING",
        "send-confirmation": "PENDING",
        "update-order-status": "PENDING",
      },
      stepJobIds: {},
      correlationId: `wf-test-${Date.now()}`,
      startedAt: new Date(),
    });

    const runtime = createWorkerRuntime({
      config: loadWorkerConfig({
        NODE_ENV: "test",
        LOG_LEVEL: "silent",
        WORKER_ID: "worker-wf-1",
        WORKER_POLL_INTERVAL_MS: "120",
        MONGODB_URI: TEST_URI,
      }),
    });

    await runtime.start();

    const deadline = Date.now() + 8000;
    let finalExec = await WorkflowExecutionModel.findById(execution._id);
    while (Date.now() < deadline && finalExec?.status === "RUNNING") {
      await new Promise((r) => setTimeout(r, 150));
      finalExec = await WorkflowExecutionModel.findById(execution._id);
    }

    await runtime.stop("test");

    expect(finalExec?.status).toBe("COMPLETED");
    expect(finalExec?.stepStatuses).toEqual({
      "validate-order": "COMPLETED",
      "process-payment": "COMPLETED",
      "generate-invoice": "COMPLETED",
      "send-confirmation": "COMPLETED",
      "update-order-status": "COMPLETED",
    });

    // Verify all 5 step jobs completed
    const stepJobs = await JobModel.find({ workflowExecutionId: execution._id });
    expect(stepJobs).toHaveLength(5);
    expect(stepJobs.every((j) => j.status === "COMPLETED")).toBe(true);
  });

  it("propagates upstream step failure and skips downstream steps", async () => {
    const workflow = await WorkflowModel.create({
      name: "Failing Pipeline",
      description: "Failure propagation check",
    });

    await WorkflowStepModel.insertMany([
      {
        workflowId: workflow._id,
        stepKey: "step-1",
        name: "Step 1 (Fails)",
        jobType: "email.send",
        queue: "taskforge-default",
        payloadTemplate: { simulateError: true },
        maxAttempts: 1,
        dependsOn: [],
      },
      {
        workflowId: workflow._id,
        stepKey: "step-2",
        name: "Step 2 (Blocked)",
        jobType: "data.process",
        queue: "taskforge-default",
        dependsOn: ["step-1"],
      },
    ]);

    const execution = await WorkflowExecutionModel.create({
      workflowId: workflow._id,
      status: "RUNNING",
      input: {},
      stepStatuses: { "step-1": "PENDING", "step-2": "PENDING" },
      stepJobIds: {},
      correlationId: `wf-fail-${Date.now()}`,
      startedAt: new Date(),
    });

    const runtime = createWorkerRuntime({
      config: loadWorkerConfig({
        NODE_ENV: "test",
        LOG_LEVEL: "silent",
        WORKER_ID: "worker-wf-2",
        WORKER_POLL_INTERVAL_MS: "120",
        MONGODB_URI: TEST_URI,
      }),
    });

    await runtime.start();

    const deadline = Date.now() + 5000;
    let finalExec = await WorkflowExecutionModel.findById(execution._id);
    while (Date.now() < deadline && finalExec?.status === "RUNNING") {
      await new Promise((r) => setTimeout(r, 120));
      finalExec = await WorkflowExecutionModel.findById(execution._id);
    }

    await runtime.stop("test");

    expect(finalExec?.status).toBe("FAILED");
    expect(finalExec?.stepStatuses["step-1"]).toBe("FAILED");
    expect(finalExec?.stepStatuses["step-2"]).toBe("SKIPPED");
  });
});
