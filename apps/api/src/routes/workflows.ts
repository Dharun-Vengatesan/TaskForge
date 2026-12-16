import { randomUUID } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import {
  JobEventModel,
  JobModel,
  WorkflowExecutionModel,
  WorkflowModel,
  WorkflowStepModel,
  type WorkflowDocument,
  type WorkflowExecutionDocument,
  type WorkflowStepDocument,
} from "@taskforge/db";
import {
  createWorkflowSchema,
  executeWorkflowSchema,
  getReadyWorkflowSteps,
  validateWorkflowDag,
} from "@taskforge/shared";
import type { JobDispatcher } from "../queue/dispatcher.js";
import { HttpError, isValidObjectId, serializeJob } from "../utils/serializers.js";

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };
}

function serializeStep(step: WorkflowStepDocument) {
  return {
    id: step._id.toString(),
    stepKey: step.stepKey,
    name: step.name,
    jobType: step.jobType,
    queue: step.queue,
    payloadTemplate: step.payloadTemplate ?? {},
    dependsOn: step.dependsOn ?? [],
    maxAttempts: step.maxAttempts,
    timeoutMs: step.timeoutMs,
  };
}

function serializeWorkflow(wf: WorkflowDocument, steps: WorkflowStepDocument[]) {
  const dag = steps.length > 0 ? validateWorkflowDag(steps) : { topologicalOrder: [] };
  return {
    id: wf._id.toString(),
    name: wf.name,
    description: wf.description,
    version: wf.version,
    isActive: wf.isActive,
    topologicalOrder: dag.topologicalOrder,
    steps: steps.map(serializeStep),
    createdAt: wf.createdAt.toISOString(),
    updatedAt: wf.updatedAt.toISOString(),
  };
}

function serializeExecution(exec: WorkflowExecutionDocument) {
  return {
    id: exec._id.toString(),
    workflowId: exec.workflowId.toString(),
    status: exec.status,
    input: exec.input ?? {},
    stepStatuses: exec.stepStatuses ?? {},
    stepJobIds: exec.stepJobIds ?? {},
    correlationId: exec.correlationId,
    startedAt: exec.startedAt ? exec.startedAt.toISOString() : null,
    completedAt: exec.completedAt ? exec.completedAt.toISOString() : null,
    error: exec.error,
    createdAt: exec.createdAt.toISOString(),
    updatedAt: exec.updatedAt.toISOString(),
  };
}

export interface CreateWorkflowsRouterOptions {
  dispatcher: JobDispatcher;
  queueDriver: "mongo" | "bullmq";
}

