import assert from "node:assert/strict";
import test from "node:test";
import { authRouter } from "../src/routes/auth.routes.js";
import {
  requireAuth,
  requirePasswordChangeCompleted,
  optionalAuth,
} from "../src/middleware/auth.middleware.js";
import { requireAdmin } from "../src/middleware/authorization.middleware.js";
import { robotRouter } from "../src/routes/robot.routes.js";

function routeByPath(router, path, method) {
  const layer = router.stack.find(
    (entry) =>
      entry.route?.path === path &&
      (!method || entry.route.methods[method.toLowerCase()]),
  );
  assert.ok(layer, `Route ${path} was not found.`);
  return layer.route;
}

function runPasswordGuard(mustChangePassword) {
  let nextCalled = false;
  let statusCode;
  let responseBody;
  const response = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };

  requirePasswordChangeCompleted(
    {
      auth: {
        user: {
          mustChangePassword,
        },
      },
    },
    response,
    () => {
      nextCalled = true;
    },
  );

  return { nextCalled, statusCode, responseBody };
}

function runAuthorizationHandler(handler, role) {
  let nextCalled = false;
  let statusCode;
  const response = {
    status(code) {
      statusCode = code;
      return this;
    },
    json() {
      return this;
    },
  };

  handler(
    {
      auth: role === undefined ? undefined : { user: { role } },
    },
    response,
    () => {
      nextCalled = true;
    },
  );

  return { nextCalled, statusCode };
}

test("password-change guard blocks temporary-password sessions", () => {
  const result = runPasswordGuard(true);

  assert.equal(result.nextCalled, false);
  assert.equal(result.statusCode, 403);
  assert.deepEqual(result.responseBody, {
    error: {
      code: "PASSWORD_CHANGE_REQUIRED",
      message: "Password change required before accessing this resource.",
    },
  });
});

test("password-change guard allows completed sessions", () => {
  for (const mustChangePassword of [false, undefined]) {
    const result = runPasswordGuard(mustChangePassword);
    assert.equal(result.nextCalled, true);
    assert.equal(result.statusCode, undefined);
    assert.equal(result.responseBody, undefined);
  }
});

test("auth routes keep first-login exceptions unguarded", () => {
  const login = routeByPath(authRouter, "/login", "POST");
  const me = routeByPath(authRouter, "/me", "GET");
  const logout = routeByPath(authRouter, "/logout", "POST");
  const changePassword = routeByPath(
    authRouter,
    "/change-password",
    "POST",
  );

  assert.equal(me.stack[0].handle, requireAuth);
  assert.equal(logout.stack[0].handle, requireAuth);
  assert.equal(changePassword.stack[0].handle, requireAuth);
  assert.equal(
    changePassword.stack.some(
      (entry) => entry.handle === requirePasswordChangeCompleted,
    ),
    false,
  );
  assert.equal(
    login.stack.some(
      (entry) => entry.handle === requirePasswordChangeCompleted,
    ),
    false,
  );
});

test("normal auth and robot routes require a completed password change", () => {
  for (const [path, method] of [
    ["/users", "GET"],
    ["/users", "POST"],
    ["/users/:id/status", "PATCH"],
    ["/users/:id/reset-password", "POST"],
    ["/users/:id", "DELETE"],
  ]) {
    const route = routeByPath(authRouter, path, method);
    assert.equal(route.stack[0].handle, requireAuth);
    assert.equal(route.stack[1].handle, requirePasswordChangeCompleted);
  }

  const robotRoutes = robotRouter.stack.filter((entry) => entry.route);
  assert.equal(robotRoutes.length, 19);
  const snapshotWrite = routeByPath(robotRouter, "/:robotId/detections/:detectionId/snapshot", "POST");
  assert.equal(snapshotWrite.stack[3].handle.name, "jsonParser");
  const slamWrite = routeByPath(robotRouter, "/:robotId/slam/maps", "POST");
  assert.equal(slamWrite.stack[3].handle.name, "jsonParser");
  assert.ok(routeByPath(robotRouter, "/:robotId/slam/maps/latest", "GET"));
  assert.ok(routeByPath(robotRouter, "/:robotId/alerts/:alertId/snapshot", "GET"));
  assert.ok(routeByPath(robotRouter, "/:robotId/alerts/:alertId/reviews", "POST"));
  assert.ok(routeByPath(robotRouter, "/:robotId/alerts/:alertId/reviews/:reviewId", "PATCH"));
  assert.ok(routeByPath(robotRouter, "/:robotId/detections", "POST"));
  assert.ok(routeByPath(robotRouter, "/:robotId/alerts", "GET"));
  assert.ok(routeByPath(robotRouter, "/:robotId/alerts/:alertId", "GET"));
  assert.ok(routeByPath(robotRouter, "/:robotId/cameras", "GET"));
  assert.ok(routeByPath(robotRouter, "/:robotId/cameras/:cameraId/stream", "GET"));
  for (const entry of robotRoutes) {
    const isDeviceIngest =
      entry.route.path === "/:robotId/telemetry/samples" &&
      entry.route.methods.post;
    if (isDeviceIngest) {
      assert.equal(entry.route.stack[0].handle, optionalAuth);
      continue;
    }
    assert.equal(entry.route.stack[0].handle, requireAuth);
    assert.equal(
      entry.route.stack[1].handle,
      requirePasswordChangeCompleted,
    );

    const authorizationHandler = entry.route.stack[2].handle;
    if (entry.route.methods.get) {
      for (const role of ["root", "admin", "operator", "viewer"]) {
        assert.equal(runAuthorizationHandler(authorizationHandler, role).nextCalled, true);
      }
      for (const role of ["user", undefined]) {
        const result = runAuthorizationHandler(authorizationHandler, role);
        assert.equal(result.nextCalled, false);
        assert.equal(result.statusCode, 403);
      }
    } else {
      assert.equal(authorizationHandler, requireAdmin);
      for (const role of ["root", "admin"]) {
        assert.equal(runAuthorizationHandler(authorizationHandler, role).nextCalled, true);
      }
      for (const role of ["operator", "viewer", "user", undefined]) {
        const result = runAuthorizationHandler(authorizationHandler, role);
        assert.equal(result.nextCalled, false);
        assert.equal(result.statusCode, 403);
      }
    }
  }
});
