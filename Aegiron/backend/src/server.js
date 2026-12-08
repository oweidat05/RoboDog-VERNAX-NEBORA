import "dotenv/config";
import { app } from "./app.js";
import { prisma } from "./config/database.js";
import { readLocalHealthMonitorConfig } from "./config/local-health-monitor.js";
import { createLocalHealthDatabase } from "./config/local-health-database.js";
import { createLocalHealthMonitor } from "./services/local-health-monitor.js";
import { createRobotSystemStatusSnapshot } from "./services/system-status.service.js";

const host = process.env.SERVER_HOST?.trim() || "127.0.0.1";
const port = Number(process.env.SERVER_PORT || "3000");

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("SERVER_PORT must be an integer between 1 and 65535.");
}
const healthConfig = readLocalHealthMonitorConfig();
let healthMonitor;
let healthDatabase;
let isShuttingDown = false;
const server = app.listen(port, host, () => {
  console.log(`AEGIRON backend listening on http://${host}:${port}`);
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
