import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { assertOwnedDirectory, assertServerIdentity, manifestFile, tempPrefix,
  verifyTestTarget, writeManifest } from "./support/owned-postgres.js";

const backend = fileURLToPath(new URL("../", import.meta.url));
const integration = path.join(backend, "test", "integration");
const available = fs.readdirSync(integration).filter(name => name.endsWith(".test.js")).sort();
const selected = process.argv.length > 2 ? process.argv.slice(2) : available;
assert.ok(selected.every(file => available.includes(file)), "Select PostgreSQL test files by their integration filename.");
assert.ok(fs.existsSync(path.join(backend, "generated/prisma/client.ts")), "Generate the Prisma client before running PostgreSQL tests.");

const windows = process.platform === "win32";
const executableSuffix = windows ? ".exe" : "";
const host = "127.0.0.1";
const adminRole = "aegiron_test_bootstrap";
const role = "aegiron_test";
const tag = randomBytes(8).toString("hex");
const clusterName = "aegiron-pg-" + tag;
const database = role + "_" + tag;

function capture(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: backend, encoding: "utf8", windowsHide: true, timeout: 120_000, maxBuffer: 16 * 1024 * 1024, ...options,
  });
  if (result.error) throw result.error;
  return result;
}

function locatePostgres() {
  if (process.env.AEGIRON_TEST_PG_BIN) return path.resolve(process.env.AEGIRON_TEST_PG_BIN);
  if (windows) return "C:/Program Files/PostgreSQL/18/bin";
  const result = capture("pg_config", ["--bindir"]);
  assert.equal(result.status, 0, "Install PostgreSQL binaries or set AEGIRON_TEST_PG_BIN.");
  return result.stdout.trim();
}

function locatePython() {
  const command = process.env.AEGIRON_TEST_PYTHON || (windows ? "python" : "python3");
  const result = capture(command, ["-c", "import sys; assert sys.version_info >= (3, 10); print(sys.executable)"]);
  assert.equal(result.status, 0, "Install Python 3.10 or newer, or set AEGIRON_TEST_PYTHON.");
  return result.stdout.trim();
}

const bin = locatePostgres();
const python = locatePython();
const postgres = name => path.join(bin, name + executableSuffix);
for (const binary of ["initdb", "pg_ctl", "pg_controldata"]) {
  assert.ok(fs.existsSync(postgres(binary)), "Missing PostgreSQL binary " + postgres(binary));
}

const listener = createServer();
const port = await new Promise((resolve, reject) => {
  listener.once("error", reject);
  listener.listen(0, host, () => {
    const { port: selectedPort } = listener.address();
    listener.close(error => error ? reject(error) : resolve(selectedPort));
  });
});
assert.ok(port >= 10000, "The isolated PostgreSQL listener requires a high port.");

const root = assertOwnedDirectory(fs.mkdtempSync(path.join(tmpdir(), tempPrefix)));
const data = path.join(root, "data");
const passwordFile = path.join(root, "init-password.txt");
const controlLog = path.join(root, "postgres-control.log");
const serverLog = path.join(root, "postgres.log");
const adminPassword = randomBytes(32).toString("hex");
const password = randomBytes(32).toString("hex");
const connectionString = "postgresql://" + role + ":" + password + "@" + host + ":" + port + "/" + database;

function postgresControl(name, args) {
  const log = fs.openSync(controlLog, "a");
  try {
    const result = capture(postgres(name), args, {
      stdio: ["ignore", log, log], env: { ...process.env, LC_ALL: "C" }, timeout: 45_000,
    });
    assert.equal(result.status, 0, name + " failed.\n" + fs.readFileSync(controlLog, "utf8").slice(-2400));
  } finally {
    fs.closeSync(log);
  }
}

function projectCommand(args, env, label) {
  const result = capture(process.execPath, args, { env });
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  assert.equal(result.status, 0, label + " failed.");
  return result.stdout;
}

let interrupted = false;
function interrupt() { interrupted = true; }
async function checkInterruption() {
  await nextTurn();
  assert.ok(!interrupted, "PostgreSQL tests were interrupted.");
}
process.on("SIGINT", interrupt);
process.on("SIGTERM", interrupt);

