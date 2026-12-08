import { createRobotSlamMap as createMap, getLatestRobotSlamMap as getLatestMap } from "../services/slam-map.service.js";

export async function createRobotSlamMap(request, response, next) {
  try {
    const { map, wasCreated } = await createMap(request.params.robotId, request.body);
    return response.status(wasCreated ? 201 : 200).json({ map });
  } catch (error) { return next(error); }
}

export async function getLatestRobotSlamMap(request, response, next) {
  try {
    return response.status(200).json(await getLatestMap(request.params.robotId));
  } catch (error) { return next(error); }
}
