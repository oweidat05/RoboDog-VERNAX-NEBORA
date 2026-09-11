export const ADMIN_ROLE = "admin";

export function requireAdmin(request, response, next) {
  const role = String(request.auth?.user?.role || "").toLowerCase();

  if (role !== ADMIN_ROLE) {
    return response.status(403).json({
      error: {
        code: "FORBIDDEN",
        message: "Administrator access required.",
      },
    });
  }

  return next();
}
