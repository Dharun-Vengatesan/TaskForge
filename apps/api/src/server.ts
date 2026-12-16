import { createLogger, loadApiConfig } from "@taskforge/config";
import { connectMongo, disconnectMongo } from "@taskforge/db";
import { buildApp } from "./app.js";

async function start(): Promise<void> {
  const config = loadApiConfig();
  const logger = createLogger({
    service: "taskforge-api",
    level: config.LOG_LEVEL,
    nodeEnv: config.NODE_ENV,
  });

  await connectMongo(config.MONGODB_URI);
  logger.info("Connected to MongoDB");

  const { app, dispatcher, closeStreams } = buildApp({ config, logger });

  const server = app.listen(config.API_PORT, config.API_HOST, () => {
    logger.info(
      {
        host: config.API_HOST,
        port: config.API_PORT,
        queueDriver: config.QUEUE_DRIVER,
      },
      "TaskForge Express API server listening",
    );
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.info({ signal }, "Shutting down TaskForge API server");

    const forceTimer = setTimeout(() => {
      logger.error("API shutdown timed out; closing connections and exiting");
      server.closeAllConnections?.();
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    closeStreams();
    server.closeIdleConnections?.();

    server.close(async (closeErr) => {
      try {
        await dispatcher.close();
        await disconnectMongo();
        clearTimeout(forceTimer);
        if (closeErr) {
          logger.error({ err: closeErr }, "HTTP server close error");
          process.exit(1);
        }
        logger.info("TaskForge API server closed cleanly");
        process.exit(0);
      } catch (err) {
        clearTimeout(forceTimer);
        logger.error({ err }, "Error during TaskForge API shutdown");
        process.exit(1);
      }
    });
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

void start().catch((err) => {
  console.error("Fatal API startup error:", err);
  process.exit(1);
});
