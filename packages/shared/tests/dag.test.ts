import { describe, expect, it } from "vitest";
import {
  createWorkflowSchema,
  getReadyWorkflowSteps,
  hasFailedUpstreamDependency,
  validateWorkflowDag,
} from "../src/index.js";

describe("Workflow DAG validation & orchestration helpers", () => {
  it("computes valid topological order for parallel + sequential Order Processing DAG", () => {
    const steps = [
      { stepKey: "validate-order", dependsOn: [] },
      { stepKey: "process-payment", dependsOn: ["validate-order"] },
      { stepKey: "generate-invoice", dependsOn: ["process-payment"] },
      { stepKey: "send-confirmation", dependsOn: ["process-payment"] },
      {
        stepKey: "update-order-status",
        dependsOn: ["generate-invoice", "send-confirmation"],
      },
    ];

    const result = validateWorkflowDag(steps);
    expect(result.valid).toBe(true);
    expect(result.topologicalOrder[0]).toBe("validate-order");
    expect(result.topologicalOrder[1]).toBe("process-payment");
    expect(result.topologicalOrder[4]).toBe("update-order-status");

    // Once process-payment completes, both parallel branches become ready
    const ready = getReadyWorkflowSteps(steps, {
      "validate-order": "COMPLETED",
      "process-payment": "COMPLETED",
      "generate-invoice": "PENDING",
      "send-confirmation": "PENDING",
      "update-order-status": "PENDING",
    });
    expect(ready.map((s) => s.stepKey)).toEqual(["generate-invoice", "send-confirmation"]);
  });

  it("rejects cycles, self-dependencies, duplicates, and unknown dependencies", () => {
    expect(() =>
      validateWorkflowDag([
        { stepKey: "a", dependsOn: ["b"] },
        { stepKey: "b", dependsOn: ["a"] },
      ]),
    ).toThrowError(/cycle/i);

    expect(() =>
      validateWorkflowDag([{ stepKey: "a", dependsOn: ["a"] }]),
    ).toThrowError(/cannot depend on itself/);

    expect(() =>
      validateWorkflowDag([
        { stepKey: "a", dependsOn: [] },
        { stepKey: "a", dependsOn: [] },
      ]),
    ).toThrowError(/Duplicate/);

    expect(() =>
      validateWorkflowDag([{ stepKey: "a", dependsOn: ["missing"] }]),
    ).toThrowError(/unknown step/);
  });

  it("detects failed upstream dependencies for failure propagation", () => {
    const step = { stepKey: "update-order-status", dependsOn: ["generate-invoice", "send-confirmation"] };
    expect(
      hasFailedUpstreamDependency(step, {
        "generate-invoice": "FAILED",
        "send-confirmation": "COMPLETED",
      }),
    ).toBe(true);
  });

  it("rejects cyclic workflows via createWorkflowSchema", () => {
    const res = createWorkflowSchema.safeParse({
      name: "Cyclic Workflow",
      steps: [
        { stepKey: "s1", name: "Step 1", jobType: "data.process", dependsOn: ["s2"] },
        { stepKey: "s2", name: "Step 2", jobType: "email.send", dependsOn: ["s1"] },
      ],
    });
    expect(res.success).toBe(false);
  });
});
