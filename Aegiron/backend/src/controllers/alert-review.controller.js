import {
  startRobotAlertReview as startRobotAlertReviewService,
  updateRobotAlertReview as updateRobotAlertReviewService,
} from "../services/alert-review.service.js";

export async function startRobotAlertReview(request, response, next) {
  try {
    const result = await startRobotAlertReviewService(
      request.params.robotId, request.params.alertId, request.auth.user.id, request.body,
    );
    return response.status(result.wasCreated ? 201 : 200).json(result);
  } catch (error) { return next(error); }
}
export async function updateRobotAlertReview(request, response, next) {
  try {
    const result = await updateRobotAlertReviewService(
      request.params.robotId, request.params.alertId, request.params.reviewId, request.auth.user.id, request.body,
    );
    return response.status(200).json(result);
  } catch (error) { return next(error); }
}
