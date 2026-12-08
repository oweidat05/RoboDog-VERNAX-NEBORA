export const ADMIN_ROLE = "admin";
export const ROOT_ROLE = "root";
export const OPERATOR_ROLE = "operator";
export const VIEWER_ROLE = "viewer";
export const USER_ROLE = "user";

export const PERMISSIONS = Object.freeze({
  USER_MANAGEMENT_VIEW: "users:view",
  USER_MANAGEMENT_CREATE: "users:create",
  USER_MANAGEMENT_STATUS: "users:status",
  USER_MANAGEMENT_RESET_PASSWORD: "users:reset-password",
  USER_MANAGEMENT_DELETE: "users:delete",
  ROBOT_READ: "robot:read",
});

const rootUserManagementPermissions = Object.freeze([
  PERMISSIONS.USER_MANAGEMENT_VIEW,
  PERMISSIONS.USER_MANAGEMENT_CREATE,
  PERMISSIONS.USER_MANAGEMENT_STATUS,
  PERMISSIONS.USER_MANAGEMENT_RESET_PASSWORD,
  PERMISSIONS.USER_MANAGEMENT_DELETE,
]);

export const ROLE_PERMISSIONS = Object.freeze({
  [ROOT_ROLE]: Object.freeze([
    ...rootUserManagementPermissions,
    PERMISSIONS.ROBOT_READ,
  ]),
  [ADMIN_ROLE]: Object.freeze([PERMISSIONS.ROBOT_READ]),
  [OPERATOR_ROLE]: Object.freeze([PERMISSIONS.ROBOT_READ]),
  [VIEWER_ROLE]: Object.freeze([PERMISSIONS.ROBOT_READ]),
  [USER_ROLE]: Object.freeze([]),
});

const permissionMessages = Object.freeze({
  [PERMISSIONS.USER_MANAGEMENT_VIEW]: "Root administrator access required.",
  [PERMISSIONS.USER_MANAGEMENT_CREATE]: "Root administrator access required.",
  [PERMISSIONS.USER_MANAGEMENT_STATUS]: "Root administrator access required.",
  [PERMISSIONS.USER_MANAGEMENT_RESET_PASSWORD]:
    "Root administrator access required.",
  [PERMISSIONS.USER_MANAGEMENT_DELETE]: "Root administrator access required.",
  [PERMISSIONS.ROBOT_READ]: "Robot read access required.",
});

const knownPermissions = new Set(Object.values(PERMISSIONS));

function normalizeRole(role) {
  return String(role || "").trim().toLowerCase();
}

function forbidden(message) {
  return {
    error: {
      code: "FORBIDDEN",
      message,
    },
  };
}

export function hasPermission(role, permission) {
  const normalizedRole = normalizeRole(role);
  return ROLE_PERMISSIONS[normalizedRole]?.includes(permission) === true;
}

export function requirePermission(permission) {
  if (!knownPermissions.has(permission)) {
    throw new Error(`Unknown authorization permission: ${String(permission)}`);
  }

  return (request, response, next) => {
    const authenticatedRole = request.auth?.user?.role;

    if (!hasPermission(authenticatedRole, permission)) {
      return response.status(403).json(
        forbidden(permissionMessages[permission] || "Permission denied."),
      );
    }

    return next();
  };
}

export function requireRole(...allowedRoles) {
  return createRoleMiddleware(
    allowedRoles,
    `Required role: ${allowedRoles.join(", ")}.`,
  );
}

function createRoleMiddleware(allowedRoles, message) {
  const normalizedAllowedRoles = new Set(
    allowedRoles.map((role) => normalizeRole(role)),
  );

  return (request, response, next) => {
    const authenticatedRole = normalizeRole(request.auth?.user?.role);

    if (!normalizedAllowedRoles.has(authenticatedRole)) {
      return response.status(403).json(forbidden(message));
    }

    return next();
  };
}

const requireAdminRole = createRoleMiddleware(
  [ADMIN_ROLE, ROOT_ROLE],
  "Administrator access required.",
);
const requireRootRole = createRoleMiddleware(
  [ROOT_ROLE],
  "Root administrator access required.",
);

// Backward-compatible wrappers for code that still imports the old guards.
export function requireAdmin(request, response, next) {
  return requireAdminRole(request, response, next);
}

export function requireRoot(request, response, next) {
  return requireRootRole(request, response, next);
}
