import { getRobots as getRobotsService } from "../services/robot.service.js";

export async function getRobots(request, response, next) {
  try {
    const robots = await getRobotsService();

    return response.status(200).json({
      robots: robots,
    });
  } catch (error) {
    return next(error);
  }
}