export function createWorkflowsRouter(options: CreateWorkflowsRouterOptions): Router {
  const router = Router();

  router.post(
    "/",
    asyncHandler(async (req, res) => {
      const input = createWorkflowSchema.parse(req.body);

      let workflow: WorkflowDocument;
      try {
        workflow = await WorkflowModel.create({
          name: input.name,
          description: input.description,
          version: 1,
          isActive: true,
        });
      } catch (err) {
        if (
          typeof err === "object" &&
          err !== null &&
          (err as { code?: number }).code === 11000
        ) {
          throw new HttpError(409, "DUPLICATE_WORKFLOW", `Workflow "${input.name}" already exists`);
        }
        throw err;
      }

      const steps = await WorkflowStepModel.insertMany(
        input.steps.map((step) => ({
          workflowId: workflow._id,
          stepKey: step.stepKey,
          name: step.name,
          jobType: step.jobType,
          queue: step.queue,
          payloadTemplate: step.payloadTemplate,
          dependsOn: step.dependsOn,
          maxAttempts: step.maxAttempts,
          timeoutMs: step.timeoutMs,
        })),
      );

      return res.status(201).json({
        workflow: serializeWorkflow(workflow, steps as unknown as WorkflowStepDocument[]),
      });
    }),
  );

  router.get(
    "/",
    asyncHandler(async (_req, res) => {
      const workflows = await WorkflowModel.find().sort({ createdAt: -1 }).limit(50);
      const workflowIds = workflows.map((w) => w._id);
      const allSteps = await WorkflowStepModel.find({ workflowId: { $in: workflowIds } });

      const stepsByWf = new Map<string, WorkflowStepDocument[]>();
      for (const s of allSteps) {
        const key = s.workflowId.toString();
        const list = stepsByWf.get(key) ?? [];
        list.push(s);
        stepsByWf.set(key, list);
      }

      return res.json({
        items: workflows.map((w) => serializeWorkflow(w, stepsByWf.get(w._id.toString()) ?? [])),
      });
    }),
  );

  router.get(
    "/executions/:executionId",
    asyncHandler(async (req, res) => {
      const executionId = req.params["executionId"] ?? "";
      if (!isValidObjectId(executionId)) {
        throw new HttpError(400, "INVALID_EXECUTION_ID", "Invalid execution ID format");
      }

      const execution = await WorkflowExecutionModel.findById(executionId);
      if (!execution) {
        throw new HttpError(404, "EXECUTION_NOT_FOUND", `Execution ${executionId} not found`);
      }

      const [workflow, steps, jobs] = await Promise.all([
        WorkflowModel.findById(execution.workflowId),
        WorkflowStepModel.find({ workflowId: execution.workflowId }),
        JobModel.find({ workflowExecutionId: execution._id }).sort({ createdAt: 1 }),
      ]);

      return res.json({
        execution: serializeExecution(execution),
        workflow: workflow ? serializeWorkflow(workflow, steps) : null,
        jobs: jobs.map((j) => serializeJob(j)),
      });
    }),
  );

  router.post(
    "/executions/:executionId/steps/:stepKey/retry",
    asyncHandler(async (req, res) => {
      const executionId = req.params["executionId"] ?? "";
      const stepKey = req.params["stepKey"] ?? "";

      if (!isValidObjectId(executionId)) {
        throw new HttpError(400, "INVALID_EXECUTION_ID", "Invalid execution ID format");
      }

      const execution = await WorkflowExecutionModel.findById(executionId);
      if (!execution) {
        throw new HttpError(404, "EXECUTION_NOT_FOUND", `Execution ${executionId} not found`);
      }

      const currentStatus = execution.stepStatuses[stepKey];
      if (!currentStatus) {
        throw new HttpError(404, "STEP_NOT_FOUND", `Step "${stepKey}" not found in execution`);
      }
      if (currentStatus !== "FAILED") {
        throw new HttpError(
          409,
          "INVALID_STEP_STATE",
          `Only FAILED workflow steps can be retried (current status: ${currentStatus})`,
        );
      }

      const jobId = execution.stepJobIds[stepKey];
      if (!jobId || !isValidObjectId(jobId)) {
        throw new HttpError(404, "STEP_JOB_NOT_FOUND", `No job linked to step "${stepKey}"`);
      }

      const updatedJob = await JobModel.findOneAndUpdate(
        { _id: jobId, status: "FAILED" },
        {
          $set: {
            status: "QUEUED",
            nextRunAt: new Date(),
            startedAt: null,
            completedAt: null,
            durationMs: null,
            error: null,
            lockedBy: null,
            lockedUntil: null,
            outboxStatus: options.queueDriver === "bullmq" ? "PENDING" : "DIRECT",
          },
        },
        { new: true },
      );

      if (!updatedJob) {
        throw new HttpError(409, "INVALID_STATE_TRANSITION", "Linked step job is not FAILED");
      }

      const nextStatuses: Record<string, string> = { ...execution.stepStatuses };
      for (const [key, status] of Object.entries(nextStatuses)) {
        if (status === "SKIPPED") {
          nextStatuses[key] = "PENDING";
        }
      }
      nextStatuses[stepKey] = "RUNNING";

      execution.status = "RUNNING";
      execution.completedAt = null;
      execution.error = null;
      execution.stepStatuses = nextStatuses;
      execution.markModified("stepStatuses");
      await execution.save();

      await JobEventModel.create({
        jobId: updatedJob._id,
        workflowExecutionId: execution._id,
        eventType: "WORKFLOW_STEP_RETRIED",
        status: "QUEUED",
        message: `Retried failed workflow step "${stepKey}"`,
        metadata: { stepKey, correlationId: execution.correlationId },
      });

      if (options.queueDriver === "bullmq") {
        await options.dispatcher.dispatch({
          jobId: updatedJob._id.toString(),
          queue: updatedJob.queue,
          priority: updatedJob.priority,
          maxAttempts: updatedJob.maxAttempts,
          delayMs: 0,
          backoffBaseMs: updatedJob.backoffBaseMs,
          dispatchAttempt: updatedJob.attemptCount,
        });
        updatedJob.outboxStatus = "PUBLISHED";
        await updatedJob.save();
      }

      return res.json({
        execution: serializeExecution(execution),
        job: serializeJob(updatedJob),
      });
    }),
  );

  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const id = req.params["id"] ?? "";
      if (!isValidObjectId(id)) {
        throw new HttpError(400, "INVALID_WORKFLOW_ID", "Invalid workflow ID format");
      }

      const workflow = await WorkflowModel.findById(id);
      if (!workflow) {
        throw new HttpError(404, "WORKFLOW_NOT_FOUND", `Workflow ${id} not found`);
      }

      const [steps, executions] = await Promise.all([
        WorkflowStepModel.find({ workflowId: workflow._id }),
        WorkflowExecutionModel.find({ workflowId: workflow._id }).sort({ createdAt: -1 }).limit(20),
      ]);

      return res.json({
        workflow: serializeWorkflow(workflow, steps),
        executions: executions.map(serializeExecution),
      });
    }),
  );

  router.post(
    "/:id/execute",
    asyncHandler(async (req, res) => {
      const id = req.params["id"] ?? "";
      if (!isValidObjectId(id)) {
        throw new HttpError(400, "INVALID_WORKFLOW_ID", "Invalid workflow ID format");
      }

      const body = executeWorkflowSchema.parse(req.body ?? {});
      const workflow = await WorkflowModel.findById(id);
      if (!workflow) {
        throw new HttpError(404, "WORKFLOW_NOT_FOUND", `Workflow ${id} not found`);
      }

      const steps = await WorkflowStepModel.find({ workflowId: workflow._id });
      if (steps.length === 0) {
        throw new HttpError(400, "EMPTY_WORKFLOW", "Workflow has no steps to execute");
      }

      const correlationId = randomUUID();
      const stepStatuses: Record<string, string> = {};
      const stepJobIds: Record<string, string> = {};
      for (const s of steps) {
        stepStatuses[s.stepKey] = "PENDING";
      }

      const now = new Date();
      const execution = await WorkflowExecutionModel.create({
        workflowId: workflow._id,
        status: "RUNNING",
        input: body.input,
        stepStatuses,
        stepJobIds,
        correlationId,
        startedAt: now,
      });

      await JobEventModel.create({
        workflowExecutionId: execution._id,
        eventType: "WORKFLOW_STARTED",
        status: "RUNNING",
        message: `Workflow "${workflow.name}" execution started`,
        metadata: { workflowId: workflow._id.toString(), correlationId },
      });

      const rootSteps = getReadyWorkflowSteps(steps, stepStatuses);
      for (const step of rootSteps) {
        const job = await JobModel.create({
          name: `${workflow.name}: ${step.name}`,
          type: step.jobType,
          queue: step.queue,
          payload: { ...step.payloadTemplate, ...body.input, workflowStepKey: step.stepKey },
          status: "QUEUED",
          priority: 5,
          maxAttempts: step.maxAttempts,
          timeoutMs: step.timeoutMs,
          idempotencyKey: `wf:${execution._id.toString()}:${step.stepKey}`,
          correlationId,
          nextRunAt: now,
          outboxStatus: options.queueDriver === "bullmq" ? "PENDING" : "DIRECT",
          workflowExecutionId: execution._id,
          workflowStepKey: step.stepKey,
        });

        stepStatuses[step.stepKey] = "RUNNING";
        stepJobIds[step.stepKey] = job._id.toString();

        await JobEventModel.create({
          jobId: job._id,
          workflowExecutionId: execution._id,
          eventType: "WORKFLOW_STEP_QUEUED",
          status: "QUEUED",
          message: `Queued root workflow step "${step.stepKey}"`,
          metadata: { stepKey: step.stepKey, correlationId },
        });

        if (options.queueDriver === "bullmq") {
          await options.dispatcher.dispatch({
            jobId: job._id.toString(),
            queue: job.queue,
            priority: job.priority,
            maxAttempts: job.maxAttempts,
            delayMs: 0,
            backoffBaseMs: job.backoffBaseMs,
            dispatchAttempt: job.attemptCount,
          });
          job.outboxStatus = "PUBLISHED";
          await job.save();
        }
      }

      execution.stepStatuses = stepStatuses;
      execution.stepJobIds = stepJobIds;
      execution.markModified("stepStatuses");
      execution.markModified("stepJobIds");
      await execution.save();

      return res.status(201).json({
        execution: serializeExecution(execution),
      });
    }),
  );

  return router;
}
