import { prisma } from "../config/database.js";

function asIp(value) {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 45) : null;
}

function asUserAgent(value) {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 512) : null;
}

export function clientIpFromRequest(request) {
  const forwarded = request.headers?.["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return asIp(forwarded.split(",")[0]);
  }
  return asIp(request.ip || request.socket?.remoteAddress || "");
}

export async function writeAuditLog({
  actorKind = "USER",
  actorUserId = null,
  action,
  targetType = null,
  targetId = null,
  clientIp = null,
  userAgent = null,
  metadata = {},
} = {}) {
  if (typeof action !== "string" || action.trim().length === 0) {
    return null;
  }

  try {
    return await prisma.auditLog.create({
      data: {
        actorKind,
        actorUserId,
        action: action.trim().slice(0, 100),
        targetType: targetType ? String(targetType).slice(0, 50) : null,
        targetId: targetId ? String(targetId).slice(0, 100) : null,
        clientIp: asIp(clientIp),
        userAgent: asUserAgent(userAgent),
        metadata:
          metadata && typeof metadata === "object" && !Array.isArray(metadata)
            ? metadata
            : {},
      },
    });
  } catch (error) {
    console.error("Failed to write audit log:", error);
    return null;
  }
}

export async function writeAuditFromRequest(request, fields) {
  return writeAuditLog({
    ...fields,
    actorUserId: fields.actorUserId ?? request.auth?.user?.id ?? null,
    actorKind: fields.actorKind ?? (request.auth?.user?.id ? "USER" : "ANONYMOUS"),
    clientIp: clientIpFromRequest(request),
    userAgent: request.get?.("user-agent") || request.headers?.["user-agent"],
  });
}
