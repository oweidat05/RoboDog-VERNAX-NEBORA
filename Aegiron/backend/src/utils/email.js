import { createTransport } from "nodemailer";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildPasswordResetEmail } from "./mail-templates/password-reset.js";

function getFrontendBaseUrl() {
  const configuredOrigin = process.env.FRONTEND_ORIGIN?.trim();
  if (!configuredOrigin) throw new Error("FRONTEND_ORIGIN is required to build password-reset links.");
  const origin = new URL(configuredOrigin);
  const base = new URL(process.env.FRONTEND_BASE_URL?.trim() || origin.origin + "/");
  if (!["http:", "https:"].includes(base.protocol) || origin.origin !== base.origin
    || origin.username || origin.password || base.username || base.password || base.search || base.hash) {
    throw new Error("FRONTEND_BASE_URL must be a same-origin HTTP(S) frontend directory.");
  }
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  return base;
}
export function isSmtpConfigured() { return Boolean(process.env.SMTP_HOST?.trim()); }
function createSmtpTransport() {
  const host = process.env.SMTP_HOST?.trim();
  if (!host) return null;
  return createTransport({
    host, port: Number(process.env.SMTP_PORT || "587"), secure: process.env.SMTP_SECURE === "true",
    auth: process.env.SMTP_USER?.trim() ? { user: process.env.SMTP_USER.trim(), pass: process.env.SMTP_PASS ?? "" } : undefined,
    ignoreTLS: process.env.SMTP_IGNORE_TLS === "true",
    tls: { rejectUnauthorized: process.env.SMTP_TLS_REJECT !== "false" },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000,
  });
}
export async function verifySmtpDelivery() {
  const transporter = createSmtpTransport();
  if (!transporter) {
    console.info("[mail] SMTP is unset; development delivery is file-based outside production.");
    return { configured: false, verified: false };
  }
  try {
    await transporter.verify();
    console.info("[mail] SMTP transport verified.");
    return { configured: true, verified: true };
  } catch {
    console.error("[mail] SMTP verification failed.");
    return { configured: true, verified: false };
  }
}
export async function sendPasswordResetEmail({ to, resetUrl, username }) {
  const message = buildPasswordResetEmail({ username, resetUrl });
  const from = process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim() || "VERNEX NEBORA <noreply@vernex.local>";
  const transporter = createSmtpTransport();
  if (transporter) {
    await transporter.sendMail({ from, to, ...message });
    console.info("[mail] Password-reset message accepted by SMTP.");
    return { delivery: "smtp" };
  }
  if (process.env.NODE_ENV === "production") throw new Error("SMTP is required for production password reset.");
  const configuredFile = process.env.PASSWORD_RESET_DEV_FILE?.trim();
  const outPath = configuredFile || path.join(await mkdtemp(path.join(tmpdir(), "aegiron-reset-")), "reset-link.txt");
  await writeFile(outPath, [
    `to=${to}`, `username=${username}`, `resetUrl=${resetUrl}`,
    `subject=${message.subject}`, `createdAt=${new Date().toISOString()}`, "",
  ].join("\n"), { encoding: "utf8", mode: 0o600, flag: configuredFile ? "w" : "wx" });
  console.info("[password-reset] Development message saved to a private file.");
  return { delivery: "dev-file", outPath };
}
export function buildPasswordResetUrl(rawToken) {
  const url = new URL("reset-password.html", getFrontendBaseUrl());
  url.searchParams.set("token", rawToken);
  return url.href;
}
