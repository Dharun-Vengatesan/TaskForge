import type { Logger } from "@taskforge/config";
import {
  JobEventModel,
  JobModel,
  WorkflowExecutionModel,
  WorkflowModel,
  WorkflowStepModel,
} from "@taskforge/db";
import {
  getReadyWorkflowSteps,
  hasFailedUpstreamDependency,
} from "@taskforge/shared";

import type { OnJobQueuedCallback } from "./scheduler.js";

/**
 * Advances all RUNNING WorkflowExecution instances by syncing linked job states,
 * propagating failures to downstream dependent steps, dispatching newly unblocked
 * sequential or parallel DAG steps, and finalizing workflow status.
 */
export async function tickWorkflowExecutionsOnce(
  workerId: string,
  logger: Logger,
  onJobQueued?: OnJobQueuedCallback,
): Promise<number> {
  const now = new Date();
  let advancedCount = 0;

  // Fetch RUNNING executions whose lock is free or expired
  const candidates = await WorkflowExecutionModel.find({
    status: "RUNNING",
    $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }],
  })
    .select("_id")
    .limit(20);

  for (const candidate of candidates) {
    const exec = await WorkflowExecutionModel.findOneAndUpdate(
      {
        _id: candidate._id,
        status: "RUNNING",
        $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }],
      },
      {
        $set: {
          lockedBy: workerId,
          lockedUntil: new Date(now.getTime() + 15_000),
        },
      },
      { new: true },
    );

    if (!exec) {
      continue;
    }

    try {
      const [workflow, steps, jobs] = await Promise.all([
        WorkflowModel.findById(exec.workflowId),
        WorkflowStepModel.find({ workflowId: exec.workflowId }),
        JobModel.find({ workflowExecutionId: exec._id }),
      ]);

      if (!workflow || steps.length === 0) {
        exec.status = "FAILED";
        exec.completedAt = new Date();
        exec.error = "Workflow definition or steps missing";
        exec.lockedBy = null;
        exec.lockedUntil = null;
        await exec.save();
        continue;
      }

      const jobByStepKey = new Map<string, (typeof jobs)[number]>();
      for (const job of jobs) {
        if (job.workflowStepKey) {
          const existing = jobByStepKey.get(job.workflowStepKey);
          if (!existing || job.updatedAt > existing.updatedAt) {
            jobByStepKey.set(job.workflowStepKey, job);
          }
        }
      }

      const stepStatuses: Record<string, string> = { ...exec.stepStatuses };
      const stepJobIds: Record<string, string> = { ...exec.stepJobIds };

      // 1. Sync linked job statuses into stepStatuses
      for (const step of steps) {
        const linkedJob = jobByStepKey.get(step.stepKey);
        if (!linkedJob) {
          stepStatuses[step.stepKey] = stepStatuses[step.stepKey] ?? "PENDING";
          continue;
        }
        stepJobIds[step.stepKey] = linkedJob._id.toString();
        if (linkedJob.status === "COMPLETED") stepStatuses[step.stepKey] = "COMPLETED";
        else if (linkedJob.status === "FAILED") stepStatuses[step.stepKey] = "FAILED";
        else if (linkedJob.status === "CANCELLED") stepStatuses[step.stepKey] = "CANCELLED";
        else stepStatuses[step.stepKey] = "RUNNING";
      }

      // 2. Propagate upstream failures to downstream PENDING steps (iterative for multi-hop DAGs)
      let propagated = true;
      while (propagated) {
        propagated = false;
        for (const step of steps) {
          if (
            stepStatuses[step.stepKey] === "PENDING" &&
            hasFailedUpstreamDependency(step, stepStatuses)
          ) {
            stepStatuses[step.stepKey] = "SKIPPED";
            propagated = true;
          }
        }
      }

      // 3. Dispatch all newly ready sequential or parallel steps
      const readySteps = getReadyWorkflowSteps(steps, stepStatuses);
      for (const step of readySteps) {
        const idempotencyKey = `wf:${exec._id.toString()}:${step.stepKey}`;
        let stepJob = await JobModel.findOne({ idempotencyKey });

        if (!stepJob) {
          stepJob = await JobModel.create({
            name: `${workflow.name}: ${step.name}`,
            type: step.jobType,
            queue: step.queue,
            payload: {
              ...step.payloadTemplate,
              ...exec.input,
              workflowStepKey: step.stepKey,
            },
            status: "QUEUED",
            priority: 5,
            maxAttempts: step.maxAttempts,
            timeoutMs: step.timeoutMs,
            idempotencyKey,
            correlationId: exec.correlationId,
            nextRunAt: new Date(),
            outboxStatus: onJobQueued ? "PENDING" : "DIRECT",
            workflowExecutionId: exec._id,
            workflowStepKey: step.stepKey,
          });

          await JobEventModel.create({
            jobId: stepJob._id,
            workflowExecutionId: exec._id,
            workerId,
            eventType: "WORKFLOW_STEP_QUEUED",
            status: "QUEUED",
            message: `Queued workflow step "${step.stepKey}"`,
            metadata: { stepKey: step.stepKey, correlationId: exec.correlationId },
          });

          if (onJobQueued) {
            await onJobQueued({
              id: stepJob._id.toString(),
              queue: stepJob.queue,
              priority: stepJob.priority,
              maxAttempts: stepJob.maxAttempts,
              backoffBaseMs: stepJob.backoffBaseMs,
              delayMs: 0,
              dispatchAttempt: stepJob.attemptCount,
            });
            stepJob.outboxStatus = "PUBLISHED";
            await stepJob.save();
          }
        }

        stepStatuses[step.stepKey] =
          stepJob.status === "COMPLETED"
            ? "COMPLETED"
            : stepJob.status === "FAILED"
              ? "FAILED"
              : "RUNNING";
        stepJobIds[step.stepKey] = stepJob._id.toString();
      }

      // 4. Evaluate terminal execution state
      const values = steps.map((s) => stepStatuses[s.stepKey] ?? "PENDING");
      const allCompleted = values.every((s) => s === "COMPLETED");
      const anyActiveOrPending = values.some((s) => s === "RUNNING" || s === "PENDING");
      const anyFailed = values.some((s) => s === "FAILED" || s === "CANCELLED");

      if (allCompleted) {
        exec.status = "COMPLETED";
        exec.completedAt = new Date();
        exec.error = null;
        await JobEventModel.create({
          workflowExecutionId: exec._id,
          workerId,
          eventType: "WORKFLOW_COMPLETED",
          status: "COMPLETED",
          message: `Workflow "${workflow.name}" completed all ${steps.length} steps`,
          metadata: { workflowId: workflow._id.toString(), correlationId: exec.correlationId },
        });
      } else if (!anyActiveOrPending && anyFailed) {
        exec.status = "FAILED";
        exec.completedAt = new Date();
        exec.error = "One or more workflow steps failed";
        await JobEventModel.create({
          workflowExecutionId: exec._id,
          workerId,
          eventType: "WORKFLOW_FAILED",
          status: "FAILED",
          message: `Workflow "${workflow.name}" failed due to step failure`,
          metadata: { workflowId: workflow._id.toString(), correlationId: exec.correlationId },
        });
      }

      exec.stepStatuses = stepStatuses;
      exec.stepJobIds = stepJobIds;
      exec.lockedBy = null;
      exec.lockedUntil = null;
      exec.markModified("stepStatuses");
      exec.markModified("stepJobIds");
      await exec.save();

      advancedCount += 1;
      logger.debug(
        { executionId: exec._id.toString(), status: exec.status },
        "Advanced workflow execution",
      );
    } catch (err) {
      await WorkflowExecutionModel.findByIdAndUpdate(exec._id, {
        $set: { lockedBy: null, lockedUntil: null },
      });
      logger.error({ err, executionId: exec._id.toString() }, "Workflow orchestration error");
    }
  }

  return advancedCount;
}
