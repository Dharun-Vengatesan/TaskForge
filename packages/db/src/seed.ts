import { randomBytes, scryptSync } from "node:crypto";
import {
  connectMongo,
  disconnectMongo,
  JobModel,
  ScheduleModel,
  UserModel,
  WorkflowModel,
  WorkflowStepModel,
} from "./index.js";

function hashSeedPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export async function runSeed(mongoUri = process.env["MONGODB_URI"] ?? "mongodb://127.0.0.1:27017/taskforge") {
  await connectMongo(mongoUri);

  // 1. Demo users (idempotent upsert by email)
  await UserModel.updateOne(
    { email: "admin@taskforge.local" },
    {
      $setOnInsert: {
        email: "admin@taskforge.local",
        name: "TaskForge Admin",
        passwordHash: hashSeedPassword("TaskForgeAdmin123!"),
        role: "ADMIN",
        isActive: true,
      },
    },
    { upsert: true },
  );

  await UserModel.updateOne(
    { email: "dev@taskforge.local" },
    {
      $setOnInsert: {
        email: "dev@taskforge.local",
        name: "TaskForge Developer",
        passwordHash: hashSeedPassword("TaskForgeDev123!"),
        role: "DEVELOPER",
        isActive: true,
      },
    },
    { upsert: true },
  );

  // 2. Order Processing Workflow template
  let orderWf = await WorkflowModel.findOne({ name: "Order Processing Workflow" });
  if (!orderWf) {
    orderWf = await WorkflowModel.create({
      name: "Order Processing Workflow",
      description: "Validates order, processes payment, generates invoice & sends email in parallel, updates status",
      version: 1,
      isActive: true,
    });

    await WorkflowStepModel.insertMany([
      {
        workflowId: orderWf._id,
        stepKey: "validate-order",
        name: "Validate Order",
        jobType: "data.process",
        queue: "taskforge-default",
        payloadTemplate: { items: [100, 50, 25] },
        dependsOn: [],
      },
      {
        workflowId: orderWf._id,
        stepKey: "process-payment",
        name: "Process Payment",
        jobType: "data.process",
        queue: "taskforge-default",
        payloadTemplate: { items: [175] },
        dependsOn: ["validate-order"],
      },
      {
        workflowId: orderWf._id,
        stepKey: "generate-invoice",
        name: "Generate Invoice",
        jobType: "report.generate",
        queue: "taskforge-reports",
        payloadTemplate: { format: "pdf", rows: 12 },
        dependsOn: ["process-payment"],
      },
      {
        workflowId: orderWf._id,
        stepKey: "send-confirmation",
        name: "Send Confirmation",
        jobType: "email.send",
        queue: "taskforge-notifications",
        payloadTemplate: { to: "customer@example.com", subject: "Order Confirmed" },
        dependsOn: ["process-payment"],
      },
      {
        workflowId: orderWf._id,
        stepKey: "update-order-status",
        name: "Update Order Status",
        jobType: "notification.schedule",
        queue: "taskforge-default",
        payloadTemplate: { channel: "webhook", target: "orders-service" },
        dependsOn: ["generate-invoice", "send-confirmation"],
      },
    ]);
  }

  // 3. Sample repeatable schedule
  await ScheduleModel.updateOne(
    { name: "Daily Operations Report" },
    {
      $setOnInsert: {
        name: "Daily Operations Report",
        jobName: "Generate Daily Summary CSV",
        type: "report.generate",
        queue: "taskforge-reports",
        payload: { format: "csv", rows: 500 },
        priority: 5,
        maxAttempts: 3,
        backoffBaseMs: 1000,
        backoffMaxMs: 60000,
        timeoutMs: 30000,
        cronExpression: "0 9 * * *",
        intervalMs: null,
        timezone: "UTC",
        isActive: true,
        nextRunAt: new Date(Date.now() + 3600_000),
      },
    },
    { upsert: true },
  );

  // 4. Sample queued jobs (idempotent)
  const sampleJobs = [
    {
      name: "Welcome Onboarding Email",
      type: "email.send" as const,
      queue: "taskforge-notifications",
      payload: { to: "newuser@example.com", subject: "Welcome to TaskForge" },
      idempotencyKey: "seed-welcome-email-1",
      correlationId: "seed-corr-1",
    },
    {
      name: "Thumbnail Resize Batch",
      type: "image.process" as const,
      queue: "taskforge-media",
      payload: { sourceUrl: "assets/hero.png", width: 1280, height: 720 },
      idempotencyKey: "seed-image-batch-1",
      correlationId: "seed-corr-2",
    },
  ];

  for (const sj of sampleJobs) {
    await JobModel.updateOne(
      { idempotencyKey: sj.idempotencyKey },
      { $setOnInsert: { ...sj, status: "QUEUED", outboxStatus: "DIRECT" } },
      { upsert: true },
    );
  }

  await disconnectMongo();
}

const isEntrypoint = process.argv[1]?.endsWith("seed.js") || process.argv[1]?.endsWith("seed.ts");
if (isEntrypoint) {
  runSeed()
    .then(() => {
      console.log("TaskForge seed completed.");
      process.exit(0);
    })
    .catch((err) => {
      console.error("TaskForge seed failed:", err);
      process.exit(1);
    });
}
