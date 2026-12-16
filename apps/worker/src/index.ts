import http from "node:http";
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

  let healthServer: http.Server | null = null;
  if (config.WORKER_HEALTH_PORT > 0) {
    healthServer = http.createServer((req, res) => {
      if (req.url === "/health") {
        const healthy = runtime.isRunning();
        res.writeHead(healthy ? 200 : 503, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            status: healthy ? "ok" : "draining",
            service: "taskforge-worker",
            workerId: runtime.workerId,
            queueDriver: config.QUEUE_DRIVER,
          }),
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });
    healthServer.listen(config.WORKER_HEALTH_PORT, "0.0.0.0", () => {
      logger.info(
        { port: config.WORKER_HEALTH_PORT, workerId: runtime.workerId },
        "Worker HTTP health server listening",
      );
    });
  }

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
      if (healthServer) {
        await new Promise<void>((resolve) => healthServer?.close(() => resolve()));
      }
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
