export const ADMIN_ROLE = "admin";
export const ROOT_ROLE = "root";

export function requireAdmin(request, response, next) {
  const role = String(request.auth?.user?.role || "").toLowerCase();

  if (role !== ADMIN_ROLE && role !== ROOT_ROLE) {
    return response.status(403).json({
      error: {
        code: "FORBIDDEN",
        message: "Administrator access required.",
      },
    });
  }

  return next();
}

export function requireRoot(request, response, next) {
  const role = String(request.auth?.user?.role || "").toLowerCase();

  if (role !== ROOT_ROLE) {
    return response.status(403).json({
      error: {
        code: "FORBIDDEN",
        message: "Root administrator access required.",
      },
    });
  }

  return next();
}

