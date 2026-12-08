import "dotenv/config";
import { prisma } from "../config/database.js";
import { hashPassword } from "../utils/password.js";
import {
  provisionRobotDeviceToken,
} from "../services/device-auth.service.js";

async function main() {
  const adminUsername = process.env.ADMIN_USERNAME?.trim().toLowerCase();
  const adminDisplayName = process.env.ADMIN_DISPLAY_NAME?.trim();
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminUsername || !adminDisplayName || !adminPassword) {
    throw new Error(
      "ADMIN_USERNAME, ADMIN_DISPLAY_NAME, and ADMIN_PASSWORD are required.",
    );
  }
  const adminPasswordHash = await hashPassword(adminPassword);
  const adminEmail =
    process.env.ADMIN_EMAIL?.trim().toLowerCase() || "admin@aegiron.local";
  await prisma.user.upsert({
    where: {
      username: adminUsername,
    },
    update: {
      displayName: adminDisplayName,
      email: adminEmail,
      role: "ADMIN",
      isActive: true,
    },
    create: {
      username: adminUsername,
      displayName: adminDisplayName,
      email: adminEmail,
      passwordHash: adminPasswordHash,
      role: "ADMIN",
      isActive: true,
    },
  });

  const rootUsername = process.env.ROOT_USERNAME?.trim().toLowerCase();
  const rootDisplayName = process.env.ROOT_DISPLAY_NAME?.trim();
  const rootPassword = process.env.ROOT_PASSWORD;
  if (rootUsername && rootDisplayName && rootPassword) {
    const rootPasswordHash = await hashPassword(rootPassword);
    const rootEmail =
      process.env.ROOT_EMAIL?.trim().toLowerCase() || "root@aegiron.local";
    await prisma.user.upsert({
      where: {
        username: rootUsername,
      },
      update: {
        displayName: rootDisplayName,
        email: rootEmail,
        role: "ROOT",
        isActive: true,
      },
      create: {
        username: rootUsername,
        displayName: rootDisplayName,
        email: rootEmail,
        passwordHash: rootPasswordHash,
        role: "ROOT",
        isActive: true,
      },
    });
  }
  const presentedDeviceToken =
    process.env.ROBOT_DEVICE_TOKEN?.trim();
  if (presentedDeviceToken && presentedDeviceToken.length < 16) {
    throw new Error("ROBOT_DEVICE_TOKEN must contain at least 16 characters.");
  }
  const robot = await prisma.robot.upsert({
    where: {
      code: "AEGIRON-01",
    },
    update: {
      name: "AEGIRON Robot 01",
    },
    create: {
      code: "AEGIRON-01",
      name: "AEGIRON Robot 01",
    },
  });
  if (presentedDeviceToken) {
    await provisionRobotDeviceToken(robot.id, presentedDeviceToken);
  }
  console.info(`[seed] Robot ${robot.code}: ${presentedDeviceToken
    ? "explicit device token configured" : "existing device token preserved; use device:provision for initial provisioning"}.`);
  const camera = await prisma.camera.upsert({
    where: {
      code: "ESP32-CAM-01",
    },
    update: {
      name: "ESP32-CAM",
      robotId: robot.id,
    },
    create: {
      code: "ESP32-CAM-01",
      name: "ESP32-CAM",
      robotId: robot.id,
    },
  });
  const tags = [
    {
      key: "unauthorized-access",
      name: "Unauthorized Access",
    },
    {
      key: "restricted-area",
      name: "Restricted Area",
    },
  ];
  for (const tag of tags) {
    await prisma.tag.upsert({
      where: {
        key: tag.key,
      },
      update: {
        name: tag.name,
        isActive: true,
      },
      create: {
        key: tag.key,
        name: tag.name,
        isActive: true,
      },
    });
  }
  const subsystems = [
    {
      code: "robot-controller",
      name: "Robot Controller",
      description: "Main robot control unit",
      robotId: robot.id,
      isCritical: true,
      displayOrder: 1,
    },
    {
      code: "controller-link",
      name: "Controller Link",
      description: "Wireless communication link",
      robotId: robot.id,
      isCritical: true,
      displayOrder: 2,
    },
    {
      code: "esp32-cam",
      name: "ESP32-CAM",
      description: "Live camera source",
      robotId: robot.id,
      isCritical: true,
      displayOrder: 3,
    },
    {
      code: "ultrasonic-sensors",
      name: "Ultrasonic Sensors",
      description: "Four-direction obstacle sensing",
      robotId: robot.id,
      isCritical: true,
      displayOrder: 4,
    },
    {
      code: "ai-worker",
      name: "AI Worker",
      description: "Detection model inference service",
      robotId: null,
      isCritical: true,
      displayOrder: 5,
    },
    {
      code: "backend-server",
      name: "Backend Server",
      description: "API and core services",
      robotId: null,
      isCritical: true,
      displayOrder: 6,
    },
    {
      code: "database",
      name: "Database",
      description: "PostgreSQL data storage",
      robotId: null,
      isCritical: true,
      displayOrder: 7,
    },
    {
      code: "storage",
      name: "Storage",
      description: "Captured media storage",
      robotId: null,
      isCritical: false,
      displayOrder: 8,
    },
    {
      code: "gps-sensor",
      name: "GPS Sensor",
      description: "Robot location tracking",
      robotId: robot.id,
      isCritical: false,
      displayOrder: 9,
    },
    {
      code: "network-health",
      name: "Network Health",
      description: "System connectivity monitor",
      robotId: null,
      isCritical: true,
      displayOrder: 10,
    },
  ];
  for (const subsystem of subsystems) {
    await prisma.subsystem.upsert({
      where: {
        code: subsystem.code,
      },
      update: {
        name: subsystem.name,
        description: subsystem.description,
        robotId: subsystem.robotId,
        isCritical: subsystem.isCritical,
        displayOrder: subsystem.displayOrder,
        isActive: true,
      },
      create: {
        code: subsystem.code,
        name: subsystem.name,
        description: subsystem.description,
        robotId: subsystem.robotId,
        isCritical: subsystem.isCritical,
        displayOrder: subsystem.displayOrder,
        isActive: true,
      },
    });
  }
}
try {
  await main();
  console.log("Seed completed successfully.");
} catch (error) {
  console.error("Seed failed.", { status: error.status ?? 500 });
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
