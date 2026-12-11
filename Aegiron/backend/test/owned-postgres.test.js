import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { assertOwnedDirectory, assertServerIdentity, manifestFile, readTarget,
  tempPrefix, writeManifest } from "./support/owned-postgres.js";

const tag = "0123456789abcdef";
const database = "aegiron_test_" + tag;
const port = 49199;
const uri = "postgresql://aegiron_test:synthetic@127.0.0.1:" + port + "/" + database;

function targetFixture(t) {
  const root = assertOwnedDirectory(mkdtempSync(path.join(tmpdir(), tempPrefix)));
  t.after(() => rmSync(assertOwnedDirectory(root), { recursive: true, force: true }));
  const data = path.join(root, "data");
  const target = { root, data, port, host: "127.0.0.1", role: "aegiron_test", database,
    clusterName: "aegiron-pg-" + tag, pid: 12345, systemIdentifier: "123456789" };
  mkdirSync(data);
  writeFileSync(path.join(data, "postmaster.pid"), [target.pid, data, "", port].join("\n"));
  writeManifest(target);
  const env = { DATABASE_URL: uri, TEST_DATABASE_URL: uri, AEGIRON_TEST_PG_MANIFEST: path.join(root, manifestFile) };
  return { env, target };
}

test("the PostgreSQL guard rejects ordinary database settings before opening a connection", () => {
  assert.throws(() => readTarget({ DATABASE_URL: uri }), /test:postgres/);
  const env = { DATABASE_URL: uri, TEST_DATABASE_URL: uri, AEGIRON_TEST_PG_MANIFEST: "unused" };
  for (const unowned of [
    uri.replace("49199", "5432"),
    uri.replace("127.0.0.1", "db.example.invalid"),
    uri + "?host=localhost",
  ]) {
    assert.throws(() => readTarget({ ...env, DATABASE_URL: unowned, TEST_DATABASE_URL: unowned }), /high-port loopback/);
  }
  assert.throws(() => readTarget({ ...env, DATABASE_URL: "other" }), /test:postgres/);
});

test("the PostgreSQL guard checks manifest role, database, listener and data directory", (t) => {
  const { env, target } = targetFixture(t);
  assert.equal(readTarget(env).connectionString, uri);
  for (const [replacement, message] of [
    [uri.replace("aegiron_test:", "ordinary:"), "role"],
    [uri.replace(database, "aegiron_dev"), "database"],
    [uri.replace("49199", "49200"), "port"],
  ]) {
    assert.throws(() => readTarget({ ...env, DATABASE_URL: replacement, TEST_DATABASE_URL: replacement }), { code: "ERR_ASSERTION" }, message);
  }
  writeFileSync(path.join(target.data, "postmaster.pid"), [target.pid, target.root, "", port].join("\n"));
  assert.throws(() => readTarget(env), /own the test data directory/);
});

test("the live PostgreSQL identity must match the owned cluster before SQL fixtures run", async (t) => {
  const { target } = targetFixture(t);
  const row = { role: target.role, db: target.database, host: target.host, port: target.port,
    cluster: target.clusterName, directory: target.data, system: target.systemIdentifier };
  const client = { query: async () => ({ rows: [row] }) };
  await assertServerIdentity(client, target);
  for (const [field, value] of Object.entries({
    role: "other", db: "other", host: "::1", port: 5432, cluster: "other", directory: target.root, system: "999",
  })) {
    await assert.rejects(assertServerIdentity({ query: async () => ({ rows: [{ ...row, [field]: value }] }) }, target), /identity/);
  }
});
