import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadApiConfig } from "@taskforge/config";
import {
  connectMongo,
  disconnectMongo,
  JobEventModel,
  JobModel,
  WorkflowExecutionModel,
  WorkflowModel,
  WorkflowStepModel,
} from "@taskforge/db";
import { buildApp } from "../src/app.js";

const TEST_URI = process.env["MONGODB_URI"] ?? "mongodb://127.0.0.1:27017/taskforge_workflows_test";

describe("Workflow Orchestration REST API", () => {
  const config = loadApiConfig({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MONGODB_URI: TEST_URI,
    QUEUE_DRIVER: "mongo",
  });
  const { app } = buildApp({ config });

  beforeAll(async () => {
    await connectMongo(TEST_URI);
    await Promise.all([WorkflowModel.syncIndexes(), WorkflowStepModel.syncIndexes()]);
  });

  beforeEach(async () => {
    await Promise.all([
      WorkflowModel.deleteMany({}),
      WorkflowStepModel.deleteMany({}),
      WorkflowExecutionModel.deleteMany({}),
      JobModel.deleteMany({}),
      JobEventModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await Promise.all([
      WorkflowModel.deleteMany({}),
      WorkflowStepModel.deleteMany({}),
      WorkflowExecutionModel.deleteMany({}),
      JobModel.deleteMany({}),
      JobEventModel.deleteMany({}),
    ]);
    await disconnectMongo();
  });

  it("rejects workflow definitions with DAG cycles or invalid dependencies", async () => {
    const cycleRes = await request(app)
      .post("/api/v1/workflows")
      .send({
        name: "Invalid Cyclic Pipeline",
        steps: [
          { stepKey: "step-a", name: "A", jobType: "data.process", dependsOn: ["step-b"] },
          { stepKey: "step-b", name: "B", jobType: "email.send", dependsOn: ["step-a"] },
        ],
      });

    expect(cycleRes.statusCode).toBe(400);
    expect(cycleRes.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("creates and executes Order Processing Workflow, and retries failed steps", async () => {
    const createRes = await request(app)
      .post("/api/v1/workflows")
      .send({
        name: "Order Processing Workflow",
        description: "End-to-end order pipeline with parallel invoice and confirmation steps",
        steps: [
          { stepKey: "validate-order", name: "Validate Order", jobType: "data.process", dependsOn: [] },
          {
            stepKey: "process-payment",
            name: "Process Payment",
            jobType: "data.process",
            dependsOn: ["validate-order"],
          },
          {
            stepKey: "generate-invoice",
            name: "Generate Invoice",
            jobType: "report.generate",
            dependsOn: ["process-payment"],
          },
          {
            stepKey: "send-confirmation",
            name: "Send Confirmation",
            jobType: "email.send",
            dependsOn: ["process-payment"],
          },
          {
            stepKey: "update-order-status",
            name: "Update Order Status",
            jobType: "notification.schedule",
            dependsOn: ["generate-invoice", "send-confirmation"],
          },
        ],
      });

    expect(createRes.statusCode).toBe(201);
    const workflowId = createRes.body.workflow.id as string;
    expect(createRes.body.workflow.topologicalOrder).toHaveLength(5);

    const execRes = await request(app)
      .post(`/api/v1/workflows/${workflowId}/execute`)
      .send({ input: { orderId: "ORD-9001" } });

    expect(execRes.statusCode).toBe(201);
    const executionId = execRes.body.execution.id as string;
    expect(execRes.body.execution.status).toBe("RUNNING");
    expect(execRes.body.execution.stepStatuses["validate-order"]).toBe("RUNNING");
    expect(execRes.body.execution.stepStatuses["process-payment"]).toBe("PENDING");

    // Simulate validate-order failure so step retry can be verified
    const rootJobId = execRes.body.execution.stepJobIds["validate-order"] as string;
    await JobModel.findByIdAndUpdate(rootJobId, {
      $set: { status: "FAILED", error: { message: "Simulated validation failure" } },
    });
    await WorkflowExecutionModel.findByIdAndUpdate(executionId, {
      $set: {
        status: "FAILED",
        "stepStatuses.validate-order": "FAILED",
        "stepStatuses.process-payment": "SKIPPED",
      },
    });

    const retryRes = await request(app).post(
      `/api/v1/workflows/executions/${executionId}/steps/validate-order/retry`,
    );
    expect(retryRes.statusCode).toBe(200);
    expect(retryRes.body.execution.status).toBe("RUNNING");
    expect(retryRes.body.execution.stepStatuses["validate-order"]).toBe("RUNNING");
    expect(retryRes.body.execution.stepStatuses["process-payment"]).toBe("PENDING");
  });
});
