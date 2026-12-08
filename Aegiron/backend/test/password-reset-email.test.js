import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
let transports, writes, logs;
mock.module("nodemailer", { namedExports: { createTransport(options) {
  transports.push(options); return { async verify() {}, async sendMail(message) { transports.push(message); } };
} } });
mock.module("node:fs/promises", { namedExports: {
  async mkdtemp(prefix) { return prefix + "synthetic-private"; },
  async writeFile(...args) { writes.push(args); },
} });
const { buildPasswordResetUrl, sendPasswordResetEmail, verifySmtpDelivery } = await import("../src/utils/email.js");
beforeEach((t) => {
  transports = []; writes = []; logs = [];
  const names = ["SMTP_HOST", "FRONTEND_BASE_URL", "PASSWORD_RESET_DEV_FILE", "FRONTEND_ORIGIN", "NODE_ENV"];
  const prior = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  t.after(() => { for (const name of names) {
    if (prior[name] === undefined) delete process.env[name]; else process.env[name] = prior[name];
  } });
  for (const name of names) delete process.env[name];
  process.env.FRONTEND_ORIGIN = "http://127.0.0.1:5500";
  process.env.NODE_ENV = "test";
  t.mock.method(console, "info", (...args) => logs.push(args.join(" ")));
});
test("reset URLs preserve the explicit frontend directory and encode the bearer token", () => {
  process.env.FRONTEND_BASE_URL = "http://127.0.0.1:5500/Aegiron/frontend";
  assert.equal(buildPasswordResetUrl("a+b&c"), "http://127.0.0.1:5500/Aegiron/frontend/reset-password.html?token=a%2Bb%26c");
  for (const base of ["https://other.test/frontend/", "javascript:alert(1)", "http://user:pass@127.0.0.1:5500/"]) {
    process.env.FRONTEND_BASE_URL = base;
    assert.throws(() => buildPasswordResetUrl("secret"));
  }
});
test("SMTP calls are bounded and transport success does not log reset tokens or recipients", async () => {
  process.env.SMTP_HOST = "mock.invalid";
  await verifySmtpDelivery();
  await sendPasswordResetEmail({ to: "private@example.test", username: "fixture", resetUrl: "https://example.test/?token=secret" });
  assert.equal(transports[0].connectionTimeout, 5000); assert.equal(transports[0].greetingTimeout, 5000);
  assert.equal(transports[0].socketTimeout, 10000); assert.equal(writes.length, 0);
  assert.equal(logs.join(" ").includes("secret"), false); assert.equal(logs.join(" ").includes("private@example.test"), false);
});
test("development fallback writes only a private token file and production refuses fallback", async () => {
  await sendPasswordResetEmail({ to: "private@example.test", username: "fixture", resetUrl: "https://example.test/?token=secret" });
  assert.equal(writes.length, 1); assert.equal(writes[0][2].mode, 0o600); assert.equal(writes[0][2].flag, "wx");
  assert.equal(logs.join(" ").includes("secret"), false);
  process.env.NODE_ENV = "production";
  await assert.rejects(sendPasswordResetEmail({ to: "x", resetUrl: "secret" }), /SMTP is required/);
  assert.equal(writes.length, 1);
});
