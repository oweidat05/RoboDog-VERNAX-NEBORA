import { createTransport } from "nodemailer";
import { writeFile } from "node:fs/promises";
import { buildPasswordResetEmail } from "./mail-templates/password-reset.js";

function getFrontendOrigin() {
  const origin = process.env.FRONTEND_ORIGIN?.trim();
  if (!origin) {
    throw new Error("FRONTEND_ORIGIN is required to build password-reset links.");
  }
  return origin.replace(/\/$/, "");
}

export function isSmtpConfigured() {
  return Boolean(process.env.SMTP_HOST?.trim());
}

function createSmtpTransport() {
  const host = process.env.SMTP_HOST?.trim();
  if (!host) {
    return null;
  }

  const port = Number(process.env.SMTP_PORT || "587");
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS ?? "";
  const ignoreTls = process.env.SMTP_IGNORE_TLS === "true";

  return createTransport({
    host,
    port,
    secure: process.env.SMTP_SECURE === "true",
    auth: user ? { user, pass } : undefined,
    ignoreTLS: ignoreTls,
    tls: {
      rejectUnauthorized: process.env.SMTP_TLS_REJECT !== "false",
    },
  });
}

export async function verifySmtpDelivery() {
  const transporter = createSmtpTransport();
  if (!transporter) {
    console.info("[mail] SMTP_HOST is unset; password-reset falls back to a local file.");
    return { configured: false, verified: false };
  }

  try {
    await transporter.verify();
    console.info(
      `[mail] SMTP ready at ${process.env.SMTP_HOST}:${process.env.SMTP_PORT || "587"}`,
    );
    return { configured: true, verified: true };
  } catch (error) {
    console.error("[mail] SMTP verify failed:", error.message || error);
    return { configured: true, verified: false, error: error.message };
  }
}

export async function sendPasswordResetEmail({ to, resetUrl, username }) {
  const message = buildPasswordResetEmail({ username, resetUrl });
  const from =
    process.env.SMTP_FROM?.trim() ||
    process.env.SMTP_USER?.trim() ||
    "VERNEX NEBORA <noreply@vernex.local>";

  const transporter = createSmtpTransport();
  if (transporter) {
    const info = await transporter.sendMail({
      from,
      to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      attachments: message.attachments,
    });
    console.info(`[mail] SMTP accepted reset for ${to} id=${info.messageId || "?"}`);
    return { delivery: "smtp", resetUrl, messageId: info.messageId || null };
  }

  const outPath =
    process.env.PASSWORD_RESET_DEV_FILE?.trim() ||
    "/tmp/aegiron-last-reset-link.txt";
  const payload = [
    `to=${to}`,
    `username=${username}`,
    `resetUrl=${resetUrl}`,
    `subject=${message.subject}`,
    `createdAt=${new Date().toISOString()}`,
    "",
  ].join("\n");
  await writeFile(outPath, payload, "utf8");
  console.info(
    `[password-reset] SMTP not configured. Dev reset link for ${to} written to ${outPath}`,
  );
  console.info(`[password-reset] ${resetUrl}`);
  return { delivery: "dev-file", resetUrl, outPath };
}

export function buildPasswordResetUrl(rawToken) {
  const origin = getFrontendOrigin();
  return `${origin}/reset-password.html?token=${encodeURIComponent(rawToken)}`;
}
