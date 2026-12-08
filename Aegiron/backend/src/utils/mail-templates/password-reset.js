import path from "node:path";
import { fileURLToPath } from "node:url";

const imagesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../frontend/assets/images",
);

export const passwordResetAssets = {
  robot: path.join(imagesDir, "robot/aegiron-robot-outline.png"),
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function buildPasswordResetEmail({ username, resetUrl }) {
  const safeName = escapeHtml(username || "operator");
  const safeUrl = escapeHtml(resetUrl);
  const subject = "VERNEX NEBORA · Secure password reset";
  const text = [
    `VERNEX NEBORA`,
    `Intelligent Robotic Reconnaissance Platform`,
    "",
    `Hello ${username || "operator"},`,
    "",
    "A password reset was requested for your VERNEX NEBORA account.",
    "This one-time link expires in 15 minutes:",
    resetUrl,
    "",
    "If you did not request this, ignore this message. Your credentials stay unchanged.",
    "",
    "Beyond Vision. Beyond Limits.",
    "© 2026 VERNEX NEBORA · GeomRavage",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${subject}</title>
  </head>
  <body style="margin:0;padding:0;background:#030b17;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#030b17;margin:0;padding:32px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:600px;max-width:600px;background:#050e1c;border:1px solid #1c3a63;">
            <tr>
              <td style="height:4px;background:#168bff;font-size:0;line-height:0;">&nbsp;</td>
            </tr>
            <tr>
              <td align="center" style="padding:36px 40px 12px;background:#050e1c;">
                <p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:22px;letter-spacing:0.42em;color:#eaf4ff;text-indent:0.42em;">VERNEX</p>
                <p style="margin:4px 0 0;font-family:Georgia,'Times New Roman',serif;font-size:13px;letter-spacing:0.5em;color:#7ec8ff;text-indent:0.5em;">NEBORA</p>
                <p style="margin:14px 0 0;font-family:'Segoe UI',Arial,sans-serif;font-size:10px;letter-spacing:0.28em;color:#8ea6c4;text-transform:uppercase;">Intelligent Robotic Reconnaissance Platform</p>
              </td>
            </tr>
            <tr>
              <td style="padding:8px 40px 0;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                  <tr>
                    <td style="height:1px;background:#1c3a63;font-size:0;line-height:0;">&nbsp;</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 40px 8px;font-family:'Segoe UI',Arial,sans-serif;color:#dce6f2;">
                <p style="margin:0;font-size:11px;letter-spacing:0.22em;color:#7ec8ff;text-transform:uppercase;">Account recovery</p>
                <p style="margin:10px 0 0;font-size:22px;line-height:1.3;color:#f2f7ff;font-weight:600;">Reset your command access</p>
                <p style="margin:14px 0 0;font-size:14px;line-height:1.7;color:#9eb0c4;">
                  Hello <strong style="color:#f2f7ff;">${safeName}</strong>.
                  We received a request to reset the password for your VERNEX NEBORA operator account.
                  Use the sealed control below. It is valid for <strong style="color:#7ec8ff;">15 minutes</strong> and can be used once.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 40px 8px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#071425;border:1px solid #168bff;">
                  <tr>
                    <td style="padding:28px 28px 24px;" align="center">
                      <p style="margin:0;font-family:'Segoe UI',Arial,sans-serif;font-size:10px;letter-spacing:0.28em;color:#7ec8ff;text-transform:uppercase;">Sealed reset link</p>
                      <p style="margin:10px 0 22px;font-family:'Segoe UI',Arial,sans-serif;font-size:13px;line-height:1.6;color:#9eb0c4;">
                        Authenticated one-time access to the VERNEX NEBORA control plane.
                      </p>
                      <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                        <tr>
                          <td align="center" bgcolor="#168bff" style="background:#168bff;">
                            <a href="${safeUrl}" style="display:inline-block;padding:14px 32px;font-family:'Segoe UI',Arial,sans-serif;font-size:13px;letter-spacing:0.16em;text-transform:uppercase;text-decoration:none;color:#ffffff;font-weight:700;">
                              Reset password
                            </a>
                          </td>
                        </tr>
                      </table>
                      <p style="margin:18px 0 0;font-family:'Segoe UI',Arial,sans-serif;font-size:11px;line-height:1.6;color:#6f8298;">
                        Expires in 15 minutes · single use
                      </p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:8px 40px 6px;">
                <img src="cid:vernex-robot" width="280" alt="VERNEX NEBORA quadruped" style="display:block;border:0;width:280px;max-width:100%;height:auto;opacity:0.88;" />
              </td>
            </tr>
            <tr>
              <td style="padding:4px 40px 28px;font-family:'Segoe UI',Arial,sans-serif;font-size:12px;line-height:1.7;color:#6f8298;">
                If you did not request this reset, ignore the message. No change is made until the sealed link is used.
              </td>
            </tr>
            <tr>
              <td style="padding:0 40px 32px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                  <tr>
                    <td style="height:1px;background:#1c3a63;font-size:0;line-height:0;">&nbsp;</td>
                  </tr>
                </table>
                <p style="margin:16px 0 0;font-family:Georgia,'Times New Roman',serif;font-size:13px;font-style:italic;color:#7ec8ff;">Beyond Vision. Beyond Limits.</p>
                <p style="margin:8px 0 0;font-family:'Segoe UI',Arial,sans-serif;font-size:11px;letter-spacing:0.08em;color:#6f8298;">© 2026 VERNEX NEBORA · GeomRavage</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return {
    subject,
    text,
    html,
    attachments: [
      {
        filename: "vernex-robot.png",
        path: passwordResetAssets.robot,
        cid: "vernex-robot",
      },
    ],
  };
}
