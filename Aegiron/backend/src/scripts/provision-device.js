import "dotenv/config";
import { prisma } from "../config/database.js";
import { provisionRobotDeviceToken } from "../services/device-auth.service.js";

try {
  const result = await provisionRobotDeviceToken(process.env.ROBOT_ID, process.env.ROBOT_DEVICE_TOKEN, {
    allowRotation: process.argv.includes("--rotate"),
  });
  console.info(result.changed ? "Device credential configured." : "Device credential unchanged.");
} catch (error) {
  console.error("Device provisioning failed:", error.status ?? "internal");
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