try {
  fs.writeFileSync(passwordFile, adminPassword + "\n", { mode: 0o600 });
  postgresControl("initdb", ["-D", data, "--username=" + adminRole, "--pwfile=" + passwordFile,
    "--auth=scram-sha-256", "--encoding=UTF8", "--locale=C"]);
  fs.unlinkSync(passwordFile);
  const control = capture(postgres("pg_controldata"), ["-D", data], { env: { ...process.env, LC_ALL: "C" } });
  assert.equal(control.status, 0, "Could not inspect the newly created cluster.");
  const systemIdentifier = control.stdout.match(/Database system identifier:\s*(\d+)/)?.[1];
  assert.ok(systemIdentifier);
  postgresControl("pg_ctl", ["start", "-D", data, "-l", serverLog, "-w", "-t", "30", "-o",
    "-h " + host + " -p " + port + " -c unix_socket_directories= -c cluster_name=" + clusterName
    + " -c timezone=UTC -c log_min_error_statement=panic"]);
  await checkInterruption();

  const pid = Number(fs.readFileSync(path.join(data, "postmaster.pid"), "utf8").split(/\r?\n/)[0]);
  const target = { root, data, host, port, clusterName, systemIdentifier, pid, role, database };
  const bootstrap = new pg.Client({
    host, port, user: adminRole, database: "postgres", password: adminPassword, connectionTimeoutMillis: 3000,
  });
  try {
    await bootstrap.connect();
    await assertServerIdentity(bootstrap, { ...target, role: adminRole, database: "postgres" });
    await bootstrap.query("CREATE ROLE " + role + " LOGIN PASSWORD '" + password + "'");
    await bootstrap.query("GRANT pg_monitor TO " + role);
    await bootstrap.query("CREATE DATABASE " + database + " OWNER " + role + " TEMPLATE template0");
  } finally {
    await bootstrap.end();
  }
  writeManifest(target);

  const env = {
    ...process.env, NODE_ENV: "test", AEGIRON_TEST_PYTHON: python, PYTHONDONTWRITEBYTECODE: "1", TZ: "UTC",
    TEST_DATABASE_URL: connectionString, DATABASE_URL: connectionString, AEGIRON_TEST_PG_MANIFEST: path.join(root, manifestFile),
    DOTENV_CONFIG_PATH: path.join(root, "no-project-env"), FRONTEND_ORIGIN: "http://127.0.0.1:5500",
    PRISMA_HIDE_UPDATE_MESSAGE: "1", SMTP_HOST: "", SMTP_USER: "", SMTP_PASS: "", CAMERA_STREAM_URLS: "{}",
    PASSWORD_RESET_DEV_FILE: path.join(root, "test-password-reset.txt"), LOCAL_HEALTH_MONITOR_ENABLED: "false",
  };
  delete env.NODE_OPTIONS;
  delete env.SHADOW_DATABASE_URL;
  await verifyTestTarget(env);
  await checkInterruption();
  projectCommand(["node_modules/prisma/build/index.js", "migrate", "deploy", "--config", "prisma7.config.ts"], env, "Test migrations");
  await checkInterruption();
  const output = projectCommand(["--experimental-test-module-mocks", "--test", "--test-concurrency=1",
    "--test-reporter=tap", ...selected.map(file => path.join(integration, file))], env, "PostgreSQL integration tests");
  await checkInterruption();
  assert.match(output, /^# pass [1-9]\d*$/m, "No PostgreSQL tests ran.");
  assert.match(output, /^# skipped 0$/m, "A PostgreSQL test was skipped.");
} finally {
  try {
    assertOwnedDirectory(root);
    const pidPath = path.join(data, "postmaster.pid");
    if (fs.existsSync(pidPath)) postgresControl("pg_ctl", ["stop", "-D", data, "-m", "fast", "-w", "-t", "30"]);
    assert.ok(!fs.existsSync(pidPath), "Test PostgreSQL did not exit. Its data directory was retained.");
    fs.rmSync(root, { recursive: true, force: true });
    console.log("Owned PostgreSQL test cluster closed and removed.");
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
}
