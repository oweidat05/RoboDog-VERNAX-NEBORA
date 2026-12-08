import "dotenv/config";
import { app } from "./app.js";
import { prisma } from "./config/database.js";
import { readLocalHealthMonitorConfig } from "./config/local-health-monitor.js";
import { createLocalHealthDatabase } from "./config/local-health-database.js";
import { createLocalHealthMonitor } from "./services/local-health-monitor.js";
import { createRobotSystemStatusSnapshot } from "./services/system-status.service.js";
import { purgeExpiredDeletedUsers } from "./services/auth.service.js";
import { verifySmtpDelivery } from "./utils/email.js";

const host = process.env.SERVER_HOST?.trim() || "127.0.0.1";
const port = Number(process.env.SERVER_PORT || "3000");

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("SERVER_PORT must be an integer between 1 and 65535.");
}
const healthConfig = readLocalHealthMonitorConfig();
let healthMonitor;
let healthDatabase;
let isShuttingDown = false;
let startupTasks;
const server = app.listen(port, host, () => {
  if (isShuttingDown) return;
  console.log(`VERNEX NEBORA backend listening on http://${host}:${port}`);
  // Independent startup tasks must also run when the optional monitor is disabled.
  startupTasks = Promise.allSettled([purgeExpiredDeletedUsers().catch(() => {
    console.error("Failed to purge expired deleted users.");
  }), verifySmtpDelivery().catch(() => {
    console.error("SMTP startup check failed.");
  })]);
  if (!healthConfig.enabled || isShuttingDown) return;
  // Probe the actual listener, including wildcard and IPv6 bindings.
  const address = server.address();
  const localAddress = address.address === "0.0.0.0" ? "127.0.0.1"
    : address.address === "::" ? "::1" : address.address;
  const authority = address.family === "IPv6" ? `[${localAddress}]` : localAddress;
  healthDatabase = createLocalHealthDatabase(process.env.DATABASE_URL, healthConfig.timeoutMs);
  healthMonitor = createLocalHealthMonitor({
    healthUrl: `http://${authority}:${address.port}/api/health`,
    connectionString: process.env.DATABASE_URL,
    prisma: healthDatabase.prisma,
    writeSnapshot: (robotId, payload) => createRobotSystemStatusSnapshot(robotId, payload, {
      databaseClient: healthDatabase.prisma,
      statementTimeoutMs: healthConfig.timeoutMs,
    }),
    ...healthConfig,
  });
  healthMonitor.start();
  console.log(`Local health monitor enabled; interval ${healthConfig.intervalMs} ms.`);

});

async function shutdown(signal) {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;
  console.log(`Received ${signal}. Shutting down...`);
  try {
    // Finish the current check before closing its HTTP listener or database client.
    await healthMonitor?.stop();
    await healthDatabase?.disconnect();
    await new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });
    // Startup jobs can still be using the application pool after HTTP closes.
    await startupTasks;
    await prisma.$disconnect();
    console.log("AEGIRON backend stopped.");
  } catch (error) {
    console.error("Failed to shut down cleanly:", error);
    process.exitCode = 1;
  }
}
process.once("SIGINT", () => {
  shutdown("SIGINT");
});

process.once("SIGTERM", () => {
  shutdown("SIGTERM");
});
