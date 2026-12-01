import "dotenv/config";
import { app } from "./app.js";
import { prisma } from "./config/database.js";
import { purgeExpiredDeletedUsers } from "./services/auth.service.js";
import { verifySmtpDelivery } from "./utils/email.js";

const host = process.env.SERVER_HOST?.trim() || "127.0.0.1";
const port = Number(process.env.SERVER_PORT || "3000");

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("SERVER_PORT must be an integer between 1 and 65535.");
}
const server = app.listen(port, host, () => {
  console.log(`VERNEX NEBORA backend listening on http://${host}:${port}`);
  purgeExpiredDeletedUsers().catch((error) => {
    console.error("Failed to purge expired deleted users:", error);
  });
  verifySmtpDelivery().catch((error) => {
    console.error("SMTP startup check failed:", error);
  });
});
let isShuttingDown = false;

async function shutdown(signal) {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;
  console.log(`Received ${signal}. Shutting down...`);
  try {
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
