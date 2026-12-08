import { createLogger, loadWorkerConfig } from "@taskforge/config";
import { connectMongo, disconnectMongo } from "@taskforge/db";
import { createWorkerRuntime } from "./worker.js";

async function main(): Promise<void> {
  const config = loadWorkerConfig();
  const logger = createLogger({
    service: "taskforge-worker",
    level: config.LOG_LEVEL,
    nodeEnv: config.NODE_ENV,
  });

  await connectMongo(config.MONGODB_URI);
  logger.info("Worker connected to MongoDB");

  const runtime = createWorkerRuntime({ config, logger });

  const shutdown = async (signal: string) => {
    const timer = setTimeout(() => {
      logger.error(
        { timeoutMs: config.WORKER_SHUTDOWN_TIMEOUT_MS },
        "Worker shutdown timed out; forcing exit",
      );
      process.exit(1);
    }, config.WORKER_SHUTDOWN_TIMEOUT_MS);

    try {
      await runtime.stop(signal);
      await disconnectMongo();
      clearTimeout(timer);
      process.exit(0);
    } catch (err) {
      clearTimeout(timer);
      logger.error({ err }, "Worker shutdown failed");
      process.exit(1);
    }
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  await runtime.start();
}

void main().catch((err) => {
  console.error("Fatal worker startup error:", err);
  process.exit(1);
});
