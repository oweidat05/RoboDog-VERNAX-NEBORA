import { prisma } from "../config/database.js";

export async function getRobots() {
  const robots = await prisma.robot.findMany({
    select: {
      id: true,
      code: true,
      name: true,
    },
    orderBy: {
      code: "asc",
    },
  });

  return robots;
}
