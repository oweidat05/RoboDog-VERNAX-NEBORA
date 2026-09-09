import { randomBytes, createHash } from "node:crypto";

const SESSION_TOKEN_BYTES = 32;


export function createSessionToken() {
  return randomBytes(SESSION_TOKEN_BYTES).toString("base64url");
}
export function hashSessionToken(token) {
  if (typeof token !== "string") {
    throw new TypeError("Session token must be a string.");
  }

  return createHash("sha256")
    .update(token, "utf8")
    .digest("hex");
}