import assert from "node:assert/strict";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";

const host = "127.0.0.1";
const marker = "aegiron-owned-postgres-test";
export const manifestFile = "test-postgres.json";
export const tempPrefix = "aegiron-pg-";

function sameDirectory(first, second) {
  const paths = [first, second].map(value => realpathSync(value));
  return process.platform === "win32"
    ? paths[0].toLowerCase() === paths[1].toLowerCase()
    : paths[0] === paths[1];
}

export function assertOwnedDirectory(directory) {
  const resolved = realpathSync(directory);
  assert.ok(sameDirectory(path.dirname(resolved), tmpdir()), "Test cluster must be under the system temporary directory.");
  assert.match(path.basename(resolved), /^aegiron-pg-[a-z0-9]+$/i, "Unexpected temporary cluster directory.");
  return resolved;
}

export function readTarget(env = process.env) {
  const { AEGIRON_TEST_PG_MANIFEST: file, TEST_DATABASE_URL: connectionString, DATABASE_URL: runtimeUrl } = env;
  assert.ok(file && connectionString && runtimeUrl === connectionString,
    "Run PostgreSQL integration tests through npm run test:postgres.");
  let url;
  try { url = new URL(connectionString); } catch { throw Error("Invalid TEST_DATABASE_URL."); }
  assert.ok(url.protocol === "postgresql:" && url.hostname === host && Number(url.port) >= 10000
    && !url.search && !url.hash && url.password, "Tests require an explicit high-port loopback PostgreSQL URL.");

  const root = assertOwnedDirectory(path.dirname(file));
  assert.equal(path.basename(file), manifestFile);
  const manifest = JSON.parse(readFileSync(path.join(root, manifestFile), "utf8"));
  assert.equal(manifest.marker, marker);
  assert.match(manifest.clusterName, /^aegiron-pg-[a-f0-9]{16}$/);
  assert.match(manifest.systemIdentifier, /^\d+$/);
  assert.equal(manifest.host, host);
  assert.equal(manifest.port, Number(url.port));
  assert.equal(manifest.role, "aegiron_test");
  assert.equal(url.username, manifest.role);
  assert.equal(manifest.database, "aegiron_test_" + manifest.clusterName.slice(-16));
  assert.equal(url.pathname, "/" + manifest.database);

  const data = realpathSync(path.join(root, "data"));
  assert.ok(path.basename(data).toLowerCase() === "data" && sameDirectory(path.dirname(data), root),
    "The test data directory must belong to the temporary cluster.");
  const [pid, liveDirectory, , livePort] = readFileSync(path.join(data, "postmaster.pid"), "utf8").split(/\r?\n/);
  assert.equal(Number(pid), manifest.pid);
  assert.equal(Number(livePort), manifest.port);
  assert.ok(sameDirectory(liveDirectory, data), "The local postmaster must own the test data directory.");
  return { ...manifest, data, connectionString };
}

export async function assertServerIdentity(client, target) {
  const { rows: [server] } = await client.query(
    "SELECT current_user AS role, current_database() AS db, host(inet_server_addr()) AS host, "
    + "inet_server_port() AS port, current_setting('cluster_name') AS cluster, "
    + "current_setting('data_directory') AS directory, system_identifier::text AS system FROM pg_control_system()",
  );
  assert.ok(server && server.role === target.role && server.db === target.database
    && server.host === target.host && server.port === target.port && server.cluster === target.clusterName
    && server.system === target.systemIdentifier && sameDirectory(server.directory, target.data),
  "PostgreSQL identity does not match the owned test cluster.");
}

export async function verifyTestTarget(env = process.env) {
  const target = readTarget(env);
  const client = new pg.Client({ connectionString: target.connectionString, connectionTimeoutMillis: 3000 });
  try {
    await client.connect();
    await assertServerIdentity(client, target);
  } finally {
    await client.end();
  }
  return target;
}

export function writeManifest(target) {
  writeFileSync(path.join(target.root, manifestFile), JSON.stringify({
    marker, host: target.host, port: target.port, clusterName: target.clusterName,
    systemIdentifier: target.systemIdentifier, pid: target.pid, role: target.role, database: target.database,
  }), { mode: 0o600 });
}
