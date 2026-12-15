import "dotenv/config";
import { once } from "node:events";
import type { Server } from "node:http";

async function bootstrap(): Promise<void> {
  const connectionString = process.env.APPLICATIONINSIGHTS_CONNECTION_STRING;
  if (connectionString) {
    const appInsightsModule = await import("applicationinsights");
    const appInsights = appInsightsModule.default ?? appInsightsModule;
    appInsights
      .setup(connectionString)
      .setAutoCollectRequests(true)
      .setAutoCollectDependencies(true)
      .setAutoCollectExceptions(true)
      .setAutoCollectPerformance(true, true)
      .setSendLiveMetrics(false)
      .start();
  }

  const [
    { env },
    { prisma },
    { createApp },
    { logger },
    { cleanupExpiredData, startMaintenance }
  ] = await Promise.all([
    import("./config/env.js"),
    import("./infrastructure/database/prisma.js"),
    import("./app.js"),
    import("./shared/logging/logger.js"),
    import("./infrastructure/database/maintenance.js")
  ]);

  await prisma.$connect();
  await cleanupExpiredData().catch((error: unknown) => {
    logger.error({ err: error }, "Initial data cleanup failed");
  });

  const app = createApp(prisma);
  const server: Server = app.listen(env.PORT);
  await once(server, "listening");
  logger.info({ port: env.PORT }, "API server started");

  const maintenanceTimer = startMaintenance();
  let shuttingDown = false;

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(maintenanceTimer);
    logger.info({ signal }, "Graceful shutdown started");

    const forceClose = setTimeout(() => {
      logger.error("Graceful shutdown timed out; forcing process exit.");
      process.exit(1);
    }, 15_000);
    forceClose.unref();

    server.close(async (error) => {
      if (error) logger.error({ err: error }, "HTTP server close failed");
      try {
        await prisma.$disconnect();
      } catch (disconnectError) {
        logger.error({ err: disconnectError }, "Database disconnect failed");
      }
      clearTimeout(forceClose);
      process.exit(error ? 1 : 0);
    });
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("unhandledRejection", (reason) => {
    logger.fatal({ err: reason }, "Unhandled promise rejection");
    void shutdown("unhandledRejection");
  });
  process.on("uncaughtException", (error) => {
    logger.fatal({ err: error }, "Uncaught exception");
    void shutdown("uncaughtException");
  });
}

bootstrap().catch((error: unknown) => {
  process.stderr.write("API bootstrap failed: " + String(error) + "\n");
  process.exit(1);
});