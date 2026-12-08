import { prisma } from "../config/database.js";
import { isUuid } from "../utils/uuid.js";

export async function getRobotCameras(robotId) {
  if (!isUuid(robotId)) {
    const error = new Error("Invalid robot ID.");
    error.status = 400;
    throw error;
  }
  const robot = await prisma.robot.findUnique({
    where: {
      id: robotId,
    },
    select: {
      id: true,
    },
  });

  if (!robot) {
    const error = new Error("Robot not found.");
    error.status = 404;
    throw error;
  }
  const cameras = await prisma.camera.findMany({
    where: {
      robotId: robot.id,
    },
    select: {
      id: true,
      code: true,
      name: true,
    },
    orderBy: {
      code: "asc",
    },
  });
    return {
    cameras,
  };
}
